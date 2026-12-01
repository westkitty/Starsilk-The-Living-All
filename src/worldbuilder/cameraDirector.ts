import * as THREE from 'three';
import type { CameraBookmark, CinematicSequence } from './types';

export type ExplorationCameraMode =
  | 'free_flight'
  | 'system_overview'
  | 'orbit_body'
  | 'follow_target'
  | 'chase'
  | 'surface_view'
  | 'bridge_view'
  | 'cinematic_path';

export interface CameraDirectorState {
  mode: ExplorationCameraMode;
  anchorId: string | null;
  aimId: string | null;
  playingSequenceId: string | null;
  sequenceTime: number;
  sequencePlaying: boolean;
}

/**
 * Manages astronomical camera exploration, independent Anchor & Aim,
 * Camera Bookmarks, and Cinematic Keyframe Sequence playback without mutating
 * simulation state.
 */
export class CameraDirector {
  public state: CameraDirectorState = {
    mode: 'system_overview',
    anchorId: null,
    aimId: null,
    playingSequenceId: null,
    sequenceTime: 0,
    sequencePlaying: false,
  };

  private activeSeq: CinematicSequence | null = null;

  public playSequence(seq: CinematicSequence): void {
    if (seq.keyframes.length === 0) return;
    this.activeSeq = seq;
    this.state.mode = 'cinematic_path';
    this.state.playingSequenceId = seq.id;
    this.state.sequenceTime = 0;
    this.state.sequencePlaying = true;
  }

  public abortSequence(): void {
    this.state.sequencePlaying = false;
    this.state.playingSequenceId = null;
    this.activeSeq = null;
    if (this.state.mode === 'cinematic_path') {
      this.state.mode = 'free_flight';
    }
  }

  public applyBookmark(
    bm: CameraBookmark,
    camera: THREE.PerspectiveCamera,
    controlsTarget: THREE.Vector3,
  ): void {
    this.abortSequence();
    camera.position.set(...bm.position);
    controlsTarget.set(...bm.target);
    camera.fov = bm.fov;
    camera.updateProjectionMatrix();
    this.state.anchorId = bm.anchorId ?? null;
    this.state.aimId = bm.aimId ?? null;
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    controlsTarget: THREE.Vector3,
    resolveWorldPos: (id: string, out: THREE.Vector3) => boolean,
  ): void {
    const tmpPos = new THREE.Vector3();
    const tmpAim = new THREE.Vector3();

    if (this.state.mode === 'cinematic_path' && this.activeSeq && this.state.sequencePlaying) {
      this.state.sequenceTime += dt;
      const kfs = this.activeSeq.keyframes;
      const totalDur = kfs.reduce((acc, k) => acc + k.durationSec + k.holdSec, 0);
      if (totalDur <= 0) return;

      let t = this.state.sequenceTime;
      if (t >= totalDur) {
        if (this.activeSeq.loop) {
          t %= totalDur;
          this.state.sequenceTime = t;
        } else {
          t = totalDur;
          this.state.sequencePlaying = false;
        }
      }

      let accum = 0;
      for (let i = 0; i < kfs.length; i++) {
        const cur = kfs[i];
        const prev = kfs[Math.max(0, i - 1)];
        const segTotal = cur.durationSec + cur.holdSec;
        if (t <= accum + segTotal || i === kfs.length - 1) {
          const localT = Math.max(0, t - accum);
          const alpha = cur.durationSec > 0 ? Math.min(1, localT / cur.durationSec) : 1;
          // Smoothstep easing
          const ease = alpha * alpha * (3 - 2 * alpha);

          const p0 = new THREE.Vector3(...prev.position);
          const p1 = new THREE.Vector3(...cur.position);
          camera.position.lerpVectors(p0, p1, ease);

          if (cur.aimId && resolveWorldPos(cur.aimId, tmpAim)) {
            controlsTarget.lerp(tmpAim, 0.15);
          } else {
            const t0 = new THREE.Vector3(...prev.target);
            const t1 = new THREE.Vector3(...cur.target);
            controlsTarget.lerpVectors(t0, t1, ease);
          }

          camera.fov = THREE.MathUtils.lerp(prev.fov, cur.fov, ease);
          camera.updateProjectionMatrix();
          break;
        }
        accum += segTotal;
      }
      return;
    }

    // Independent Anchor & Aim support
    if (this.state.anchorId && resolveWorldPos(this.state.anchorId, tmpPos)) {
      const offset =
        this.state.mode === 'chase'
          ? new THREE.Vector3(0, 4, -12)
          : this.state.mode === 'bridge_view'
          ? new THREE.Vector3(0, 1.4, 2.2)
          : this.state.mode === 'surface_view'
          ? new THREE.Vector3(0, 2.2, 6)
          : new THREE.Vector3(8, 5, 10);
      camera.position.lerp(tmpPos.clone().add(offset), 0.08);
    }
    if (this.state.aimId && resolveWorldPos(this.state.aimId, tmpAim)) {
      controlsTarget.lerp(tmpAim, 0.12);
    }
  }
}
