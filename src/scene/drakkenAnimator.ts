import * as THREE from 'three';
import { collectArticulationNodes } from '../visual/renderBudget';
import { updateEmissiveActivity, type EmissiveChannel } from '../visual/materialStandard';
import { getActiveEnvironmentField } from '../visual/environmentField';
import { CreatureMotion, cadenceForSize, localBoundingRadius, type MotionProfile } from '../visual/creatureMotion';
import { DrakkenUnitState } from '../sim/forceComposition';
import { DrakkenAnimationProfile } from './drakkenRegistry';
import type { AnimationLodTier } from '../cartographer/entityArticulation';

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
 * Unified animation controller for both authored GLTF AnimationClips
 * and topology-specific simulation-state-driven articulation.
 */
export class DrakkenAnimator {
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private activeSemanticKey: 'idle' | 'transit' | 'action' | null = null;
  private modelRoot: THREE.Object3D | null = null;
  private basePos = new THREE.Vector3();
  private baseRot = new THREE.Euler();
  private baseScale = new THREE.Vector3(1, 1, 1);
  private childNodes: ArticulatedChildNode[] = [];
  private lodTier: AnimationLodTier = 'high_fidelity';

  constructor(profile: DrakkenAnimationProfile) {
    this.motion = new CreatureMotion(profile as MotionProfile);
  }

  public setAnimationLod(lod: AnimationLodTier): void {
    this.lodTier = lod;
  }

  public getAnimationLod(): AnimationLodTier {
    return this.lodTier;
  }

  public getActiveActionCount(): number {
    let count = 0;
    for (const action of this.actions.values()) {
      if (action.isRunning()) count++;
    }
    return count;
  }

  private emissiveChannels: EmissiveChannel[] = [];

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

  /** Size-aware cadence (∝ 1/√size) from the strain's canonical metres. */
  public setCanonicalScale(meters: number | undefined): void {
    this.motion.cadence = cadenceForSize(meters);
  }

  public setEmissiveChannels(channels: EmissiveChannel[]): void {
    this.emissiveChannels = channels;
  }

  public bindModel(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]): void {
    this.disposeMixer();
    this.modelRoot = root;
    this.basePos.copy(root.position);
    this.baseRot.copy(root.rotation);
    this.baseScale.copy(root.scale);
    this.childNodes = [];

    const candidates = collectArticulationNodes(root);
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

    if (clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(root);
      for (const clip of clips) {
        const key = clip.name || `clip_${this.actions.size}`;
        this.actions.set(key, this.mixer.clipAction(clip));
      }
      this.syncClipForSemantic('idle');
    }
  }

  private syncClipForSemantic(semKey: 'idle' | 'transit' | 'action'): void {
    if (!this.mixer || this.actions.size === 0 || this.activeSemanticKey === semKey) return;
    this.activeSemanticKey = semKey;

    const searchOrder: Record<'idle' | 'transit' | 'action', string[]> = {
      idle: ['idle', 'rest', 'hover'],
      transit: ['transit', 'move', 'fly', 'swim', 'walk', 'idle'],
      action: ['action', 'attack', 'work', 'prepare', 'transit', 'idle'],
    };

    let chosen: THREE.AnimationAction | undefined;
    for (const token of searchOrder[semKey]) {
      for (const [name, act] of this.actions.entries()) {
        if (name.toLowerCase().includes(token)) {
          chosen = act;
          break;
        }
      }
      if (chosen) break;
    }
    if (!chosen) {
      chosen = this.actions.values().next().value;
    }

    if (chosen && chosen !== this.activeAction) {
      chosen.reset();
      chosen.setLoop(THREE.LoopRepeat, Infinity);
      chosen.play();
      if (this.activeAction) {
        this.activeAction.crossFadeTo(chosen, 0.35, true);
      }
      this.activeAction = chosen;
    }
  }

  public update(unit: DrakkenUnitState, simTime: number, simDt: number): void {
    if (!this.modelRoot) return;

    const isMoving =
      unit.activityState === 'approaching_deep_space' || unit.activityState === 'transiting';
    const isWorking =
      unit.activityState === 'active' || unit.activityState === 'transferring';
    const semKey: 'idle' | 'transit' | 'action' = isWorking
      ? 'action'
      : isMoving
      ? 'transit'
      : 'idle';
    const speedScale = isWorking ? 1.25 : isMoving ? 1.0 : 0.35;

    if (this.mixer) {
      this.syncClipForSemantic(semKey);
      if (simDt > 0) {
        this.mixer.update(simDt * speedScale);
      }
    }

    // One Body, One Motion: the shared core (same constants as DRAXIS and the Worldbuilder).
    const root = this.modelRoot;
    this.motion.setSemantic(semKey);
    updateEmissiveActivity(this.emissiveChannels, isWorking ? 1 : isMoving ? 0.5 : 0.15, simTime);
    const articulateChildren = !this.mixer && this.lodTier !== 'low_resource';
    const childDamp = this.lodTier === 'balanced' ? 0.7 : 1.0;
    this.motion.springsEnabled = this.lodTier === 'high_fidelity';

    root.position.copy(this.basePos);
    root.rotation.copy(this.baseRot);
    root.scale.copy(this.baseScale);
    if (!this.mixer) {
      for (const c of this.childNodes) {
        c.node.position.copy(c.restPos);
        c.node.rotation.copy(c.restRot);
        c.node.scale.copy(c.restScale);
      }
    }
    if (simDt > 0) {
      this.motion.advance(simDt);
      const parent = root.parent;
      if (parent) {
        parent.getWorldPosition(this.tmpWorldPos);
        parent.getWorldQuaternion(this.tmpWorldQuat);
        this.applyFieldForce();
        this.motion.observe(this.tmpWorldPos, this.tmpWorldQuat, simDt);
      }
    }
    this.motion.apply(root, { pos: this.basePos, rot: this.baseRot, scale: this.baseScale }, this.childNodes, simDt, {
      articulate: articulateChildren,
      childDamp,
    });
  }

  private disposeMixer(): void {
    if (this.mixer && this.modelRoot) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.modelRoot);
    }
    this.actions.clear();
    this.activeAction = null;
    this.activeSemanticKey = null;
    this.childNodes = [];
    this.mixer = null;
    this.modelRoot = null;
  }

  public dispose(): void {
    this.disposeMixer();
  }
}
