import * as THREE from 'three';
import { collectArticulationNodes } from '../visual/renderBudget';
import { updateEmissiveActivity, type EmissiveChannel } from '../visual/materialStandard';
import { getActiveEnvironmentField } from '../visual/environmentField';
import { CreatureMotion, solveCcdChain, cadenceForSize, localBoundingRadius, type MotionProfile, type MotionSemantic } from '../visual/creatureMotion';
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

  private motion: CreatureMotion;

  /** The Flux Field pushes trailing parts (springs) in the creature's local frame. */
  private applyFieldForce(): void {
    const field = getActiveEnvironmentField();
    if (!field) {
      this.motion.externalForce.set(0, 0, 0);
      return;
    }
    const v = field.sample(this.tmpWorldPos, this.motion.externalForce);
    v.applyQuaternion(this.tmpWorldQuat.clone().invert()).multiplyScalar(0.5);
    if (v.length() > 1) v.normalize();
  }
  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpWorldQuat = new THREE.Quaternion();
  private canonicalMeters: number | undefined;

  constructor(private profile: DraxisAnimatorProfile) {
    this.motion = new CreatureMotion(profile as MotionProfile);
  }

  /** Size-aware cadence: large creatures move with titanic slowness (∝ 1/√size). */
  private contactTarget: THREE.Vector3 | null = null;
  private contactWeight = 0;

  /**
   * Contact IK: while interacting, a skinned creature's spine reaches its head toward the
   * surface contact point (eased by `weight`). Pass null to release.
   */
  public setContactTarget(target: THREE.Vector3 | null, weight = 1): void {
    this.contactTarget = target ? target.clone() : null;
    this.contactWeight = weight;
  }

  public setCanonicalScale(meters: number | undefined): void {
    this.canonicalMeters = meters;
    this.motion.cadence = cadenceForSize(meters);
  }

  public setProfile(profile: DraxisAnimatorProfile): void {
    this.profile = profile;
    const sem = this.motion.getSemantic();
    this.motion = new CreatureMotion(profile as MotionProfile);
    this.motion.cadence = cadenceForSize(this.canonicalMeters);
    this.motion.setSemantic(sem, true);
    this.motion.resetSprings(this.childNodes.length);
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

    this.motion.motionScale = THREE.MathUtils.clamp((localBoundingRadius(root) * this.baseScale.x) / 1.2, 0.2, 5);
    this.motion.resetSprings(this.childNodes.length);
    this.motion.setSemantic(this.state.semantic as MotionSemantic, true);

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
    this.motion.setSemantic(semantic as MotionSemantic);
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
    this.motion.snap(0);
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
    this.motion.snap(0);
    this.applyProcedural(0);
  }

  public scrub(normalized01: number): void {
    const t = Math.max(0, Math.min(1, normalized01)) * this.state.duration;
    this.state.time = t;
    if (this.mixer) {
      this.mixer.setTime(t);
    }
    this.motion.snap(t);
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
      this.motion.advance(step);
      const parent = this.targetRoot.parent;
      if (parent) {
        parent.getWorldPosition(this.tmpWorldPos);
        parent.getWorldQuaternion(this.tmpWorldQuat);
        this.applyFieldForce();
        this.motion.observe(this.tmpWorldPos, this.tmpWorldQuat, step);
      }
      this.applyProcedural(this.state.time, step);
      return;
    }
    this.applyProcedural(this.state.time, 0);
  }

  private applyProcedural(t: number, dt = 0): void {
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

    const articulateChildren = !this.mixer && this.lodTier !== 'low_resource';
    const childDamp = this.lodTier === 'balanced' ? 0.7 : 1.0;
    this.motion.springsEnabled = this.lodTier === 'high_fidelity';
    updateEmissiveActivity(this.emissiveChannels, this.motion.getBlendedAmplitude(), t);
    // One Body, One Motion: the shared core (identical in canon, Worldbuilder and DRAXIS).
    this.motion.apply(root, { pos: this.basePos, rot: this.baseRot, scale: this.baseScale }, this.childNodes, dt, {
      articulate: articulateChildren,
      childDamp,
    });
    if (this.contactTarget && this.contactWeight > 0.01 && articulateChildren) {
      const bones = this.childNodes.map((c) => c.node).filter((n) => (n as THREE.Bone).isBone);
      if (bones.length >= 3) {
        // Spine bones descend from the head (root). The forward joints rotate so the
        // mid-body bone presses onto the contact point: the body arcs down to the surface.
        const k = Math.min(4, bones.length - 1);
        solveCcdChain(bones.slice(0, k), bones[k], this.contactTarget, { weight: this.contactWeight * 0.6, iterations: 4 });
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
