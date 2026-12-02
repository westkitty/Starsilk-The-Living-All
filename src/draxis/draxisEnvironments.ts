import * as THREE from 'three';
import { EnvironmentField, type FieldSource } from '../visual/environmentField';
import type { DraxisEnvironmentId, DraxisModelEntry } from './draxisRegistry';

export interface DraxisEnvironmentSpec {
  id: DraxisEnvironmentId;
  label: string;
  description: string;
  isExperimentalFictional?: boolean;
}

export const DRAXIS_ENVIRONMENTS: DraxisEnvironmentSpec[] = [
  { id: 'neutral_chamber', label: 'Neutral Inspection Chamber', description: 'Calibrated dark cyclorama with metric grid for anatomical inspection.' },
  { id: 'rocky_terrain', label: 'Rocky Terrain Slab', description: 'Stratified basaltic crust plate with fault seams and regolith.' },
  { id: 'geological_cross_section', label: 'Geological Cross-Section', description: 'Cutaway crust-mantle block showing subsurface fracture & displacement.' },
  { id: 'volcanic_terrain', label: 'Volcanic Caldera', description: 'Active basaltic rift with magma channels and thermal ash vents.' },
  { id: 'cryogenic_terrain', label: 'Cryogenic Ice Sheet', description: 'Fractured glacial lithosphere with frozen vapor plumes.' },
  { id: 'oceanic_surface', label: 'Oceanic Hydrosphere', description: 'Deep-sea basin & wave surface for hydrological redistribution.' },
  { id: 'atmospheric_column', label: 'Atmospheric Column', description: 'Multi-altitude cloud deck and barometric pressure layers.' },
  { id: 'gas_giant', label: 'Donor Gas Giant', description: 'Banded hydrogen-helium atmosphere for siphon & pressure warfare.' },
  { id: 'orbital_space', label: 'Orbital Vacuum Frame', description: 'Deep-space orbital plane with reference starlight and debris.' },
  { id: 'planetary_surface', label: 'Planetary Curvature', description: 'Curved planetary horizon with thin atmosphere & tectonic crust.' },
  { id: 'inhabited_world', label: 'Inhabited World Demonstration', description: 'Continental settlement grid & biosphere undergoing transformation.' },
  { id: 'blood_ring_orbit', label: 'Blood Ring Orbit (Fallenstar Prime)', description: 'Gorevault -> Prepared Feedstock -> Ringthroat C.R.O.W.N. orbital extrusion.' },
];

export type DraxisOperationPhase =
  | 'before'
  | 'approaching'
  | 'active'
  | 'aftermath'
  | 'disengaged';

export interface DraxisEnvironmentState {
  envId: DraxisEnvironmentId;
  running: boolean;
  paused: boolean;
  progress: number; // 0..1
  phase: DraxisOperationPhase;
  intensity: number;
  envScale: number;
  gorevaultFeedstockReady: boolean;
  scarLevel: number;
  ringCompletion: number;
}

/**
 * Manages the 12 reusable demonstration environments and their persistent
 * environment-local transformations (fracture scars, magma glow, ice crystallization,
 * storm bands, oceanic gyre, and Blood Ring C.R.O.W.N. extrusion).
 */
export class DraxisEnvironmentSystem {
  public readonly group = new THREE.Group();
  private envMeshGroup = new THREE.Group();
  private aftermathGroup = new THREE.Group();

  private primaryMat: THREE.MeshStandardMaterial | null = null;
  private scarMesh: THREE.Mesh | null = null;
  private stormRing: THREE.Mesh | null = null;
  private bloodRingArc: THREE.Mesh | null = null;
  private feedstockStatus = false;

  public state: DraxisEnvironmentState = {
    envId: 'neutral_chamber',
    running: false,
    paused: false,
    progress: 0,
    phase: 'before',
    intensity: 1.0,
    envScale: 1.0,
    gorevaultFeedstockReady: false,
    scarLevel: 0,
    ringCompletion: 0,
  };

  constructor() {
    this.group.name = 'DRAXIS_ENVIRONMENT_ROOT';
    this.group.add(this.envMeshGroup, this.aftermathGroup);
    this.buildEnvironment('neutral_chamber');
  }

  /** Environment Lab air: each environment moves particles its own way (Flux Field). */
  public readonly field = new EnvironmentField(5, 0.12, 0.25);

  private configureField(envId: DraxisEnvironmentId): void {
    const wind = (x: number, y: number, z: number, strength: number): FieldSource => ({
      kind: 'wind',
      position: new THREE.Vector3(),
      strength,
      radius: 1,
      axis: new THREE.Vector3(x, y, z),
    });
    const table: Partial<Record<DraxisEnvironmentId, { turb: number; sources: FieldSource[] }>> = {
      volcanic_terrain: { turb: 0.35, sources: [wind(0.15, 1, 0, 0.9)] },
      atmospheric_column: { turb: 0.3, sources: [wind(1, 0.05, 0.3, 0.8)] },
      cryogenic_terrain: { turb: 0.15, sources: [wind(-1, -0.1, 0.2, 0.5)] },
      oceanic_surface: { turb: 0.25, sources: [wind(0.6, 0, 0.8, 0.6)] },
      planetary_surface: { turb: 0.2, sources: [wind(0.8, 0.1, -0.4, 0.4)] },
      inhabited_world: { turb: 0.2, sources: [wind(0.7, 0.05, 0.5, 0.35)] },
      rocky_terrain: { turb: 0.12, sources: [wind(1, 0, 0, 0.25)] },
      geological_cross_section: { turb: 0.08, sources: [] },
      gas_giant: {
        turb: 0.3,
        sources: [{ kind: 'vortex', position: new THREE.Vector3(), strength: 1.2, radius: 6, axis: new THREE.Vector3(0, 1, 0) }],
      },
      blood_ring_orbit: {
        turb: 0.06,
        sources: [{ kind: 'well', position: new THREE.Vector3(0, -3, 0), strength: 0.4, radius: 8 }],
      },
    };
    const cfg = table[envId] ?? { turb: 0.05, sources: [] }; // orbital vacuum / neutral chamber: near-calm
    this.field.setTurbulence(cfg.turb);
    this.field.setSources(cfg.sources);
  }

  public buildEnvironment(envId: DraxisEnvironmentId): void {
    this.configureField(envId);
    this.clearMeshes();
    this.state.envId = envId;
    this.group.scale.setScalar(this.state.envScale);

    if (envId === 'neutral_chamber') {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(7.5, 7.5, 0.12, 48),
        new THREE.MeshStandardMaterial({ color: 0x111622, roughness: 0.85, metalness: 0.15 }),
      );
      disc.position.y = -2.0;
      this.envMeshGroup.add(disc);
      return;
    }

    const colorByEnv: Record<DraxisEnvironmentId, { base: number; accent: number; scar: number }> = {
      neutral_chamber: { base: 0x111622, accent: 0x1e293b, scar: 0x38bdf8 },
      rocky_terrain: { base: 0x3b3530, accent: 0x5c5045, scar: 0xff5a1f },
      geological_cross_section: { base: 0x453229, accent: 0x804628, scar: 0xff7324 },
      volcanic_terrain: { base: 0x241715, accent: 0x6b1d14, scar: 0xff3c14 },
      cryogenic_terrain: { base: 0x264459, accent: 0x7dd3fc, scar: 0xa5f3fc },
      oceanic_surface: { base: 0x0c344d, accent: 0x1e6087, scar: 0x38bdf8 },
      atmospheric_column: { base: 0x1e2d40, accent: 0x94a3b8, scar: 0x67e8f9 },
      gas_giant: { base: 0x52392b, accent: 0x9c6e4e, scar: 0xfdba74 },
      orbital_space: { base: 0x090b10, accent: 0x1e293b, scar: 0xc084fc },
      planetary_surface: { base: 0x2c333f, accent: 0x4b5563, scar: 0xf87171 },
      inhabited_world: { base: 0x1f362c, accent: 0x3f6250, scar: 0xfb7185 },
      blood_ring_orbit: { base: 0x291a1d, accent: 0x4c1d24, scar: 0xdc2626 },
    };

    const pal = colorByEnv[envId];
    this.primaryMat = new THREE.MeshStandardMaterial({
      color: pal.base,
      roughness: 0.78,
      metalness: 0.18,
      flatShading: envId !== 'gas_giant' && envId !== 'oceanic_surface',
    });

    if (envId === 'gas_giant' || envId === 'planetary_surface' || envId === 'blood_ring_orbit' || envId === 'inhabited_world') {
      const radius = envId === 'gas_giant' ? 6.5 : 5.2;
      const planet = new THREE.Mesh(new THREE.SphereGeometry(radius, 36, 24), this.primaryMat);
      planet.position.set(0, -radius - 2.4, 0);
      this.envMeshGroup.add(planet);

      if (envId === 'inhabited_world') {
        const grid = new THREE.Mesh(
          new THREE.SphereGeometry(radius + 0.04, 24, 16),
          new THREE.MeshBasicMaterial({ color: 0x7dd3fc, wireframe: true, transparent: true, opacity: 0.22 }),
        );
        grid.position.copy(planet.position);
        this.envMeshGroup.add(grid);
      }

      if (envId === 'blood_ring_orbit') {
        this.bloodRingArc = new THREE.Mesh(
          new THREE.TorusGeometry(radius + 2.4, 0.26, 8, 64, Math.PI * 0.25),
          new THREE.MeshStandardMaterial({
            color: 0x8f1018,
            emissive: 0x55080e,
            emissiveIntensity: 0.9,
            roughness: 0.2,
            transparent: true,
            opacity: 0.85,
          }),
        );
        this.bloodRingArc.position.copy(planet.position);
        this.bloodRingArc.rotation.x = Math.PI / 2 - 0.18;
        this.bloodRingArc.visible = false;
        this.aftermathGroup.add(this.bloodRingArc);
      }
    } else if (envId === 'atmospheric_column' || envId === 'orbital_space') {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(5.5, 0.32, 8, 48),
        new THREE.MeshStandardMaterial({ color: pal.accent, transparent: true, opacity: 0.35 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -2.2;
      this.envMeshGroup.add(ring);
    } else {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(14, 1.8, 14), this.primaryMat);
      slab.position.y = -2.9;
      this.envMeshGroup.add(slab);

      if (envId === 'geological_cross_section') {
        const mantle = new THREE.Mesh(
          new THREE.BoxGeometry(13.8, 0.9, 13.8),
          new THREE.MeshStandardMaterial({ color: 0x8c2414, emissive: 0x5c1105, emissiveIntensity: 0.7 }),
        );
        mantle.position.y = -4.25;
        this.envMeshGroup.add(mantle);
      }
    }

    // Persistent environment-local scar / transformation overlay
    this.scarMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 3.8, 24),
      new THREE.MeshBasicMaterial({
        color: pal.scar,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scarMesh.rotation.x = -Math.PI / 2;
    this.scarMesh.position.y = -1.95;
    this.aftermathGroup.add(this.scarMesh);

    this.stormRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.14, 6, 36),
      new THREE.MeshBasicMaterial({ color: pal.scar, transparent: true, opacity: 0 }),
    );
    this.stormRing.rotation.x = Math.PI / 2;
    this.stormRing.position.y = -1.2;
    this.aftermathGroup.add(this.stormRing);

    this.applyProgressVisuals();
  }

  public start(entry?: DraxisModelEntry): void {
    this.state.running = true;
    this.state.paused = false;
    if (entry?.code === '044') {
      this.feedstockStatus = true;
      this.state.gorevaultFeedstockReady = true;
    }
  }

  public setFeedstockReady(ready: boolean): void {
    this.feedstockStatus = ready;
    this.state.gorevaultFeedstockReady = ready;
  }

  public pause(): void {
    this.state.paused = true;
  }

  public resume(): void {
    this.state.paused = false;
    this.state.running = true;
  }

  public restart(): void {
    this.state.progress = 0;
    this.state.scarLevel = 0;
    this.state.ringCompletion = 0;
    this.state.phase = 'before';
    this.state.running = true;
    this.state.paused = false;
    this.applyProgressVisuals();
  }

  public resetEnvironment(): void {
    this.state.running = false;
    this.state.paused = false;
    this.state.progress = 0;
    this.state.scarLevel = 0;
    this.state.ringCompletion = 0;
    this.state.phase = 'before';
    this.applyProgressVisuals();
  }

  public scrub(progress01: number): void {
    this.state.progress = Math.max(0, Math.min(1, progress01));
    this.updatePhaseFromProgress();
    this.applyProgressVisuals();
  }

  public setEnvScale(scale: number): void {
    this.state.envScale = Math.max(0.1, Math.min(20, scale));
    this.group.scale.setScalar(this.state.envScale);
  }

  private contactPoint: THREE.Vector3 | null = null;

  /** Scars form where the creature actually touches the environment (contact socket). */
  public setContactPoint(p: THREE.Vector3 | null): void {
    if (!p) {
      this.contactPoint = null;
      return;
    }
    // Lock the point once the interaction is under way so the scar stays put afterwards.
    if (this.contactPoint && this.state.scarLevel > 0.05) return;
    this.contactPoint = p.clone();
  }

  public update(dt: number, entry?: DraxisModelEntry): void {
    if (this.contactPoint) {
      const c = this.aftermathGroup.worldToLocal(this.contactPoint.clone());
      if (this.scarMesh) this.scarMesh.position.set(c.x, this.scarMesh.position.y, c.z);
      if (this.stormRing) this.stormRing.position.set(c.x, this.stormRing.position.y, c.z);
    }
    if (!this.state.running || this.state.paused) return;

    this.state.progress = Math.min(1, this.state.progress + dt * 0.08 * this.state.intensity);
    this.updatePhaseFromProgress();

    // Enforce Gorevault -> Ringthroat dependency in Blood Ring Orbit
    if (this.state.envId === 'blood_ring_orbit' && entry?.code === '029') {
      if (this.feedstockStatus || this.state.gorevaultFeedstockReady) {
        this.state.ringCompletion = Math.min(1, Math.max(this.state.ringCompletion, (this.state.progress - 0.25) / 0.65));
      } else {
        // Without Gorevault prepared feedstock, Ringthroat cannot close the Blood Ring
        this.state.ringCompletion = Math.min(0.12, this.state.ringCompletion);
      }
    }

    this.applyProgressVisuals();

    if (this.stormRing && this.state.scarLevel > 0.05) {
      this.stormRing.rotation.z += dt * 0.45 * this.state.intensity;
    }
  }

  private updatePhaseFromProgress(): void {
    const p = this.state.progress;
    if (p <= 0.02) this.state.phase = 'before';
    else if (p < 0.25) this.state.phase = 'approaching';
    else if (p < 0.75) this.state.phase = 'active';
    else if (p < 0.95) this.state.phase = 'aftermath';
    else this.state.phase = 'disengaged';

    // Persistent scar accumulates and never resets on camera/model swap
    this.state.scarLevel = Math.max(this.state.scarLevel, Math.min(1, Math.max(0, (p - 0.2) / 0.6)));
  }

  private applyProgressVisuals(): void {
    if (this.scarMesh) {
      (this.scarMesh.material as THREE.MeshBasicMaterial).opacity = this.state.scarLevel * 0.68;
      this.scarMesh.scale.setScalar(0.5 + this.state.scarLevel * 0.9);
    }
    if (this.stormRing) {
      (this.stormRing.material as THREE.MeshBasicMaterial).opacity = this.state.scarLevel * 0.42;
    }
    if (this.bloodRingArc) {
      this.bloodRingArc.visible = this.state.ringCompletion > 0.01;
      this.bloodRingArc.scale.setScalar(0.85 + this.state.ringCompletion * 0.22);
    }
  }

  private clearMeshes(): void {
    for (const grp of [this.envMeshGroup, this.aftermathGroup]) {
      while (grp.children.length > 0) {
        const child = grp.children[0] as THREE.Mesh;
        grp.remove(child);
        child.geometry?.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => m?.dispose());
      }
    }
    this.primaryMat = null;
    this.scarMesh = null;
    this.stormRing = null;
    this.bloodRingArc = null;
  }

  public dispose(): void {
    this.clearMeshes();
  }
}
