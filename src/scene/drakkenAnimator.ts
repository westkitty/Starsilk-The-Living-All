import * as THREE from 'three';
import { collectArticulationNodes } from '../visual/renderBudget';
import { updateEmissiveActivity, type EmissiveChannel } from '../visual/materialStandard';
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

  constructor(private readonly profile: DrakkenAnimationProfile) {}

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

    // Apply topology-specific secondary articulation driven by simulation time & state
    const root = this.modelRoot;
    const amp = isWorking ? 1.0 : isMoving ? 0.65 : 0.2;
    updateEmissiveActivity(this.emissiveChannels, isWorking ? 1 : isMoving ? 0.5 : 0.15, simTime);
    const articulateChildren = !this.mixer && this.lodTier !== 'low_resource';
    const childDamp = this.lodTier === 'balanced' ? 0.7 : 1.0;

    if (!this.mixer) {
      root.scale.copy(this.baseScale);
      for (const c of this.childNodes) {
        c.node.position.copy(c.restPos);
        c.node.rotation.copy(c.restRot);
        c.node.scale.copy(c.restScale);
      }
    }

    switch (this.profile) {
      case 'mineral_quadruped': {
        root.position.y = this.basePos.y + Math.sin(simTime * 2.4) * 0.08 * amp;
        root.rotation.x = this.baseRot.x + Math.sin(simTime * 1.8) * 0.05 * amp;
        root.rotation.z = this.baseRot.z + Math.cos(simTime * 1.5) * 0.04 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const p = simTime * 2.4 + c.index * 1.57;
            c.node.rotation.x = c.restRot.x + Math.sin(p) * 0.08 * amp * childDamp;
          }
        }
        break;
      }
      case 'vortex_column': {
        const spin = isWorking ? 1.45 : 0.45;
        root.rotation.y = this.baseRot.y + simTime * spin;
        root.position.y = this.basePos.y + Math.sin(simTime * 2.1) * 0.16 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const dir = c.index % 2 === 0 ? 1 : -1;
            c.node.rotation.y = c.restRot.y + simTime * spin * dir * 0.5 * childDamp;
          }
        }
        break;
      }
      case 'winged_chorister': {
        root.position.y = this.basePos.y + Math.sin(simTime * 4.2) * 0.18 * amp;
        root.rotation.z = this.baseRot.z + Math.sin(simTime * 6.5) * 0.09 * amp;
        root.rotation.x = this.baseRot.x + Math.cos(simTime * 2.1) * 0.06 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            if (c.side !== 0) {
              c.node.rotation.z =
                c.restRot.z + c.side * Math.sin(simTime * 5.2 - c.normIndex * 0.8) * 0.18 * amp * childDamp;
            }
          }
        }
        break;
      }
      case 'serpentine_wyrm': {
        root.position.x = this.basePos.x + Math.sin(simTime * 2.2) * 0.14 * amp;
        root.position.y = this.basePos.y + Math.cos(simTime * 1.9) * 0.12 * amp;
        root.rotation.z = this.baseRot.z + Math.sin(simTime * 2.2) * 0.14 * amp;
        root.rotation.y = this.baseRot.y + Math.cos(simTime * 1.4) * 0.08 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            const wave = simTime * 3.0 - c.normIndex * 2.4;
            c.node.rotation.y = c.restRot.y + Math.sin(wave) * 0.15 * amp * childDamp;
          }
        }
        break;
      }
      case 'orbital_titan': {
        root.rotation.z = this.baseRot.z + Math.sin(simTime * 0.55) * 0.16;
        root.position.y = this.basePos.y + Math.sin(simTime * 0.7) * 0.25;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            c.node.rotation.z =
              c.restRot.z + Math.sin(simTime * 0.45 + c.normIndex * 1.6) * 0.03 * amp * childDamp;
          }
        }
        break;
      }
      case 'ring_serpent': {
        root.rotation.z = this.baseRot.z + simTime * (isWorking ? 0.95 : 0.35);
        root.position.y = this.basePos.y + Math.sin(simTime * 2.4) * 0.14 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            c.node.rotation.x =
              c.restRot.x + Math.sin(simTime * 2.6 - c.normIndex * 2.2) * 0.14 * amp * childDamp;
          }
        }
        break;
      }
      case 'gantry_leviathan': {
        root.position.y = this.basePos.y + Math.sin(simTime * 1.1) * 0.08 * amp;
        root.rotation.x = this.baseRot.x + Math.sin(simTime * 0.9) * 0.04 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            c.node.position.y = c.restPos.y + Math.sin(simTime * 2.2 + c.index * 0.9) * 0.04 * amp * childDamp;
          }
        }
        break;
      }
      case 'furnace_crucible': {
        // Slow heavy crucible throb preserving authored baseScale
        const throb = 1 + Math.sin(simTime * 2.8) * 0.025 * amp;
        root.scale.copy(this.baseScale).multiplyScalar(throb);
        root.position.y = this.basePos.y + (throb - 1) * 2.5;
        root.rotation.z = this.baseRot.z + Math.sin(simTime * 0.8) * 0.03 * amp;
        break;
      }
      case 'extrusion_engine': {
        root.position.y = this.basePos.y + Math.sin(simTime * 1.6) * 0.05 * amp;
        if (articulateChildren) {
          for (const c of this.childNodes) {
            c.node.position.z = c.restPos.z + Math.sin(simTime * 2.6 + c.index * 0.8) * 0.04 * amp * childDamp;
          }
        }
        break;
      }
    }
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
