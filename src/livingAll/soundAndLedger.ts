export interface DestructionLedgerState {
  starsCollapsed: number;
  bodiesConsumed: number;
  entitiesConsumed: number;
  gatesSevered: number;
  log: string[];
}

const LEDGER_STORAGE_KEY = 'starsilk.livingall.destruction_ledger.v1';

export class DestructionLedger {
  public state: DestructionLedgerState = {
    starsCollapsed: 0,
    bodiesConsumed: 0,
    entitiesConsumed: 0,
    gatesSevered: 0,
    log: [],
  };

  constructor() {
    this.load();
  }

  public recordCollapse(systemName: string, bodies: number, entities: number, gates: number): void {
    this.state.starsCollapsed += 1;
    this.state.bodiesConsumed += bodies;
    this.state.entitiesConsumed += entities;
    this.state.gatesSevered += gates;
    this.state.log.unshift(
      `[${new Date().toISOString().slice(11, 19)}] ${systemName}: Star collapsed -> ${bodies} bodies, ${entities} entities, ${gates} gates lost.`,
    );
    this.state.log = this.state.log.slice(0, 30);
    this.persist();
  }

  public reset(): void {
    this.state = { starsCollapsed: 0, bodiesConsumed: 0, entitiesConsumed: 0, gatesSevered: 0, log: [] };
    this.persist();
  }

  private load(): void {
    try {
      const raw = globalThis.localStorage?.getItem(LEDGER_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && typeof parsed.starsCollapsed === 'number') {
        this.state = parsed;
      }
    } catch {
      // Ignore storage errors
    }
  }

  private persist(): void {
    try {
      globalThis.localStorage?.setItem(LEDGER_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage errors
    }
  }
}

export function prefersReducedMotion(): boolean {
  try {
    return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

/**
 * Opt-in procedural Web Audio synthesizer (never autoplays before explicit toggle).
 */
export class StarsilkAudioSynth {
  private ctx: AudioContext | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  public enabled = false;

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensureStarted();
    } else {
      this.stopDrone();
    }
    return this.enabled;
  }

  private ensureStarted(): void {
    if (typeof globalThis.AudioContext === 'undefined') return;
    if (!this.ctx) {
      this.ctx = new globalThis.AudioContext();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.droneOsc && this.ctx) {
      this.droneOsc = this.ctx.createOscillator();
      this.droneGain = this.ctx.createGain();
      this.droneOsc.type = 'sine';
      this.droneOsc.frequency.value = 55;
      this.droneGain.gain.value = 0.035;
      this.droneOsc.connect(this.droneGain).connect(this.ctx.destination);
      this.droneOsc.start();
    }
  }

  public playCollapseTransient(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 1.4);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.55);
  }

  public playHookshotChime(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.25);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  public setAcousticPhase(phase: 'stillness' | 'arrival' | 'siphon' | 'extrusion' | 'sealed'): void {
    if (!this.enabled || !this.ctx || !this.droneOsc || !this.droneGain) return;
    const now = this.ctx.currentTime;
    const freqMap = {
      stillness: 55,
      arrival: 49,
      siphon: 41.2,
      extrusion: 36.7,
      sealed: 32.7,
    } as const;
    const gainMap = {
      stillness: 0.03,
      arrival: 0.036,
      siphon: 0.044,
      extrusion: 0.055,
      sealed: 0.04,
    } as const;
    this.droneOsc.frequency.exponentialRampToValueAtTime(freqMap[phase], now + 2.2);
    this.droneGain.gain.linearRampToValueAtTime(gainMap[phase], now + 1.5);
  }

  public playDecryptPulse(layer: 1 | 2 | 3): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = layer === 1 ? 392 : layer === 2 ? 311.13 : 220;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.96, now + 0.28);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  private stopDrone(): void {
    try {
      this.droneOsc?.stop();
      this.droneOsc?.disconnect();
      this.droneGain?.disconnect();
    } catch {
      // Ignore already-stopped errors
    }
    this.droneOsc = null;
    this.droneGain = null;
  }
}
