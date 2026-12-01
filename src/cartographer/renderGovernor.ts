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

/**
 * Adaptive Rendering Governor (R33): tracks rolling frame timings and WebGL
 * resource counters without modifying spatial truth.
 */
export class AdaptiveRenderGovernor {
  private preset: QualityPresetSpec = QUALITY_PRESETS.balanced;
  private frameSamplesMs: number[] = [];
  private contextLost = false;

  public setPreset(id: QualityPresetId): QualityPresetSpec {
    this.preset = { ...QUALITY_PRESETS[id] };
    return this.preset;
  }

  public getPreset(): QualityPresetSpec {
    return { ...this.preset };
  }

  public recordFrameMs(dtMs: number): void {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    this.frameSamplesMs.push(dtMs);
    if (this.frameSamplesMs.length > 120) {
      this.frameSamplesMs.shift();
    }
  }

  public markContextLost(lost: boolean): void {
    this.contextLost = lost;
  }

  public getEffectivePixelRatio(devicePixelRatio: number): number {
    return Math.min(Math.max(1, devicePixelRatio || 1), this.preset.pixelRatioCap);
  }

  public getTelemetry(renderer?: THREE.WebGLRenderer): RenderTelemetrySnapshot {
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
      drawCalls: renderer?.info.render.calls ?? 0,
      geometries: renderer?.info.memory.geometries ?? 0,
      textures: renderer?.info.memory.textures ?? 0,
      contextLost: this.contextLost,
    };
  }
}
