import type { StarSystemDefinition } from '../worldbuilder/types';
import { ScenarioDirector } from '../worldbuilder/scenarioDirector';

/**
 * C04 — Isolated Simulation Playback: evaluates simulation time and
 * ScenarioDirector events against an isolated clone so playback/seek/replay
 * never mutates the authored StarSystemDefinition.
 */
export class IsolatedSimulationSession {
  private readonly authoredSnapshot: string;
  private simSystem: StarSystemDefinition;
  private director = new ScenarioDirector();
  private simTime = 0;
  private playing = false;

  constructor(authored: StarSystemDefinition) {
    this.authoredSnapshot = JSON.stringify(authored);
    this.simSystem = JSON.parse(this.authoredSnapshot);
  }

  public play(): void {
    this.playing = true;
  }

  public pause(): void {
    this.playing = false;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getSimTime(): number {
    return this.simTime;
  }

  public getEvaluatedState(): StarSystemDefinition {
    return this.simSystem;
  }

  public restart(): void {
    this.simTime = 0;
    this.director.reset();
    this.simSystem = JSON.parse(this.authoredSnapshot);
  }

  public step(dtSec: number): void {
    if (dtSec <= 0) return;
    this.simTime += dtSec;
    this.evaluateAt(this.simTime);
  }

  public seek(targetTimeSec: number): void {
    const clamped = Math.max(0, targetTimeSec);
    this.restart();
    this.simTime = clamped;
    this.evaluateAt(clamped);
  }

  private evaluateAt(t: number): void {
    this.director.step(t, this.simSystem, {
      onTriggerEffect: (targetId, enabled, intensity) => {
        const ent = this.simSystem.entities.find((e) => e.id === targetId);
        if (ent) {
          ent.effectEnabled = enabled;
          ent.effectIntensity = intensity;
        }
      },
      onMutatePlanet: (targetId, scarDelta) => {
        const body = this.simSystem.bodies.find((b) => b.id === targetId);
        if (body) {
          body.scarLevel = Math.min(1, Math.max(0, body.scarLevel + scarDelta));
        }
      },
    });
  }

  /**
   * Explicitly applies evaluated simulation changes to a non-canon working copy.
   */
  public applyToWorkingCopy(target: StarSystemDefinition): { ok: boolean; updated?: StarSystemDefinition; reason?: string } {
    if (target.isCanon) {
      return { ok: false, reason: 'Cannot apply simulation changes to a protected canonical map.' };
    }
    const copy: StarSystemDefinition = JSON.parse(JSON.stringify(this.simSystem));
    copy.id = target.id;
    copy.name = target.name;
    copy.isCanon = false;
    copy.updatedAt = new Date().toISOString();
    return { ok: true, updated: copy };
  }
}
