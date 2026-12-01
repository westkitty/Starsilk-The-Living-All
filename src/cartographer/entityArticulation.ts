import * as THREE from 'three';
import type { DraxisSemanticAnimation } from '../draxis/draxisRegistry';

export type AnimationLodTier = 'high_fidelity' | 'balanced' | 'low_resource';

export type AnimationSourceKind =
  | 'authored_clip'
  | 'procedural'
  | 'hybrid'
  | 'neutral_external';

export interface RigCapabilityReport {
  topology: string;
  animationSource: AnimationSourceKind;
  clipNames: string[];
  supportedSemantics: DraxisSemanticAnimation[];
  articulatedNodeCount: number;
  hasSkinnedMesh: boolean;
  lodTier: AnimationLodTier;
  knownLimitations: string[];
}

export interface EntityAnimatorHandle {
  update(dt: number): void;
  selectSemantic(semantic: DraxisSemanticAnimation): void;
  getState(): DraxisSemanticAnimation;
  setPlaying(playing: boolean): void;
  getPlaying(): boolean;
  setSpeed(speed: number): void;
  getSpeed(): number;
  restart(): void;
  scrub(normalized01: number): void;
  getNormalizedTime(): number;
  resetToRestPose(): void;
  setAnimationLod(lod: AnimationLodTier): void;
  getAnimationLod(): AnimationLodTier;
  getRigCapabilityReport(): RigCapabilityReport;
  dispose(): void;
}

export const ALL_SEMANTIC_STATES: readonly DraxisSemanticAnimation[] = [
  'idle',
  'transit',
  'turn',
  'approach',
  'prepare',
  'action',
  'recovery',
  'disengage',
];

interface PivotRest {
  node: THREE.Object3D;
  pos: THREE.Vector3;
  rot: THREE.Euler;
  scale: THREE.Vector3;
}

function capturePivot(node: THREE.Object3D | undefined): PivotRest | null {
  if (!node) return null;
  return {
    node,
    pos: node.position.clone(),
    rot: node.rotation.clone(),
    scale: node.scale.clone(),
  };
}

function restorePivot(p: PivotRest | null): void {
  if (!p) return;
  p.node.position.copy(p.pos);
  p.node.rotation.copy(p.rot);
  p.node.scale.copy(p.scale);
}

/**
 * Purposeful hierarchical pivot animator for Shardling entities.
 * Articulates only established geometric pivots (pelvisPivot, torsoPivot,
 * headPivot, haloPivot, cloakPivot) without inventing limbs or facial features.
 */
export class ShardlingAnimator implements EntityAnimatorHandle {
  private semantic: DraxisSemanticAnimation = 'idle';
  private playing = true;
  private speed = 1.0;
  private time = 0;
  private readonly cycleDuration = 6.0;
  private lodTier: AnimationLodTier = 'high_fidelity';

  private pelvis: PivotRest | null = null;
  private torso: PivotRest | null = null;
  private head: PivotRest | null = null;
  private halo: PivotRest | null = null;
  private cloak: PivotRest | null = null;
  private haloMat: THREE.MeshStandardMaterial | null = null;
  private baseEmissiveIntensity = 1.4;

  constructor(root: THREE.Object3D) {
    this.pelvis = capturePivot(root.getObjectByName('pelvisPivot'));
    this.torso = capturePivot(root.getObjectByName('torsoPivot'));
    this.head = capturePivot(root.getObjectByName('headPivot'));
    this.halo = capturePivot(root.getObjectByName('haloPivot'));
    this.cloak = capturePivot(root.getObjectByName('cloakPivot'));

    const haloMesh = this.halo?.node.children.find((c) => (c as THREE.Mesh).isMesh) as
      | THREE.Mesh
      | undefined;
    if (haloMesh && haloMesh.material instanceof THREE.MeshStandardMaterial) {
      this.haloMat = haloMesh.material;
      this.baseEmissiveIntensity = haloMesh.material.emissiveIntensity;
    }
  }

  public selectSemantic(semantic: DraxisSemanticAnimation): void {
    this.semantic = semantic;
  }

  public getState(): DraxisSemanticAnimation {
    return this.semantic;
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public getPlaying(): boolean {
    return this.playing;
  }

  public setSpeed(speed: number): void {
    this.speed = Math.max(0.05, Math.min(4.0, speed));
  }

  public getSpeed(): number {
    return this.speed;
  }

  public restart(): void {
    this.time = 0;
    this.applyPose(0);
  }

  public scrub(normalized01: number): void {
    const clamped = Math.max(0, Math.min(1, normalized01));
    this.time = clamped * this.cycleDuration;
    this.applyPose(this.time);
  }

  public getNormalizedTime(): number {
    return (this.time % this.cycleDuration) / this.cycleDuration;
  }

  public resetToRestPose(): void {
    this.time = 0;
    restorePivot(this.pelvis);
    restorePivot(this.torso);
    restorePivot(this.head);
    restorePivot(this.halo);
    restorePivot(this.cloak);
    if (this.haloMat) {
      this.haloMat.emissiveIntensity = this.baseEmissiveIntensity;
    }
  }

  public setAnimationLod(lod: AnimationLodTier): void {
    this.lodTier = lod;
  }

  public getAnimationLod(): AnimationLodTier {
    return this.lodTier;
  }

  public getRigCapabilityReport(): RigCapabilityReport {
    const nodes = [this.pelvis, this.torso, this.head, this.halo, this.cloak].filter(Boolean).length;
    return {
      topology: 'shardling_geometric_rig',
      animationSource: 'procedural',
      clipNames: [],
      supportedSemantics: [...ALL_SEMANTIC_STATES],
      articulatedNodeCount: nodes,
      hasSkinnedMesh: false,
      lodTier: this.lodTier,
      knownLimitations: [
        'Geometric pivot rig (pelvis/torso/head/halo/cloak); no articulated fingers or facial blendshapes.',
      ],
    };
  }

  public update(dt: number): void {
    if (this.playing) {
      this.time = (this.time + dt * this.speed) % this.cycleDuration;
    }
    this.applyPose(this.time);
  }

  private applyPose(t: number): void {
    const sem = this.semantic;
    const isLow = this.lodTier === 'low_resource';
    const w = (2 * Math.PI * t) / this.cycleDuration;

    // Reset before applying deterministic offsets from rest pose
    restorePivot(this.pelvis);
    restorePivot(this.torso);
    restorePivot(this.head);
    restorePivot(this.halo);
    restorePivot(this.cloak);

    let pelvisY = 0;
    let torsoPitch = 0;
    let torsoYaw = 0;
    let headPitch = 0;
    let headYaw = 0;
    let haloSpin = w;
    let haloLift = 0;
    let haloGlow = this.baseEmissiveIntensity;
    let cloakSway = 0;

    switch (sem) {
      case 'idle':
        pelvisY = Math.sin(w * 2) * 0.03;
        torsoPitch = Math.sin(w * 2) * 0.025;
        headYaw = Math.sin(w) * 0.08;
        haloLift = Math.sin(w * 2 + 0.5) * 0.025;
        cloakSway = Math.sin(w * 2 - 0.6) * 0.03;
        break;
      case 'transit':
        pelvisY = Math.abs(Math.sin(w * 4)) * 0.06;
        torsoPitch = 0.14 + Math.sin(w * 4) * 0.03;
        headPitch = -0.06;
        cloakSway = -0.14 + Math.sin(w * 4 - 0.5) * 0.06;
        haloSpin = w * 2;
        break;
      case 'turn':
        torsoYaw = Math.sin(w * 2) * 0.28;
        headYaw = Math.sin(w * 2 + 0.35) * 0.36;
        cloakSway = Math.cos(w * 2) * 0.08;
        break;
      case 'approach':
        pelvisY = Math.sin(w * 3) * 0.04;
        torsoPitch = 0.08;
        headPitch = -0.05;
        headYaw = Math.sin(w * 2) * 0.14;
        haloGlow = this.baseEmissiveIntensity * 1.15;
        break;
      case 'prepare':
        // Focused stillness & raised halo resonance (anticipation)
        pelvisY = -0.04;
        torsoPitch = -0.06;
        headPitch = -0.08;
        haloLift = 0.08;
        haloSpin = w * 3;
        haloGlow = this.baseEmissiveIntensity * 1.45;
        break;
      case 'action':
        // Resonant projection
        pelvisY = 0.05 + Math.sin(w * 3) * 0.03;
        torsoPitch = 0.11;
        headPitch = 0.04;
        haloLift = 0.1 + Math.sin(w * 4) * 0.03;
        haloSpin = w * 4;
        haloGlow = this.baseEmissiveIntensity * 1.75;
        cloakSway = -0.1 + Math.sin(w * 3) * 0.05;
        break;
      case 'recovery':
        pelvisY = Math.sin(w) * 0.02;
        torsoPitch = 0.04 * Math.cos(w);
        headPitch = 0.05;
        haloLift = 0.02;
        haloGlow = this.baseEmissiveIntensity * 0.95;
        break;
      case 'disengage':
        pelvisY = -0.02;
        torsoPitch = -0.1;
        torsoYaw = -0.22;
        headYaw = 0.18;
        cloakSway = 0.12;
        break;
    }

    if (this.pelvis) {
      this.pelvis.node.position.y = this.pelvis.pos.y + pelvisY;
    }
    if (this.torso) {
      this.torso.node.rotation.x = this.torso.rot.x + torsoPitch;
      this.torso.node.rotation.y = this.torso.rot.y + torsoYaw;
    }
    if (this.head && !isLow) {
      this.head.node.rotation.x = this.head.rot.x + headPitch;
      this.head.node.rotation.y = this.head.rot.y + headYaw;
    }
    if (this.halo) {
      this.halo.node.position.y = this.halo.pos.y + (isLow ? 0 : haloLift);
      this.halo.node.rotation.z = this.halo.rot.z + haloSpin;
    }
    if (this.cloak && !isLow) {
      this.cloak.node.rotation.x = this.cloak.rot.x + cloakSway;
    }
    if (this.haloMat) {
      this.haloMat.emissiveIntensity = haloGlow;
    }
  }

  public dispose(): void {
    this.resetToRestPose();
  }
}

interface CraftPart {
  node: THREE.Object3D;
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  restScale: THREE.Vector3;
  role: 'ring' | 'thruster' | 'beacon' | 'solar';
  mat?: THREE.MeshStandardMaterial;
  baseEmissive?: number;
}

/**
 * Mechanical-only animator for spacecraft and orbital stations.
 * Drives centrifuge rings, thruster plume/emissive intensity, navigation beacons,
 * and inertial banking — strictly avoiding organic breathing or creature wobble.
 */
export class SpacecraftMechanicalAnimator implements EntityAnimatorHandle {
  private semantic: DraxisSemanticAnimation = 'idle';
  private playing = true;
  private speed = 1.0;
  private time = 0;
  private readonly cycleDuration = 8.0;
  private lodTier: AnimationLodTier = 'high_fidelity';

  private baseRot = new THREE.Euler();
  private parts: CraftPart[] = [];

  constructor(private readonly root: THREE.Object3D) {
    this.baseRot.copy(root.rotation);
    root.traverse((obj) => {
      if (obj === root) return;
      const name = obj.name.toLowerCase();
      let role: CraftPart['role'] | null = null;
      if (name.includes('ring') || name.includes('hab') || name.includes('dock')) {
        role = 'ring';
      } else if (name.includes('thruster') || name.includes('engine') || name.includes('drive')) {
        role = 'thruster';
      } else if (name.includes('beacon') || name.includes('antenna')) {
        role = 'beacon';
      } else if (name.includes('solar') || name.includes('panel')) {
        role = 'solar';
      }
      if (!role) return;

      const mesh = obj as THREE.Mesh;
      const mat =
        mesh.isMesh && mesh.material instanceof THREE.MeshStandardMaterial
          ? mesh.material
          : undefined;
      this.parts.push({
        node: obj,
        restPos: obj.position.clone(),
        restRot: obj.rotation.clone(),
        restScale: obj.scale.clone(),
        role,
        mat,
        baseEmissive: mat?.emissiveIntensity,
      });
    });
  }

  public selectSemantic(semantic: DraxisSemanticAnimation): void {
    this.semantic = semantic;
  }

  public getState(): DraxisSemanticAnimation {
    return this.semantic;
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public getPlaying(): boolean {
    return this.playing;
  }

  public setSpeed(speed: number): void {
    this.speed = Math.max(0.05, Math.min(4.0, speed));
  }

  public getSpeed(): number {
    return this.speed;
  }

  public restart(): void {
    this.time = 0;
    this.applyPose(0);
  }

  public scrub(normalized01: number): void {
    const clamped = Math.max(0, Math.min(1, normalized01));
    this.time = clamped * this.cycleDuration;
    this.applyPose(this.time);
  }

  public getNormalizedTime(): number {
    return (this.time % this.cycleDuration) / this.cycleDuration;
  }

  public resetToRestPose(): void {
    this.time = 0;
    this.root.rotation.copy(this.baseRot);
    for (const p of this.parts) {
      p.node.position.copy(p.restPos);
      p.node.rotation.copy(p.restRot);
      p.node.scale.copy(p.restScale);
      if (p.mat && p.baseEmissive !== undefined) {
        p.mat.emissiveIntensity = p.baseEmissive;
      }
    }
  }

  public setAnimationLod(lod: AnimationLodTier): void {
    this.lodTier = lod;
  }

  public getAnimationLod(): AnimationLodTier {
    return this.lodTier;
  }

  public getRigCapabilityReport(): RigCapabilityReport {
    return {
      topology: 'spacecraft_mechanical',
      animationSource: 'procedural',
      clipNames: [],
      supportedSemantics: [...ALL_SEMANTIC_STATES],
      articulatedNodeCount: this.parts.length,
      hasSkinnedMesh: false,
      lodTier: this.lodTier,
      knownLimitations: [
        'Mechanical centrifuge/thruster/beacon articulation only; no organic deformation.',
      ],
    };
  }

  public update(dt: number): void {
    if (this.playing) {
      this.time = (this.time + dt * this.speed) % this.cycleDuration;
    }
    this.applyPose(this.time);
  }

  private applyPose(t: number): void {
    const sem = this.semantic;
    const isLow = this.lodTier === 'low_resource';
    const w = (2 * Math.PI * t) / this.cycleDuration;

    // Inertial banking only during maneuver states
    const bankTarget =
      sem === 'turn'
        ? Math.sin(w) * 0.18
        : sem === 'transit' || sem === 'approach'
        ? Math.sin(w) * 0.04
        : 0;
    this.root.rotation.z = this.baseRot.z + bankTarget;

    const thrustFactor =
      sem === 'action'
        ? 1.55
        : sem === 'transit' || sem === 'approach'
        ? 1.15
        : sem === 'disengage'
        ? 0.9
        : sem === 'prepare'
        ? 0.75
        : 0.35;

    for (const p of this.parts) {
      if (p.role === 'ring') {
        p.node.rotation.y = p.restRot.y + w * (isLow ? 0.5 : 1.0);
      } else if (p.role === 'thruster') {
        const pulse = isLow ? 1.0 : 0.94 + Math.sin(w * 6) * 0.06;
        p.node.scale.set(
          p.restScale.x,
          p.restScale.y,
          p.restScale.z * (0.7 + thrustFactor * 0.35) * pulse,
        );
        if (p.mat && p.baseEmissive !== undefined) {
          p.mat.emissiveIntensity = p.baseEmissive * thrustFactor;
        }
      } else if (p.role === 'beacon' && !isLow) {
        if (p.mat && p.baseEmissive !== undefined) {
          const blink = Math.sin(w * 4) > 0.25 ? 1.6 : 0.45;
          p.mat.emissiveIntensity = p.baseEmissive * blink;
        }
      } else if (p.role === 'solar' && !isLow) {
        p.node.rotation.x = p.restRot.x + Math.sin(w) * 0.06;
      }
    }
  }

  public dispose(): void {
    this.resetToRestPose();
  }
}
