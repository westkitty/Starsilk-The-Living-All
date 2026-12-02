import * as THREE from 'three';
import type { StellarLightRig } from '../visual/lightRig';
import { createWorldSurfaceMaterial } from '../visual/worldSurface';
import { getSoftGlowTexture } from '../visual/renderBudget';
import { OrbitalTraffic, createLinerGeometry, lanesForBody } from '../visual/scaleAndDepth';
import { hash01 } from '../visual/fx';
import type { DeathSource, StarsilkFlow } from '../livingAll/starsilkRibbon';

/**
 * Smaller civilisations of the Fallenstar system that are not harvested but taken out.
 *
 *  - Kessaly Reach: a colony moon of the outer cryo world (city lights, orbital traffic).
 *  - The Thessar outposts on the inner rocky world.
 *
 * Nullthorn, the roaming titan, strikes each as its patrol reaches them: a lance, a flash, a
 * firestorm that sweeps the settlements, debris, and then darkness. Because something died, the
 * dead leave as a burst of Starsilk that drifts into The Unfallen Star.
 * Everything is a pure function of sim time, so scrubbing and restarting replay it exactly.
 */

/** Sim times (s) of the two strikes, aligned with Nullthorn's patrol arrivals. */
export const ROCKY_STRIKE_T = 103.5;
export const COLONY_STRIKE_T = 117.5;
/** Starsilk strands released by each mass death. */
export const COLONY_STARSILK = 10;
export const ROCKY_STARSILK = 8;

export interface StrikeState {
  /** Settlement lights still alive (0..1). */
  city: number;
  /** Firestorm front progress across the world (0..1). */
  burn: number;
  /** Ember glow left in the ruins (0..1). */
  ember: number;
  /** Lance opacity (0..1). */
  lance: number;
  /** Impact flash (0..1). */
  flash: number;
}

/** Strike envelope at `phase` seconds after the impact (negative = before). */
export function strikeEnvelope(phase: number): StrikeState {
  const sm = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  if (phase < -1.4) return { city: 1, burn: 0, ember: 0, lance: 0, flash: 0 };
  const lance = phase < 0 ? sm(-1.4, -0.2, phase) : 1 - sm(0.4, 2.2, phase);
  if (phase < 0) return { city: 1, burn: 0, ember: 0, lance, flash: 0 };
  return {
    city: 1 - sm(0.2, 5.5, phase),
    burn: sm(0, 7, phase),
    ember: phase < 7 ? sm(0, 3, phase) : Math.exp(-(phase - 7) / 45),
    lance,
    flash: Math.exp(-phase * 1.3),
  };
}

const DEBRIS = 140;

/** Lance + flash + debris for one strike. */
class StrikeFx {
  public readonly group = new THREE.Group();
  private readonly lance: THREE.Mesh;
  private readonly flash: THREE.Sprite;
  private readonly debris: THREE.Points;
  private readonly debrisPos = new Float32Array(DEBRIS * 3);
  private readonly dirs: THREE.Vector3[] = [];
  private readonly speeds: number[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(seed: number, color: THREE.ColorRepresentation) {
    this.lance = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff0d8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.lance.frustumCulled = false;
    this.flash = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getSoftGlowTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    for (let i = 0; i < DEBRIS; i++) {
      const u = hash01(seed + i * 3) * 2 - 1;
      const a = hash01(seed + i * 7 + 1) * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      this.dirs.push(new THREE.Vector3(s * Math.cos(a), u, s * Math.sin(a)));
      this.speeds.push(1.2 + hash01(seed + i * 11 + 2) * 4.5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.debrisPos, 3));
    this.debris = new THREE.Points(
      g,
      new THREE.PointsMaterial({ map: getSoftGlowTexture(), color: 0xffa060, size: 0.55, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.debris.frustumCulled = false;
    this.group.add(this.lance, this.flash, this.debris);
    this.group.visible = false;
  }

  public update(phase: number, env: StrikeState, from: THREE.Vector3 | null, center: THREE.Vector3, radius: number): void {
    const active = phase > -1.5 && phase < 40;
    this.group.visible = active;
    if (!active) return;
    // Lance from the titan to the world.
    const lm = this.lance.material as THREE.MeshBasicMaterial;
    if (from && env.lance > 0.01) {
      this.tmp.copy(center).sub(from);
      const len = this.tmp.length();
      this.lance.visible = true;
      this.lance.position.copy(from).addScaledVector(this.tmp, 0.5);
      this.lance.quaternion.setFromUnitVectors(this.up, this.tmp.normalize());
      const w = 0.05 + env.lance * 0.11;
      this.lance.scale.set(w, len, w);
      lm.opacity = env.lance * 0.85;
    } else {
      this.lance.visible = false;
    }
    // Flash.
    const fm = this.flash.material as THREE.SpriteMaterial;
    this.flash.position.copy(center);
    const fs = radius * (2.5 + Math.max(0, phase) * 3.5);
    this.flash.scale.set(fs, fs, 1);
    fm.opacity = env.flash * 0.95;
    // Debris shell expanding with drag.
    const dm = this.debris.material as THREE.PointsMaterial;
    if (phase > 0) {
      const travel = (1 - Math.exp(-phase * 0.35)) / 0.35;
      for (let i = 0; i < DEBRIS; i++) {
        const d = this.dirs[i];
        const r = radius * 1.05 + this.speeds[i] * travel;
        this.debrisPos[i * 3] = center.x + d.x * r;
        this.debrisPos[i * 3 + 1] = center.y + d.y * r;
        this.debrisPos[i * 3 + 2] = center.z + d.z * r;
      }
      this.debris.geometry.getAttribute('position').needsUpdate = true;
      dm.opacity = Math.min(1, phase * 2) * Math.exp(-phase / 14) * 0.9;
      dm.color.setRGB(1, 0.45 + 0.4 * Math.exp(-phase / 3), 0.25 + 0.4 * Math.exp(-phase / 3));
    } else {
      dm.opacity = 0;
    }
  }

  public dispose(): void {
    this.lance.geometry.dispose();
    (this.lance.material as THREE.Material).dispose();
    (this.flash.material as THREE.Material).dispose();
    this.debris.geometry.dispose();
    (this.debris.material as THREE.Material).dispose();
  }
}

/** The colony sees Nullthorn coming: evacuation begins this long before the strike. */
export const EVAC_LEAD = 16;
export const EVAC_SHIPS = 7;
/** The first ships out escape; the later ones are caught in the strike. */
export const EVAC_ESCAPE = 3;

export interface EvacShip {
  launch: number; // phase (s relative to the strike)
  escapes: boolean;
  /** Phase at which a caught ship is destroyed. */
  caught: number;
}

/** Deterministic evacuation schedule. */
export function evacuationPlan(): EvacShip[] {
  return Array.from({ length: EVAC_SHIPS }, (_, i) => ({
    launch: -EVAC_LEAD + 1 + i * 1.9 + hash01(i * 17 + 3) * 0.8,
    escapes: i < EVAC_ESCAPE,
    caught: 0.35 + hash01(i * 29 + 1) * 1.4,
  }));
}

/** Evacuation light pattern strength on the colony (0 = normal, 1 = full alarm). */
export function evacAlarm(phase: number): number {
  if (phase < -EVAC_LEAD || phase >= 0) return 0;
  return Math.min(1, (phase + EVAC_LEAD) / 2);
}

/** Ships fleeing Kessaly Reach as Nullthorn closes in. */
class Evacuation {
  public readonly group = new THREE.Group();
  private readonly hulls: THREE.InstancedMesh;
  private readonly plumes: THREE.Points;
  private readonly plumePos = new Float32Array(EVAC_SHIPS * 3);
  private readonly blasts: THREE.Points;
  private readonly blastPos = new Float32Array(EVAC_SHIPS * 3);
  private readonly blastAlpha = new Float32Array(EVAC_SHIPS);
  private readonly plan = evacuationPlan();
  private readonly dirs: THREE.Vector3[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly p = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor() {
    this.group.name = 'KESSALY_EVACUATION';
    this.hulls = new THREE.InstancedMesh(
      createLinerGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xd6dde8, roughness: 0.4, metalness: 0.6, emissive: 0x1a2a40, emissiveIntensity: 0.5 }),
      EVAC_SHIPS,
    );
    this.hulls.frustumCulled = false;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.plumePos, 3));
    this.plumes = new THREE.Points(
      pg,
      new THREE.PointsMaterial({ map: getSoftGlowTexture(), color: 0x7fd8ff, size: 0.9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.plumes.frustumCulled = false;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(this.blastPos, 3));
    this.blasts = new THREE.Points(
      bg,
      new THREE.PointsMaterial({ map: getSoftGlowTexture(), color: 0xffb070, size: 2.4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.blasts.frustumCulled = false;
    for (let i = 0; i < EVAC_SHIPS; i++) {
      const a = hash01(i * 41 + 9) * Math.PI * 2;
      const y = (hash01(i * 53 + 2) - 0.5) * 0.9;
      this.dirs.push(new THREE.Vector3(Math.cos(a), y, Math.sin(a)).normalize());
    }
    this.group.add(this.hulls, this.plumes, this.blasts);
    this.group.visible = false;
  }

  /** Ship position `tau` seconds after launch from `origin` along heading `dir`. */
  private at(origin: THREE.Vector3, dir: THREE.Vector3, tau: number, radius: number, out: THREE.Vector3): THREE.Vector3 {
    const d = radius * 1.1 + 0.5 * tau + 0.45 * tau * tau;
    return out.copy(origin).addScaledVector(dir, d).addScaledVector(dir.clone().cross(new THREE.Vector3(0, 1, 0)), Math.sin(tau * 0.4) * 0.6);
  }

  public update(phase: number, moonAt: (phase: number, out: THREE.Vector3) => THREE.Vector3, radius: number): void {
    let any = false;
    let blastMax = 0;
    const origin = new THREE.Vector3();
    this.plan.forEach((ship, i) => {
      const tau = phase - ship.launch;
      const destroyed = !ship.escapes && phase >= ship.caught;
      const gone = tau < 0 || tau > 40 || destroyed;
      moonAt(ship.launch, origin);
      if (!gone) {
        any = true;
        this.at(origin, this.dirs[i], tau, radius, this.p);
        this.at(origin, this.dirs[i], tau + 0.05, radius, this.ahead);
        this.dummy.position.copy(this.p);
        this.dummy.lookAt(this.ahead);
        this.dummy.scale.setScalar(tau < 1 ? 0.45 * tau : 0.45);
        this.dummy.updateMatrix();
        this.hulls.setMatrixAt(i, this.dummy.matrix);
        this.ahead.sub(this.p).normalize();
        this.plumePos[i * 3] = this.p.x - this.ahead.x * 0.3;
        this.plumePos[i * 3 + 1] = this.p.y - this.ahead.y * 0.3;
        this.plumePos[i * 3 + 2] = this.p.z - this.ahead.z * 0.3;
      } else {
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.hulls.setMatrixAt(i, this.dummy.matrix);
        this.plumePos[i * 3] = 1e9;
      }
      // A caught ship dies in a small flash where it was.
      const since = phase - ship.caught;
      if (!ship.escapes && since >= 0 && since < 3 && ship.caught > ship.launch) {
        this.at(origin, this.dirs[i], ship.caught - ship.launch, radius, this.p);
        this.blastPos.set([this.p.x, this.p.y, this.p.z], i * 3);
        this.blastAlpha[i] = Math.exp(-since * 1.6);
        blastMax = Math.max(blastMax, this.blastAlpha[i]);
        any = true;
      } else {
        this.blastPos.set([1e9, 0, 0], i * 3);
      }
    });
    this.group.visible = any;
    this.hulls.instanceMatrix.needsUpdate = true;
    this.plumes.geometry.getAttribute('position').needsUpdate = true;
    this.blasts.geometry.getAttribute('position').needsUpdate = true;
    (this.blasts.material as THREE.PointsMaterial).opacity = blastMax;
  }

  public dispose(): void {
    this.hulls.geometry.dispose();
    (this.hulls.material as THREE.Material).dispose();
    this.plumes.geometry.dispose();
    (this.plumes.material as THREE.Material).dispose();
    this.blasts.geometry.dispose();
    (this.blasts.material as THREE.Material).dispose();
  }
}

export interface SettlementInputs {
  simTime: number;
  cryoCenter: THREE.Vector3;
  rockyCenter: THREE.Vector3;
  rockyRadius: number;
  /** World position of Nullthorn's visual (null while it is not in the system). */
  nullthorn: THREE.Vector3 | null;
  starsilk: StarsilkFlow;
  starCenter: THREE.Vector3;
}

export class Settlements {
  public readonly group = new THREE.Group();
  public readonly colonyMesh: THREE.Mesh;
  public readonly colonyRadius = 2.4;
  private readonly colonyMat: THREE.ShaderMaterial;
  private rockyMat: THREE.ShaderMaterial | null = null;
  private readonly traffic = new OrbitalTraffic(6, 0.32);
  private readonly evacuation = new Evacuation();
  private cryoRef = new THREE.Vector3();
  private readonly colonyFx = new StrikeFx(9001, 0xffe2b0);
  private readonly rockyFx = new StrikeFx(7001, 0xffc890);
  private readonly colonySource: DeathSource = { id: 'kessaly_reach', position: new THREE.Vector3(), radius: 2.4 };
  private readonly rockySource: DeathSource = { id: 'thessar_outposts', position: new THREE.Vector3(), radius: 6.2 };
  private colonyBurst = false;
  private rockyBurst = false;
  private readonly strikes: THREE.Vector3[] = [];
  private lastTime = -1;

  constructor(rig: StellarLightRig) {
    this.group.name = 'SETTLEMENTS';
    this.colonyMat = createWorldSurfaceMaterial({
      kind: 'colony',
      seed: 417,
      palette: ['#3a3d44', '#7c7f86', '#b9bcc2', '#ff7a2a'],
      rig,
      city: 1,
    });
    this.colonyMat.uniforms.uBurnDir.value.set(0.55, 0.3, 0.78).normalize();
    this.colonyMesh = new THREE.Mesh(new THREE.SphereGeometry(this.colonyRadius, 48, 32), this.colonyMat);
    this.colonyMesh.name = 'KESSALY_REACH_COLONY_MOON';
    this.colonyMesh.userData = { kind: 'body', bodyId: 'outer_cryo_world' };
    this.group.add(this.colonyMesh, this.traffic.group, this.evacuation.group, this.colonyFx.group, this.rockyFx.group);
  }

  /** The inner rocky world's surface material carries the Thessar outposts. */
  public attachRocky(mat: THREE.ShaderMaterial): void {
    this.rockyMat = mat;
    mat.uniforms.uCity.value = 1;
    mat.uniforms.uBurnDir.value.set(-0.4, 0.25, 0.88).normalize();
  }

  /** Strike origins that began since the last call (for the shared event bus). */
  public consumeStrikes(): THREE.Vector3[] {
    return this.strikes.splice(0, this.strikes.length);
  }

  public reset(): void {
    this.colonyBurst = false;
    this.rockyBurst = false;
    this.strikes.length = 0;
    this.lastTime = -1;
  }

  public colonyPosition(t: number, cryoCenter: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const a = t * 0.09 + 1.2;
    return out.set(cryoCenter.x + Math.cos(a) * 22, cryoCenter.y + 3.2, cryoCenter.z + Math.sin(a) * 22);
  }

  public update(i: SettlementInputs): void {
    const t = i.simTime;
    if (t < this.lastTime - 0.5) this.reset(); // restarted / scrubbed back
    const prev = this.lastTime;
    this.lastTime = t;

    // Kessaly Reach colony moon.
    const moonPos = this.colonyPosition(t, i.cryoCenter, this.colonyMesh.position);
    this.colonyMesh.rotation.y = t * 0.05;
    const cPhase = t - COLONY_STRIKE_T;
    const c = strikeEnvelope(cPhase);
    const cu = this.colonyMat.uniforms;
    cu.uTime.value = t;
    cu.uCity.value = c.city;
    cu.uBurn.value = c.burn;
    cu.uEmber.value = c.ember;
    cu.uScar.value = c.burn * 0.8;
    cu.uEvac.value = evacAlarm(cPhase);
    // Routine traffic until the alarm; then the ships run.
    this.traffic.group.visible = cPhase < -EVAC_LEAD;
    if (this.traffic.group.visible) {
      this.traffic.setLanes(lanesForBody(moonPos, this.colonyRadius, 417, 4));
      this.traffic.update(t);
    }
    this.cryoRef.copy(i.cryoCenter);
    this.evacuation.update(
      cPhase,
      (ph, out) => this.colonyPosition(COLONY_STRIKE_T + ph, this.cryoRef, out),
      this.colonyRadius,
    );
    this.colonyFx.update(cPhase, c, i.nullthorn, moonPos, this.colonyRadius);
    if (prev < COLONY_STRIKE_T && t >= COLONY_STRIKE_T && t - prev < 2) this.strikes.push(moonPos.clone());
    if (!this.colonyBurst && cPhase >= 0.8) {
      this.colonyBurst = true;
      this.colonySource.position.copy(moonPos);
      if (cPhase < 30) i.starsilk.burst(this.colonySource, COLONY_STARSILK, t, i.starCenter);
    }

    // Thessar outposts on the inner rocky world.
    const rPhase = t - ROCKY_STRIKE_T;
    const r = strikeEnvelope(rPhase);
    if (this.rockyMat) {
      const ru = this.rockyMat.uniforms;
      ru.uTime.value = t;
      ru.uCity.value = r.city;
      ru.uBurn.value = r.burn;
      ru.uEmber.value = r.ember;
    }
    this.rockyFx.update(rPhase, r, i.nullthorn, i.rockyCenter, i.rockyRadius);
    if (prev < ROCKY_STRIKE_T && t >= ROCKY_STRIKE_T && t - prev < 2) this.strikes.push(i.rockyCenter.clone());
    if (!this.rockyBurst && rPhase >= 0.8) {
      this.rockyBurst = true;
      this.rockySource.position.copy(i.rockyCenter);
      this.rockySource.radius = i.rockyRadius;
      if (rPhase < 30) i.starsilk.burst(this.rockySource, ROCKY_STARSILK, t, i.starCenter);
    }
  }

  public dispose(): void {
    this.colonyMesh.geometry.dispose();
    this.colonyMat.dispose();
    this.traffic.dispose();
    this.evacuation.dispose();
    this.colonyFx.dispose();
    this.rockyFx.dispose();
  }
}
