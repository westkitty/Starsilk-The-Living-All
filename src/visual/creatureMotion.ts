import * as THREE from 'three';

/**
 * One Body, One Motion (Visual Proposal #7).
 *
 * The single creature motion core shared by the canon simulator, the Worldbuilder and
 * DRAXIS (previously two copies with diverging constants). It adds:
 *  - smoothed semantic blending: amplitude/frequency/spin ease toward the target state with
 *    a critically damped response (no pops), and phase/spin are integrated so frequency
 *    changes never jump the pose;
 *  - size-aware cadence (∝ 1/√size, from canonical metres) and amplitude (∝ body radius);
 *  - velocity-driven banking into turns and pitching under acceleration;
 *  - spring follow-through on articulated parts, excited by the body's own motion and by an
 *    external environmental force (the Flux Field);
 *  - deterministic scrubbing (springs reset to rest, phase evaluated in closed form).
 */

export type MotionSemantic = 'idle' | 'transit' | 'turn' | 'approach' | 'prepare' | 'action' | 'recovery' | 'disengage';

export type MotionProfile =
  | 'mineral_quadruped'
  | 'vortex_column'
  | 'winged_chorister'
  | 'serpentine_wyrm'
  | 'orbital_titan'
  | 'ring_serpent'
  | 'gantry_leviathan'
  | 'furnace_crucible'
  | 'extrusion_engine'
  | 'neutral_external';

export interface SemanticMotion {
  amp: number;
  freqMul: number;
  spin: number;
  ringSpin: number;
  pitch: number;
}

export const SEMANTIC_MOTION: Record<MotionSemantic, SemanticMotion> = {
  idle: { amp: 0.25, freqMul: 0.65, spin: 0.45, ringSpin: 0.4, pitch: 0 },
  transit: { amp: 0.65, freqMul: 1.1, spin: 0.45, ringSpin: 0.4, pitch: 0 },
  approach: { amp: 0.65, freqMul: 1.1, spin: 0.45, ringSpin: 0.4, pitch: 0 },
  turn: { amp: 0.7, freqMul: 0.65, spin: 0.45, ringSpin: 0.4, pitch: 0 },
  prepare: { amp: 0.78, freqMul: 1.15, spin: 1.2, ringSpin: 0.4, pitch: -0.07 },
  action: { amp: 1.0, freqMul: 1.35, spin: 1.85, ringSpin: 1.1, pitch: 0.05 },
  recovery: { amp: 0.52, freqMul: 0.75, spin: 0.45, ringSpin: 0.4, pitch: 0 },
  disengage: { amp: 0.6, freqMul: 0.9, spin: 0.45, ringSpin: 0.4, pitch: 0 },
};

/** Seconds to settle ~95% of the way to a new semantic state (shared timing). */
export const MOTION_BLEND_SECONDS = 0.6;

export interface ArticulatedChild {
  node: THREE.Object3D;
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  restScale: THREE.Vector3;
  index: number;
  normIndex: number;
  side: -1 | 0 | 1;
}

/** Cadence multiplier from canonical size: a 1 km creature is the reference. */
export function cadenceForSize(canonicalMeters: number | undefined): number {
  if (!canonicalMeters || !Number.isFinite(canonicalMeters)) return 1;
  const rel = Math.min(25, Math.max(0.25, canonicalMeters / 1000));
  return 1 / Math.sqrt(rel);
}

interface SpringState {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

const SPRING_STEP = 1 / 60;

export class CreatureMotion {
  private target: SemanticMotion = { ...SEMANTIC_MOTION.idle };
  private current: SemanticMotion = { ...SEMANTIC_MOTION.idle };
  private semantic: MotionSemantic = 'idle';
  private phase = 0;
  private spinAngle = 0;
  private ringAngle = 0;
  private springs: SpringState[] = [];
  private springAccumulator = 0;
  private lastWorldPos: THREE.Vector3 | null = null;
  private velocity = new THREE.Vector3();
  private accel = new THREE.Vector3();
  private bank = 0;
  private kinPitch = 0;
  /** External force in the creature's local frame (e.g. stellar outflow), unit-less 0..1. */
  public readonly externalForce = new THREE.Vector3();
  public cadence = 1;
  /** Translation amplitude scale (≈ body radius / 1.5). */
  public motionScale = 1;
  public springsEnabled = true;

  constructor(public readonly profile: MotionProfile) {}

  public setSemantic(sem: MotionSemantic, immediate = false): void {
    this.semantic = sem;
    this.target = { ...SEMANTIC_MOTION[sem] };
    if (immediate) this.current = { ...this.target };
  }

  public getSemantic(): MotionSemantic {
    return this.semantic;
  }

  public getBlendedAmplitude(): number {
    return this.current.amp;
  }

  public resetSprings(count: number): void {
    this.springs = Array.from({ length: count }, () => ({ x: 0, z: 0, vx: 0, vz: 0 }));
    this.springAccumulator = 0;
    this.bank = 0;
    this.kinPitch = 0;
    this.lastWorldPos = null;
    this.velocity.set(0, 0, 0);
    this.accel.set(0, 0, 0);
  }

  /** Advance blending, phase and spin by dt (seconds). */
  public advance(dt: number): void {
    const k = 1 - Math.exp((-3 * dt) / MOTION_BLEND_SECONDS);
    const c = this.current;
    const t = this.target;
    c.amp += (t.amp - c.amp) * k;
    c.freqMul += (t.freqMul - c.freqMul) * k;
    c.spin += (t.spin - c.spin) * k;
    c.ringSpin += (t.ringSpin - c.ringSpin) * k;
    c.pitch += (t.pitch - c.pitch) * k;
    this.phase += dt * c.freqMul * this.cadence;
    this.spinAngle += dt * c.spin * this.cadence;
    this.ringAngle += dt * c.ringSpin * this.cadence;
  }

  /** Closed-form state at time t with the target state fully settled (scrubbing). */
  public snap(t: number): void {
    this.current = { ...this.target };
    this.phase = t * this.current.freqMul * this.cadence;
    this.spinAngle = t * this.current.spin * this.cadence;
    this.ringAngle = t * this.current.ringSpin * this.cadence;
    this.resetSprings(this.springs.length);
  }

  /** Feed the body's world position each frame to derive bank and pitch from its motion. */
  public observe(worldPos: THREE.Vector3, parentWorldQuat: THREE.Quaternion, dt: number): void {
    if (dt <= 0) return;
    if (this.lastWorldPos) {
      const v = worldPos.clone().sub(this.lastWorldPos).divideScalar(dt);
      const a = v.clone().sub(this.velocity).divideScalar(dt);
      const s = 1 - Math.exp(-dt * 4);
      this.accel.lerp(a, s);
      this.velocity.copy(v);
      // Acceleration in the creature's local frame: lateral → bank, longitudinal → pitch.
      const local = this.accel.clone().applyQuaternion(parentWorldQuat.clone().invert());
      const norm = Math.max(1e-3, this.motionScale * 6);
      const targetBank = THREE.MathUtils.clamp(-local.x / norm, -0.35, 0.35);
      const targetPitch = THREE.MathUtils.clamp(-local.z / norm, -0.2, 0.2);
      this.bank += (targetBank - this.bank) * s;
      this.kinPitch += (targetPitch - this.kinPitch) * s;
    } else {
      this.lastWorldPos = new THREE.Vector3();
    }
    this.lastWorldPos!.copy(worldPos);
  }

  private stepSprings(dt: number): void {
    if (!this.springsEnabled || this.springs.length === 0) return;
    this.springAccumulator += Math.min(dt, 0.1);
    const stiffness = 38;
    const damping = 7.5;
    while (this.springAccumulator >= SPRING_STEP) {
      this.springAccumulator -= SPRING_STEP;
      const drive = this.current.amp;
      for (let i = 0; i < this.springs.length; i++) {
        const sp = this.springs[i];
        const lag = (i + 1) / this.springs.length;
        // Follow-through: parts lag behind banking/pitching and are pushed by the field.
        const fx = (-this.kinPitch * 2.2 + this.externalForce.z * 0.6) * lag * drive * stiffness;
        const fz = (this.bank * 2.2 - this.externalForce.x * 0.6) * lag * drive * stiffness;
        sp.vx += (fx - stiffness * sp.x - damping * sp.vx) * SPRING_STEP;
        sp.vz += (fz - stiffness * sp.z - damping * sp.vz) * SPRING_STEP;
        sp.x += sp.vx * SPRING_STEP;
        sp.z += sp.vz * SPRING_STEP;
      }
    }
  }

  /**
   * Applies the profile pose. `root` has already been reset to base transforms by the caller
   * (base*), children to rest. `articulate` gates child motion (LOD / authored clips).
   */
  public apply(
    root: THREE.Object3D,
    base: { pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 },
    children: ArticulatedChild[],
    dt: number,
    opts: { articulate: boolean; childDamp: number },
  ): void {
    if (this.profile === 'neutral_external') return;
    this.stepSprings(dt);
    const c = this.current;
    const amp = c.amp;
    const ms = this.motionScale;
    const p = this.phase; // integrated phase (already includes freqMul and cadence)
    const sem = this.semantic;
    const turnBias = sem === 'turn' ? Math.sin(p * 2.15) * 0.65 : sem === 'disengage' ? -0.25 : 0;
    const anticipatePitch = c.pitch;
    const art = opts.articulate;
    const cd = opts.childDamp;

    switch (this.profile) {
      case 'mineral_quadruped': {
        root.position.y = base.pos.y + Math.sin(p * 2.6) * 0.06 * amp * ms;
        root.rotation.x = base.rot.x + anticipatePitch + Math.sin(p * 2.0) * 0.05 * amp;
        root.rotation.y = base.rot.y + turnBias;
        root.rotation.z = base.rot.z + Math.cos(p * 1.7) * 0.04 * amp;
        if (art) for (const ch of children) {
          const stride = p * 2.6 + ch.index * 1.57;
          ch.node.rotation.x = ch.restRot.x + Math.sin(stride) * 0.08 * amp * cd;
          ch.node.position.y = ch.restPos.y + Math.max(0, Math.cos(stride)) * 0.03 * amp * cd * ms;
        }
        break;
      }
      case 'vortex_column': {
        root.rotation.y = base.rot.y + this.spinAngle + turnBias;
        root.position.y = base.pos.y + Math.sin(p * 2.2) * 0.12 * amp * ms;
        if (art) for (const ch of children) {
          const dir = ch.index % 2 === 0 ? 1 : -1;
          ch.node.rotation.y = ch.restRot.y + this.spinAngle * dir * (0.45 + ch.normIndex * 0.5) * cd;
          ch.node.position.y = ch.restPos.y + Math.sin(p * 2.4 + ch.normIndex * 2.0) * 0.04 * amp * cd * ms;
        }
        break;
      }
      case 'winged_chorister': {
        root.position.y = base.pos.y + Math.sin(p * 4.2) * 0.14 * amp * ms;
        root.rotation.z = base.rot.z + Math.sin(p * 6.0) * 0.08 * amp;
        root.rotation.x = base.rot.x + anticipatePitch;
        root.rotation.y = base.rot.y + turnBias;
        if (art) for (const ch of children) {
          const flap = Math.sin(p * 5.2 - ch.normIndex * 0.8) * 0.18 * amp * cd;
          if (ch.side !== 0) ch.node.rotation.z = ch.restRot.z + ch.side * flap;
          else ch.node.rotation.x = ch.restRot.x + flap * 0.35;
        }
        break;
      }
      case 'serpentine_wyrm': {
        root.position.x = base.pos.x + Math.sin(p * 2.3) * 0.12 * amp * ms;
        root.position.y = base.pos.y + Math.cos(p * 1.9) * 0.1 * amp * ms;
        root.rotation.z = base.rot.z + Math.sin(p * 2.3) * 0.14 * amp;
        root.rotation.y = base.rot.y + Math.cos(p * 1.4) * 0.1 * amp + turnBias;
        if (art) for (const ch of children) {
          const wave = p * 3.0 - ch.normIndex * 2.4;
          ch.node.rotation.y = ch.restRot.y + Math.sin(wave) * 0.16 * amp * cd;
          ch.node.rotation.z = ch.restRot.z + Math.cos(wave) * 0.08 * amp * cd;
        }
        break;
      }
      case 'orbital_titan': {
        root.rotation.y = base.rot.y + this.spinAngle * 0.4 + turnBias;
        root.rotation.z = base.rot.z + Math.sin(p * 0.9) * 0.08 * amp;
        root.position.y = base.pos.y + Math.sin(p * 1.2) * 0.1 * amp * ms;
        if (art) for (const ch of children) {
          ch.node.rotation.z = ch.restRot.z + Math.sin(p * 0.7 + ch.normIndex * 1.6) * 0.035 * amp * cd;
        }
        break;
      }
      case 'ring_serpent': {
        root.rotation.z = base.rot.z + this.ringAngle;
        root.rotation.y = base.rot.y + turnBias;
        root.position.y = base.pos.y + Math.sin(p * 2.4) * 0.1 * amp * ms;
        if (art) for (const ch of children) {
          ch.node.rotation.x = ch.restRot.x + Math.sin(p * 2.8 - ch.normIndex * 2.2) * 0.14 * amp * cd;
        }
        break;
      }
      case 'gantry_leviathan':
      case 'furnace_crucible':
      case 'extrusion_engine': {
        const pulse = 1 + Math.sin(p * 2.4) * 0.025 * amp;
        root.scale.copy(base.scale).multiplyScalar(pulse);
        root.position.y = base.pos.y + Math.sin(p * 1.8) * 0.05 * amp * ms;
        root.rotation.x = base.rot.x + anticipatePitch + Math.sin(p * 2.5) * 0.04 * amp;
        root.rotation.y = base.rot.y + turnBias;
        if (art) for (const ch of children) {
          ch.node.position.y = ch.restPos.y + Math.sin(p * 2.8 + ch.index * 0.9) * 0.05 * amp * cd * ms;
        }
        break;
      }
    }

    // Kinematic banking/pitching from real motion, applied on top of the profile.
    root.rotation.z += this.bank;
    root.rotation.x += this.kinPitch;

    // Spring follow-through on articulated parts.
    if (art && this.springsEnabled) {
      for (let i = 0; i < children.length && i < this.springs.length; i++) {
        children[i].node.rotation.x += this.springs[i].x * cd;
        children[i].node.rotation.z += this.springs[i].z * cd;
      }
    }
  }

  /** Spring deflection magnitude (telemetry / tests). */
  public springEnergy(): number {
    return this.springs.reduce((s, sp) => s + Math.abs(sp.x) + Math.abs(sp.z), 0);
  }
}

/** Bounding radius of a model in its root's local frame (for motionScale). */
export function localBoundingRadius(root: THREE.Object3D): number {
  const saved = { p: root.position.clone(), q: root.quaternion.clone(), s: root.scale.clone() };
  root.position.set(0, 0, 0);
  root.quaternion.identity();
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  const sphere = new THREE.Box3().setFromObject(root).getBoundingSphere(new THREE.Sphere());
  root.position.copy(saved.p);
  root.quaternion.copy(saved.q);
  root.scale.copy(saved.s);
  root.updateMatrixWorld(true);
  return Number.isFinite(sphere.radius) && sphere.radius > 0 ? sphere.radius : 1;
}

/**
 * Cyclic Coordinate Descent IK over any chain of Object3Ds (bones or rigid pivots).
 * Rotates each joint, tip-to-root, to bring `effector` toward `target` (world space).
 * `weight` (0..1) blends the correction so contact can ease in/out with the envelope.
 * Returns the remaining effector→target distance.
 */
export function solveCcdChain(
  chain: THREE.Object3D[],
  effector: THREE.Object3D,
  target: THREE.Vector3,
  opts: { iterations?: number; weight?: number; maxAnglePerJoint?: number } = {},
): number {
  const iterations = opts.iterations ?? 6;
  const weight = THREE.MathUtils.clamp(opts.weight ?? 1, 0, 1);
  const maxAngle = opts.maxAnglePerJoint ?? 0.35;
  const jointPos = new THREE.Vector3();
  const effPos = new THREE.Vector3();
  const toEff = new THREE.Vector3();
  const toTarget = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  for (let it = 0; it < iterations; it++) {
    for (let i = chain.length - 1; i >= 0; i--) {
      const joint = chain[i];
      joint.updateMatrixWorld(true);
      joint.getWorldPosition(jointPos);
      effector.getWorldPosition(effPos);
      toEff.subVectors(effPos, jointPos);
      toTarget.subVectors(target, jointPos);
      if (toEff.lengthSq() < 1e-10 || toTarget.lengthSq() < 1e-10) continue;
      toEff.normalize();
      toTarget.normalize();
      const angle = Math.min(maxAngle, Math.acos(THREE.MathUtils.clamp(toEff.dot(toTarget), -1, 1))) * weight;
      if (angle < 1e-5) continue;
      const axisWorld = new THREE.Vector3().crossVectors(toEff, toTarget);
      if (axisWorld.lengthSq() < 1e-12) continue;
      axisWorld.normalize();
      // Express the world-space axis in the joint's parent frame, then rotate the joint.
      (joint.parent ?? joint).getWorldQuaternion(parentQ);
      const axisLocal = axisWorld.applyQuaternion(parentQ.invert());
      q.setFromAxisAngle(axisLocal, angle);
      joint.quaternion.premultiply(q);
    }
  }
  effector.updateMatrixWorld(true);
  return effector.getWorldPosition(effPos).distanceTo(target);
}
