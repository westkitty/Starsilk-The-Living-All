import type * as THREE from 'three';

export type QualityPresetId = 'battery' | 'balanced' | 'high_fidelity' | 'custom';

export interface QualityPresetSpec {
  id: QualityPresetId;
  label: string;
  pixelRatioCap: number;
  maxParticles: number;
  bloomEnabled: boolean;
  targetFps: number;
}

export const QUALITY_PRESETS: Record<QualityPresetId, QualityPresetSpec> = {
  battery: {
    id: 'battery',
    label: 'Battery Saver',
    pixelRatioCap: 1.0,
    maxParticles: 600,
    bloomEnabled: false,
    targetFps: 30,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    pixelRatioCap: 1.5,
    maxParticles: 1800,
    bloomEnabled: true,
    targetFps: 60,
  },
  high_fidelity: {
    id: 'high_fidelity',
    label: 'High Fidelity',
    pixelRatioCap: 2.0,
    maxParticles: 4800,
    bloomEnabled: true,
    targetFps: 60,
  },
  custom: {
    id: 'custom',
    label: 'Custom',
    pixelRatioCap: 1.5,
    maxParticles: 1800,
    bloomEnabled: true,
    targetFps: 60,
  },
};

export interface RenderTelemetrySnapshot {
  presetId: QualityPresetId;
  sampleCount: number;
  medianFrameMs: number;
  p95FrameMs: number;
  estimatedFps: number;
  drawCalls: number;
  geometries: number;
  textures: number;
  contextLost: boolean;
}

export interface AdaptationDecision {
  from: QualityPresetId;
  to: QualityPresetId;
  direction: 'down' | 'up';
  reason: string;
}

/** Anything that can apply a quality preset to its WebGL output (canon + worldbuilder scenes). */
export interface QualityTarget {
  applyQuality(spec: QualityPresetSpec): void;
}

const LADDER: QualityPresetId[] = ['battery', 'balanced', 'high_fidelity'];
const rankOf = (id: QualityPresetId): number => (id === 'custom' ? 1 : LADDER.indexOf(id));

/** Sustained over-budget time before stepping quality down. */
export const DOWNGRADE_SUSTAIN_MS = 3000;
/** Minimum stable time before trying to step quality back up toward the user's choice. */
export const UPGRADE_BASE_BACKOFF_MS = 30000;
const UPGRADE_MAX_BACKOFF_MS = 5 * 60 * 1000;
const MIN_SAMPLES = 60;

/**
 * Adaptive Rendering Governor (R33): records real frame timings from the render loop,
 * caps pixel ratio and bloom per preset, frame-limits Battery Saver to its target FPS,
 * steps quality down when frames stay over budget, and cautiously steps back up
 * (never above the preset the user chose) with exponential backoff against oscillation.
 */
export class AdaptiveRenderGovernor {
  private preset: QualityPresetSpec = QUALITY_PRESETS.balanced;
  private ceiling: QualityPresetId = 'balanced';
  private frameSamplesMs: number[] = [];
  private contextLost = false;
  private contextLossCount = 0;
  private autoAdapt = true;
  private overBudgetSinceMs: number | null = null;
  private lastChangeMs = 0;
  private upgradeBackoffMs = UPGRADE_BASE_BACKOFF_MS;
  private lastRenderMs = -Infinity;
  private lastDecision: AdaptationDecision | null = null;
  private listeners = new Set<(spec: QualityPresetSpec) => void>();
  private attachedRenderer: THREE.WebGLRenderer | null = null;

  /**
   * Selects a preset. User-initiated selections also become the ceiling that automatic
   * adaptation will never exceed.
   */
  public setPreset(id: QualityPresetId, opts: { userInitiated?: boolean; nowMs?: number } = {}): QualityPresetSpec {
    const userInitiated = opts.userInitiated ?? true;
    this.preset = { ...QUALITY_PRESETS[id] };
    if (userInitiated) {
      this.ceiling = id;
      this.upgradeBackoffMs = UPGRADE_BASE_BACKOFF_MS;
      this.lastDecision = null;
    }
    this.frameSamplesMs = [];
    this.overBudgetSinceMs = null;
    this.lastChangeMs = opts.nowMs ?? this.lastChangeMs;
    this.listeners.forEach((cb) => cb(this.getPreset()));
    return this.getPreset();
  }

  public getPreset(): QualityPresetSpec {
    return { ...this.preset };
  }

  public getCeiling(): QualityPresetId {
    return this.ceiling;
  }

  /** Subscribe to preset changes (manual or adaptive). Returns an unsubscribe function. */
  public subscribe(cb: (spec: QualityPresetSpec) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public setAutoAdapt(enabled: boolean): void {
    this.autoAdapt = enabled;
    this.overBudgetSinceMs = null;
  }

  public isAutoAdapt(): boolean {
    return this.autoAdapt;
  }

  public getLastDecision(): AdaptationDecision | null {
    return this.lastDecision ? { ...this.lastDecision } : null;
  }

  /** The renderer whose counters appear in telemetry when none is passed explicitly. */
  public attachRenderer(renderer: THREE.WebGLRenderer | null): void {
    this.attachedRenderer = renderer;
  }

  public frameBudgetMs(): number {
    return 1000 / this.preset.targetFps;
  }

  /**
   * Frame limiter: presets targeting fewer than 60 FPS skip rAF callbacks to save power.
   * Call once per rAF; when it returns true the frame should be simulated and rendered.
   */
  public shouldRenderFrame(nowMs: number): boolean {
    if (this.preset.targetFps >= 60) {
      this.lastRenderMs = nowMs;
      return true;
    }
    // 2ms slack so a 60Hz display reliably lands on every second vsync.
    if (nowMs - this.lastRenderMs >= this.frameBudgetMs() - 2) {
      this.lastRenderMs = nowMs;
      return true;
    }
    return false;
  }

  public recordFrameMs(dtMs: number): void {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    // Ignore tab-switch / breakpoint stalls; they are not render cost.
    if (dtMs > 1000) return;
    this.frameSamplesMs.push(dtMs);
    if (this.frameSamplesMs.length > 120) {
      this.frameSamplesMs.shift();
    }
  }

  /**
   * Evaluates whether to step quality down (sustained p95 over 1.6x budget) or back up
   * (stable at budget for the backoff window). Applies and returns the decision, or null.
   */
  public evaluateAdaptation(nowMs: number): AdaptationDecision | null {
    if (!this.autoAdapt || this.contextLost || this.frameSamplesMs.length < MIN_SAMPLES) return null;
    const { medianFrameMs, p95FrameMs } = this.getTelemetry();
    const budget = this.frameBudgetMs();
    const rank = rankOf(this.preset.id);

    if (p95FrameMs > budget * 1.6 && medianFrameMs > budget * 1.15) {
      if (this.overBudgetSinceMs === null) this.overBudgetSinceMs = nowMs;
      if (rank > 0 && nowMs - this.overBudgetSinceMs >= DOWNGRADE_SUSTAIN_MS) {
        const wasUpgradeAttempt = this.lastDecision?.direction === 'up' && nowMs - this.lastChangeMs < UPGRADE_BASE_BACKOFF_MS;
        if (wasUpgradeAttempt) {
          this.upgradeBackoffMs = Math.min(UPGRADE_MAX_BACKOFF_MS, this.upgradeBackoffMs * 2);
        }
        return this.applyDecision(LADDER[rank - 1], 'down', `p95 ${p95FrameMs}ms > ${(budget * 1.6).toFixed(1)}ms for ${DOWNGRADE_SUSTAIN_MS / 1000}s`, nowMs);
      }
      return null;
    }
    this.overBudgetSinceMs = null;

    if (rank < rankOf(this.ceiling) && p95FrameMs <= budget * 1.1 && nowMs - this.lastChangeMs >= this.upgradeBackoffMs) {
      return this.applyDecision(LADDER[rank + 1], 'up', `stable at ${medianFrameMs}ms for ${Math.round(this.upgradeBackoffMs / 1000)}s`, nowMs);
    }
    return null;
  }

  private applyDecision(to: QualityPresetId, direction: 'down' | 'up', reason: string, nowMs: number): AdaptationDecision {
    const decision: AdaptationDecision = { from: this.preset.id, to, direction, reason };
    this.setPreset(to, { userInitiated: false, nowMs });
    this.lastDecision = decision;
    return { ...decision };
  }

  public markContextLost(lost: boolean): void {
    if (lost && !this.contextLost) this.contextLossCount += 1;
    this.contextLost = lost;
    this.frameSamplesMs = [];
    this.overBudgetSinceMs = null;
  }

  public getContextLossCount(): number {
    return this.contextLossCount;
  }

  public getEffectivePixelRatio(devicePixelRatio: number): number {
    return Math.min(Math.max(1, devicePixelRatio || 1), this.preset.pixelRatioCap);
  }

  public getTelemetry(renderer?: THREE.WebGLRenderer): RenderTelemetrySnapshot {
    const r = renderer ?? this.attachedRenderer ?? undefined;
    const sorted = [...this.frameSamplesMs].sort((a, b) => a - b);
    const len = sorted.length;
    const medianFrameMs = len > 0 ? sorted[Math.floor(len * 0.5)] : 16.67;
    const p95FrameMs = len > 0 ? sorted[Math.min(len - 1, Math.floor(len * 0.95))] : 16.67;
    const estimatedFps = medianFrameMs > 0 ? Math.round(1000 / medianFrameMs) : 60;

    return {
      presetId: this.preset.id,
      sampleCount: len,
      medianFrameMs: Number(medianFrameMs.toFixed(2)),
      p95FrameMs: Number(p95FrameMs.toFixed(2)),
      estimatedFps,
      drawCalls: r?.info.render.calls ?? 0,
      geometries: r?.info.memory.geometries ?? 0,
      textures: r?.info.memory.textures ?? 0,
      contextLost: this.contextLost,
    };
  }
}
