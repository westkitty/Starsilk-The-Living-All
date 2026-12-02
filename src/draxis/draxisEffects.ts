import * as THREE from 'three';
import { EnergyBeam, StarsilkFx } from '../visual/fx';
import type { EnvironmentField } from '../visual/environmentField';
import type { DraxisEffectProfile, DraxisModelEntry, DraxisScalePolicy, DraxisSemanticAnimation } from './draxisRegistry';


/**
 * Multi-phase, strain-specific VFX system enforcing explicit coordinate-space
 * separation:
 *   1) creature-local (attached to named sockets, follows creature)
 *   2) world-space (detached drifting plumes/debris, never double-scaled)
 *   3) orbital-space (extrusion arcs / orbital ring material)
 * Environment-local persistent scars & terrain changes are handled by DraxisEnvironmentSystem.
 */
export class DraxisEffectController {
  public readonly creatureLocalGroup = new THREE.Group();
  public readonly worldSpaceGroup = new THREE.Group();
  public readonly orbitalSpaceGroup = new THREE.Group();

  private fx: StarsilkFx | null = null;
  private field: EnvironmentField | null = null;
  private socketBeam: EnergyBeam | null = null;
  private pulseRing: THREE.Mesh | null = null;
  private haloGroup = new THREE.Group();

  private entry: DraxisModelEntry | null = null;
  private enabled = true;
  private intensity = 1.0;
  private reach = 1.0;
  private scalePolicy: DraxisScalePolicy = 'inherit';

  constructor() {
    this.creatureLocalGroup.name = 'DRAXIS_VFX_CREATURE_LOCAL';
    this.worldSpaceGroup.name = 'DRAXIS_VFX_WORLD_SPACE';
    this.orbitalSpaceGroup.name = 'DRAXIS_VFX_ORBITAL_SPACE';
    this.creatureLocalGroup.add(this.haloGroup);
  }

  public configure(entry: DraxisModelEntry): void {
    this.clearEffects();
    this.entry = entry;
    const profile: DraxisEffectProfile = entry.effectProfile;
    const primary = new THREE.Color(profile.primaryColor);
    const secondary = new THREE.Color(profile.secondaryColor);

    // 1. Creature-local operational conduit / emission ring
    const ringGeo = new THREE.RingGeometry(0.45, 0.72, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: primary,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pulseRing = new THREE.Mesh(ringGeo, ringMat);
    this.pulseRing.rotation.x = -Math.PI / 2;
    this.haloGroup.add(this.pulseRing);

    // 2. Socket emission beam: world-width energy ribbon with travelling packets.
    this.socketBeam = new EnergyBeam(primary, 0.22);
    this.worldSpaceGroup.add(this.socketBeam.mesh);

    // 3. World-space particle language: stateless GPU emitter with this strain's grammar.
    const count = Math.min(320, Math.max(48, profile.particleBudget));
    this.fx = new StarsilkFx({
      kind: profile.kind,
      count,
      primary: profile.kind === 'seismic_fracture' || profile.kind === 'biomass_crucible' ? secondary : primary,
      secondary: profile.kind === 'seismic_fracture' || profile.kind === 'biomass_crucible' ? primary : secondary,
      field: this.field,
      seed: entry.code ? Number(String(entry.code).replace(/\D/g, '')) || 1 : 1,
    });
    this.worldSpaceGroup.add(this.fx.object);
  }

  /** Optional environment field (DRAXIS environment lab wind / updrafts). */
  public setField(field: EnvironmentField | null): void {
    this.field = field;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.creatureLocalGroup.visible = enabled;
    this.worldSpaceGroup.visible = enabled;
    this.orbitalSpaceGroup.visible = enabled;
  }

  public setParams(intensity: number, reach: number, policy?: DraxisScalePolicy): void {
    this.intensity = Math.max(0, Math.min(3, intensity));
    this.reach = Math.max(0.2, Math.min(5, reach));
    if (policy) this.scalePolicy = policy;
  }

  public update(
    dt: number,
    time: number,
    semantic: DraxisSemanticAnimation,
    creatureRoot: THREE.Object3D,
    creatureScale: number,
  ): void {
    if (!this.enabled || !this.entry) return;

    const isActive = semantic === 'action';
    const isPrep = semantic === 'prepare' || semantic === 'recovery';
    const isTransit = semantic === 'transit' || semantic === 'approach' || semantic === 'disengage';
    const power = isActive ? 1.0 : isPrep ? 0.55 : isTransit ? 0.35 : 0.12;
    const effectivePower = power * this.intensity;

    // Locate primary socket in world space
    const socketEntry =
      this.entry.sockets.extrusion ||
      this.entry.sockets.discharge ||
      this.entry.sockets.contact ||
      this.entry.sockets.harmonic ||
      Object.values(this.entry.sockets)[0];

    const worldPos = new THREE.Vector3();
    creatureRoot.getWorldPosition(worldPos);
    const socketLocal = socketEntry ? new THREE.Vector3(...socketEntry.position) : new THREE.Vector3(0, 0, 0);
    const socketWorld = socketLocal.clone().multiplyScalar(creatureScale).add(worldPos);

    // Position creature-local group at creature root WITHOUT double-scaling
    this.creatureLocalGroup.position.copy(worldPos);
    const policyScale =
      this.scalePolicy === 'fixed-world' ? 1.0 : this.scalePolicy === 'env-relative' ? Math.max(0.5, this.reach) : creatureScale;
    this.creatureLocalGroup.scale.setScalar(policyScale);

    if (this.pulseRing) {
      const pulse = 1 + Math.sin(time * (isActive ? 5.5 : 2.0)) * 0.22;
      this.pulseRing.scale.setScalar(pulse * this.reach);
      (this.pulseRing.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, 0.15 + effectivePower * 0.65);
    }

    if (this.socketBeam) {
      const dir = socketEntry ? new THREE.Vector3(...socketEntry.direction).normalize() : new THREE.Vector3(0, 1, 0);
      dir.applyQuaternion(creatureRoot.getWorldQuaternion(new THREE.Quaternion()));
      const length = 3.6 * this.reach * (isActive ? 1.0 : 0.55) * Math.max(0.4, creatureScale * 0.5);
      const end = socketWorld.clone().addScaledVector(dir, length);
      this.socketBeam.update(socketWorld, end, time, isActive || isPrep ? Math.min(1.6, effectivePower * 1.1) : 0, 0.18 * Math.max(0.5, creatureScale * 0.4));
    }

    // World-space particles: closed-form, deterministic, carried by the field.
    if (this.fx) {
      const dirVec = socketEntry ? new THREE.Vector3(...socketEntry.direction) : new THREE.Vector3(0, 1, 0);
      dirVec.applyQuaternion(creatureRoot.getWorldQuaternion(new THREE.Quaternion()));
      const scaleK = this.scalePolicy === 'fixed-world' ? 1 : Math.min(6, Math.max(0.25, creatureScale));
      this.fx.update({
        time,
        origin: socketWorld,
        direction: dirVec,
        activity: isActive ? 1 : isPrep ? 0.45 : isTransit ? 0.2 : 0.06,
        intensity: Math.min(2, 0.5 + effectivePower * 0.9),
        reach: 2.4 * this.reach * Math.max(0.4, scaleK * 0.45),
        size: 0.09 * Math.max(0.4, scaleK * 0.5),
      });
    }
    void dt;
  }

  public clearEffects(): void {
    if (this.pulseRing) {
      this.pulseRing.geometry.dispose();
      (this.pulseRing.material as THREE.Material).dispose();
      this.haloGroup.remove(this.pulseRing);
      this.pulseRing = null;
    }
    if (this.socketBeam) {
      this.worldSpaceGroup.remove(this.socketBeam.mesh);
      this.socketBeam.dispose();
      this.socketBeam = null;
    }
    if (this.fx) {
      this.worldSpaceGroup.remove(this.fx.object);
      this.fx.dispose();
      this.fx = null;
    }
  }
}
