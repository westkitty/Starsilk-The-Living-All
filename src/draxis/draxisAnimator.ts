import * as THREE from 'three';
import { collectArticulationNodes } from '../visual/renderBudget';
import { updateEmissiveActivity, type EmissiveChannel } from '../visual/materialStandard';
import type { DraxisAnimationProfile, DraxisSemanticAnimation } from './draxisRegistry';
import {
  ALL_SEMANTIC_STATES,
  type AnimationLodTier,
  type AnimationSourceKind,
  type EntityAnimatorHandle,
  type RigCapabilityReport,
} from '../cartographer/entityArticulation';

export type DraxisAnimatorProfile = DraxisAnimationProfile | 'neutral_external';

export interface DraxisPlaybackState {
  semantic: DraxisSemanticAnimation;
  playing: boolean;
  loop: boolean;
  speed: number;
  time: number;
  duration: number;
  clipNames: string[];
  activeClipName: string | null;
}

interface ArticulatedChildNode {
  node: THREE.Object3D;
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  restScale: THREE.Vector3;
  index: number;
  normIndex: number;
  side: -1 | 0 | 1;
}

/**
 * Unified animation controller supporting all 8 semantic states,
 * embedded glTF AnimationMixer clips, timeline scrubbing, Animation LODs,
 * neutral external GLB isolation, and topology-specific child-node articulation
 * without altering authored parent scale or introducing transform drift.
 */
export class DraxisAnimator implements EntityAnimatorHandle {
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentAction: THREE.AnimationAction | null = null;
  private targetRoot: THREE.Object3D | null = null;
  private basePos = new THREE.Vector3();
  private baseRot = new THREE.Euler();
  private baseScale = new THREE.Vector3(1, 1, 1);
  private childNodes: ArticulatedChildNode[] = [];
  private hasSkinnedMesh = false;
  private emissiveChannels: EmissiveChannel[] = [];

  public setEmissiveChannels(channels: EmissiveChannel[]): void {
    this.emissiveChannels = channels;
  }
  private lodTier: AnimationLodTier = 'high_fidelity';

  public state: DraxisPlaybackState = {
    semantic: 'idle',
    playing: true,
    loop: true,
    speed: 1.0,
    time: 0,
    duration: 3.0,
    clipNames: [],
    activeClipName: null,
  };

  constructor(private profile: DraxisAnimatorProfile) {}

  public setProfile(profile: DraxisAnimatorProfile): void {
    this.profile = profile;
  }

  public getProfile(): DraxisAnimatorProfile {
    return this.profile;
  }

  public bind(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]): void {
    this.dispose();
    this.targetRoot = root;
    this.basePos.copy(root.position);
    this.baseRot.copy(root.rotation);
    this.baseScale.copy(root.scale);
    this.actions.clear();
    this.childNodes = [];
    this.hasSkinnedMesh = false;
    this.state.clipNames = clips.map((c) => c.name || 'clip');
    this.state.time = 0;

    // Discover non-root articulated child sub-nodes deterministically
    const candidates = collectArticulationNodes(root);
    root.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        this.hasSkinnedMesh = true;
      }
    });
    const maxNodes = candidates.length;
    for (let i = 0; i < maxNodes; i++) {
      const node = candidates[i];
      const side: -1 | 0 | 1 =
        node.position.x > 0.05 ? 1 : node.position.x < -0.05 ? -1 : 0;
      this.childNodes.push({
        node,
        restPos: node.position.clone(),
        restRot: node.rotation.clone(),
        restScale: node.scale.clone(),
        index: i,
        normIndex: maxNodes > 1 ? i / (maxNodes - 1) : 0,
        side,
      });
    }

    if (clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(root);
      for (const clip of clips) {
        const action = this.mixer.clipAction(clip);
        this.actions.set(clip.name, action);
      }
      this.selectSemantic(this.state.semantic);
    } else {
      this.state.activeClipName = null;
      this.state.duration = 6.0;
    }
  }

  public selectSemantic(semantic: DraxisSemanticAnimation): void {
    this.state.semantic = semantic;
    if (!this.mixer || this.actions.size === 0) return;

    const fallbackMap: Record<DraxisSemanticAnimation, string[]> = {
      idle: ['idle'],
      transit: ['transit', 'idle'],
      turn: ['transit', 'idle'],
      approach: ['transit', 'prepare', 'idle'],
      prepare: ['prepare', 'idle'],
      action: ['action', 'prepare', 'idle'],
      recovery: ['prepare', 'idle'],
      disengage: ['transit', 'idle'],
    };

    let chosen: THREE.AnimationAction | undefined;
    let chosenName: string | null = null;
    for (const candidate of fallbackMap[semantic]) {
      const a = this.actions.get(candidate);
      if (a) {
        chosen = a;
        chosenName = candidate;
        break;
      }
    }
    if (!chosen) {
      // Match partial case-insensitive clip name if exact key wasn't found
      for (const candidate of fallbackMap[semantic]) {
        for (const [name, action] of this.actions.entries()) {
          if (name.toLowerCase().includes(candidate)) {
            chosen = action;
            chosenName = name;
            break;
          }
        }
        if (chosen) break;
      }
    }
    if (!chosen) {
      const first = this.actions.entries().next().value;
      if (first) {
        chosenName = first[0];
        chosen = first[1];
      }
    }

    if (chosen && chosen !== this.currentAction) {
      chosen.reset();
      chosen.setLoop(this.state.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      chosen.clampWhenFinished = !this.state.loop;
      chosen.play();
      if (this.currentAction) {
        this.currentAction.crossFadeTo(chosen, 0.25, true);
      }
      this.currentAction = chosen;
      this.state.activeClipName = chosenName;
      this.state.duration = Math.max(0.5, chosen.getClip().duration || 3.0);
    }
  }

  public getState(): DraxisSemanticAnimation {
    return this.state.semantic;
  }

  public setPlaying(playing: boolean): void {
    this.state.playing = playing;
  }

  public getPlaying(): boolean {
    return this.state.playing;
  }

  public setLoop(loop: boolean): void {
    this.state.loop = loop;
    if (this.currentAction) {
      this.currentAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      this.currentAction.clampWhenFinished = !loop;
    }
  }

  public setSpeed(speed: number): void {
    this.state.speed = Math.max(0.05, Math.min(4.0, speed));
  }

  public getSpeed(): number {
    return this.state.speed;
  }

  public getNormalizedTime(): number {
    if (this.state.duration <= 0) return 0;
    return Math.max(0, Math.min(1, this.state.time / this.state.duration));
  }

  public setAnimationLod(lod: AnimationLodTier): void {
    this.lodTier = lod;
  }

  public getAnimationLod(): AnimationLodTier {
    return this.lodTier;
  }

  public getRigCapabilityReport(): RigCapabilityReport {
    const hasClips = this.state.clipNames.length > 0;
    let animationSource: AnimationSourceKind = 'procedural';
    if (this.profile === 'neutral_external') {
      animationSource = hasClips ? 'authored_clip' : 'neutral_external';
    } else if (hasClips) {
      animationSource = 'hybrid';
    }

    const limitations: string[] = [];
    if (this.profile === 'neutral_external' && !hasClips) {
      limitations.push('Static external GLB with no embedded animation clips; held at rest pose.');
    } else if (!this.hasSkinnedMesh && this.childNodes.length === 0) {
      limitations.push('Single-mesh geometry without child sub-nodes; root-level motion only.');
    } else if (!this.hasSkinnedMesh) {
      limitations.push('Rigid child sub-node articulation (no skeletal skinning weights).');
    }

    return {
      topology: this.profile,
      animationSource,
      clipNames: [...this.state.clipNames],
      supportedSemantics: [...ALL_SEMANTIC_STATES],
      articulatedNodeCount: this.childNodes.length,
      hasSkinnedMesh: this.hasSkinnedMesh,
      lodTier: this.lodTier,
      knownLimitations: limitations,
    };
  }

  public resetToRestPose(): void {
    this.state.time = 0;
    if (this.mixer) {
      this.mixer.setTime(0);
    }
    this.restoreRestTransforms();
  }

  private restoreRestTransforms(): void {
    if (this.targetRoot) {
      this.targetRoot.position.copy(this.basePos);
      this.targetRoot.rotation.copy(this.baseRot);
      this.targetRoot.scale.copy(this.baseScale);
    }
    for (const c of this.childNodes) {
      c.node.position.copy(c.restPos);
      c.node.rotation.copy(c.restRot);
      c.node.scale.copy(c.restScale);
    }
  }

  public restart(): void {
    this.state.time = 0;
    if (this.currentAction) {
      this.currentAction.reset().play();
    }
    if (this.mixer) {
      this.mixer.setTime(0);
    }
    this.applyProcedural(0);
  }

  public scrub(normalized01: number): void {
    const t = Math.max(0, Math.min(1, normalized01)) * this.state.duration;
    this.state.time = t;
    if (this.mixer) {
      this.mixer.setTime(t);
    }
    this.applyProcedural(t);
  }

  public update(dt: number): void {
    if (!this.targetRoot) return;
    if (this.state.playing) {
      const step = dt * this.state.speed;
      this.state.time += step;
      if (this.state.loop && this.state.duration > 0) {
        this.state.time %= this.state.duration;
      } else if (this.state.time > this.state.duration) {
        this.state.time = this.state.duration;
        this.state.playing = false;
      }
      if (this.mixer) {
        this.mixer.update(step);
      }
    }
    this.applyProcedural(this.state.time);
  }

  private applyProcedural(t: number): void {
    const root = this.targetRoot;
    if (!root) return;

    // Neutral external GLBs never receive Drakken creature wobble or roll.
    if (this.profile === 'neutral_external') {
      return;
    }

    // Restore rest transforms before deterministic evaluation so repeated loops never drift.
    if (!this.mixer) {
      this.restoreRestTransforms();
    } else {
      root.position.copy(this.basePos);
      root.rotation.copy(this.baseRot);
      root.scale.copy(this.baseScale);
    }

    const sem = this.state.semantic;
    const amp =
      sem === 'action'
        ? 1.0
        : sem === 'prepare'
        ? 0.78
        : sem === 'recovery'
        ? 0.52
        : sem === 'transit' || sem === 'approach'
        ? 0.65
        : sem === 'disengage'
        ? 0.6
        : sem === 'turn'
        ? 0.7
        : 0.25;

    const freqMul =
      sem === 'action'
        ? 1.35
        : sem === 'prepare'
        ? 1.15
        : sem === 'transit' || sem === 'approach'
        ? 1.1
        : sem === 'recovery'
        ? 0.75
        : sem === 'disengage'
        ? 0.9
        : 0.65;

    updateEmissiveActivity(this.emissiveChannels, amp, t);
    const turnBias = sem === 'turn' ? Math.sin(t * 1.4) * 0.65 : sem === 'disengage' ? -0.25 : 0;
    const anticipatePitch = sem === 'prepare' ? -0.07 : sem === 'action' ? 0.05 : 0;
    const articulateChildren = !this.mixer && this.lodTier !== 'low_resource';
    const childDamp = this.lodTier === 'balanced' ? 0.7 : 1.0;

    switch (this.profile) {
      case 'mineral_quadruped': {
        root.position.y = this.basePos.y + Math.sin(t * 2.6 * freqMul) * 0.06 * amp;
        root.rotation.x = this.baseRot.x + anticipatePitch + Math.sin(t * 2.0 * freqMul) * 0.05 * amp;
        root.rotation.y = this.baseRot.y + turnBias;
        root.rotation.z = this.baseRot.z + Math.cos(t * 1.7 * freqMul) * 0.04 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const stridePhase = t * 2.6 * freqMul + c.index * 1.57;
            c.node.rotation.x = c.restRot.x + Math.sin(stridePhase) * 0.08 * amp * childDamp;
            c.node.position.y = c.restPos.y + Math.max(0, Math.cos(stridePhase)) * 0.03 * amp * childDamp;
          }
        }
        break;
      }
      case 'vortex_column': {
        const spinRate = sem === 'action' ? 1.85 : sem === 'prepare' ? 1.2 : 0.45;
        root.rotation.y = this.baseRot.y + t * spinRate + turnBias;
        root.position.y = this.basePos.y + Math.sin(t * 2.2 * freqMul) * 0.12 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const dir = c.index % 2 === 0 ? 1 : -1;
            c.node.rotation.y = c.restRot.y + t * spinRate * dir * (0.45 + c.normIndex * 0.5) * childDamp;
            c.node.position.y = c.restPos.y + Math.sin(t * 2.4 + c.normIndex * 2.0) * 0.04 * amp * childDamp;
          }
        }
        break;
      }
      case 'winged_chorister': {
        root.position.y = this.basePos.y + Math.sin(t * 4.2 * freqMul) * 0.14 * amp;
        root.rotation.z = this.baseRot.z + Math.sin(t * 6.0 * freqMul) * 0.08 * amp;
        root.rotation.x = this.baseRot.x + anticipatePitch;
        root.rotation.y = this.baseRot.y + turnBias;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const flap = Math.sin(t * 5.2 * freqMul - c.normIndex * 0.8) * 0.18 * amp * childDamp;
            if (c.side !== 0) {
              c.node.rotation.z = c.restRot.z + c.side * flap;
            } else {
              c.node.rotation.x = c.restRot.x + flap * 0.35;
            }
          }
        }
        break;
      }
      case 'serpentine_wyrm': {
        root.position.x = this.basePos.x + Math.sin(t * 2.3 * freqMul) * 0.12 * amp;
        root.position.y = this.basePos.y + Math.cos(t * 1.9 * freqMul) * 0.1 * amp;
        root.rotation.z = this.baseRot.z + Math.sin(t * 2.3 * freqMul) * 0.14 * amp;
        root.rotation.y = this.baseRot.y + Math.cos(t * 1.4 * freqMul) * 0.1 * amp + turnBias;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const wavePhase = t * 3.0 * freqMul - c.normIndex * 2.4;
            c.node.rotation.y = c.restRot.y + Math.sin(wavePhase) * 0.16 * amp * childDamp;
            c.node.rotation.z = c.restRot.z + Math.cos(wavePhase) * 0.08 * amp * childDamp;
          }
        }
        break;
      }
      case 'orbital_titan': {
        root.rotation.y = this.baseRot.y + t * 0.18 + turnBias;
        root.rotation.z = this.baseRot.z + Math.sin(t * 0.6) * 0.08 * amp;
        root.position.y = this.basePos.y + Math.sin(t * 0.8) * 0.1 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            c.node.rotation.z =
              c.restRot.z + Math.sin(t * 0.45 + c.normIndex * 1.6) * 0.035 * amp * childDamp;
          }
        }
        break;
      }
      case 'ring_serpent': {
        root.rotation.z = this.baseRot.z + t * (sem === 'action' ? 1.1 : 0.4);
        root.rotation.y = this.baseRot.y + turnBias;
        root.position.y = this.basePos.y + Math.sin(t * 2.4 * freqMul) * 0.1 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const wave = Math.sin(t * 2.8 * freqMul - c.normIndex * 2.2) * 0.14 * amp * childDamp;
            c.node.rotation.x = c.restRot.x + wave;
          }
        }
        break;
      }
      case 'gantry_leviathan':
      case 'furnace_crucible':
      case 'extrusion_engine': {
        const pulse = 1 + Math.sin(t * 2.4 * freqMul) * 0.025 * amp;
        root.scale.copy(this.baseScale).multiplyScalar(pulse);
        root.position.y = this.basePos.y + Math.sin(t * 1.8 * freqMul) * 0.05 * amp;
        root.rotation.x = this.baseRot.x + anticipatePitch + Math.sin(t * 2.5 * freqMul) * 0.04 * amp;
        root.rotation.y = this.baseRot.y + turnBias;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const stroke = Math.sin(t * 2.8 * freqMul + c.index * 0.9) * 0.05 * amp * childDamp;
            c.node.position.y = c.restPos.y + stroke;
          }
        }
        break;
      }
    }
  }

  public dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.actions.clear();
    this.currentAction = null;
    this.childNodes = [];
    this.targetRoot = null;
  }
}
