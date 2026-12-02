import * as THREE from 'three';
import { hash01 } from '../visual/fx';

/**
 * Drakken landing (visual layer only; the deterministic sim is untouched).
 *
 * The sim describes surface-working strains as points skimming around a body's equator. Visually,
 * a working Drakken should be ON the world it is changing: it settles onto a surface site, rides
 * the body's rotation while it works, and every so often lifts off and hops to a new site.
 * Orbital strains (relays, harmonics) and roaming titans keep their sim paths.
 */

export interface LandingBody {
  /** World-space centre of the body. */
  center: THREE.Vector3;
  /** Visual radius of the body right now (gas giants shrink as they are stripped). */
  radius: number;
  /** Current spin angle of the body's mesh about +Y (radians). */
  spin: number;
  /** Gas giants: the creature wades into the cloud deck instead of standing on it. */
  gaseous: boolean;
}

export interface LandingPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** Uniform scale of the creature (1 in flight, LANDED_SCALE on the ground). */
  scale: number;
}

/**
 * Landed Drakken are drawn smaller than in flight: at flight scale (5-6 units) a creature on
 * Prime (radius 10) reads as a moon sitting on it rather than something working its surface.
 */
export const LANDED_SCALE = 0.4;

/**
 * Landed size by role (scene units), so the difference in size between strains stays readable:
 * drones and hounds are small, terraformers large, the Gorevault crucible a titan on the ground.
 */
const LANDED_ROLE_SIZE: Record<string, number> = {
  '007_quarrymind': 1.5,
  '005_tremorhound': 2.0,
  '010_atmantid': 2.1,
  '012_vortenbray': 2.4,
  '024_currenthalo': 2.4,
  '001_magma_pleuron': 3.0,
  '003_fault_tongue': 3.0,
  '009_cloudmaw': 3.1,
  '043_harborhex': 3.3,
  '008_aerokarst': 3.6,
  '044_gorevault': 4.2,
};

/** Scale applied to a strain once it has landed (flight scale = 1). */
export function landedScaleFor(strainId: string, flightSize: number): number {
  const role = LANDED_ROLE_SIZE[strainId];
  if (!role || flightSize <= 0) return LANDED_SCALE;
  return Math.min(0.85, Math.max(0.25, role / flightSize));
}

/** Where and how firmly a landed creature meets the ground (for shadows, dust and marks). */
export interface LandingContact {
  /** 0 = airborne, 1 = standing on the surface (falls during hops). */
  weight: number;
  ground: THREE.Vector3;
  normal: THREE.Vector3;
  /** Creature size on the ground (scene units). */
  size: number;
  site: number;
}

export interface LandingEvent {
  kind: 'touchdown' | 'liftoff';
  strainId: string;
  ground: THREE.Vector3;
  normal: THREE.Vector3;
  size: number;
  site: number;
  time: number;
}

/** Strains that never land (orbital titan, ring anchor). */
const NEVER_LAND = new Set(['031_nullthorn', '029_ringthroat']);
/** Strains whose sim position already co-rotates with Prime (base sites): land in place, no hops. */
const ANCHORED = new Set(['043_harborhex', '044_gorevault']);

const HOP_DURATION = 3.4;
const LAND_RATE = 0.45; // landing blend per sim second (~2.2 s settle)
const MAX_LAT = 0.95; // radians (~54°): keep work sites out of the polar caps

function strainSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic work site k of a strain, as a unit direction in the body's local frame. */
export function landingSiteDirection(strainId: string, siteIndex: number, out = new THREE.Vector3()): THREE.Vector3 {
  const s = strainSeed(strainId);
  const lat = (hash01(s + siteIndex * 7919) * 2 - 1) * MAX_LAT;
  const lon = hash01(s ^ (siteIndex * 104729 + 17)) * Math.PI * 2;
  return out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
}

/** Work-site schedule: how long a strain stays at a site before hopping, and its phase. */
export function hopSchedule(strainId: string): { period: number; offset: number } {
  const s = strainSeed(strainId);
  const period = 24 + hash01(s + 3) * 16;
  return { period, offset: hash01(s + 11) * period };
}

/**
 * Body-local surface direction and hop altitude at sim time t.
 * Between hops the creature sits at site k; during the first HOP_DURATION seconds of a period it
 * arcs from site k-1 to site k.
 */
export function surfaceTrack(
  strainId: string,
  t: number,
  outDir: THREE.Vector3,
  outTangent: THREE.Vector3,
): { hop: number; site: number } {
  const { period, offset } = hopSchedule(strainId);
  const u = (t + offset) / period;
  const k = Math.floor(u);
  const local = (u - k) * period;
  const to = landingSiteDirection(strainId, k, new THREE.Vector3());
  const from = landingSiteDirection(strainId, k - 1, new THREE.Vector3());
  const h = Math.min(1, Math.max(0, local / HOP_DURATION));
  const e = h * h * (3 - 2 * h);
  slerpUnit(from, to, e, outDir);
  // Facing: along the great circle from the previous site toward this one.
  outTangent.copy(to).sub(from).addScaledVector(outDir, -to.clone().sub(from).dot(outDir));
  if (outTangent.lengthSq() < 1e-8) outTangent.set(0, 0, 1).addScaledVector(outDir, -outDir.z);
  if (outTangent.lengthSq() < 1e-8) outTangent.set(1, 0, 0);
  outTangent.normalize();
  return { hop: h < 1 ? Math.sin(Math.PI * h) : 0, site: k };
}

function slerpUnit(a: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const d = Math.min(1, Math.max(-1, a.dot(b)));
  const ang = Math.acos(d);
  if (ang < 1e-4) return out.copy(a).lerp(b, t).normalize();
  const sa = Math.sin(ang);
  const wa = Math.sin((1 - t) * ang) / sa;
  const wb = Math.sin(t * ang) / sa;
  return out.set(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb).normalize();
}

/** Whether a unit in this sim state is working on (and therefore standing on) its target body. */
export function shouldLand(
  strainId: string,
  activityState: string,
  simPos: THREE.Vector3,
  bodyCenter: THREE.Vector3,
  bodyRadius: number,
): boolean {
  if (NEVER_LAND.has(strainId)) return false;
  if (activityState !== 'active' && activityState !== 'transferring') return false;
  // Orbital roles (e.g. Lyriboris, Helionth at 2.3-2.7 radii) keep their orbits.
  return simPos.distanceTo(bodyCenter) < bodyRadius * 1.4;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Per-unit landing state machine with smooth touchdown and lift-off. */
export class DrakkenLanding {
  private readonly alpha = new Map<string, number>();
  private readonly smoothQ = new Map<string, THREE.Quaternion>();
  private readonly dir = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly landedQ = new THREE.Quaternion();
  private readonly landedP = new THREE.Vector3();
  private readonly contacts = new Map<string, LandingContact>();
  private readonly events: LandingEvent[] = [];

  public reset(): void {
    this.alpha.clear();
    this.smoothQ.clear();
    this.contacts.clear();
    this.events.length = 0;
  }

  public getContact(id: string): LandingContact | null {
    return this.contacts.get(id) ?? null;
  }

  /** Touchdowns and lift-offs since the last call. */
  public consumeEvents(): LandingEvent[] {
    return this.events.splice(0, this.events.length);
  }

  private setContact(id: string, weight: number, ground: THREE.Vector3, normal: THREE.Vector3, size: number, site: number, time: number, live: boolean): void {
    let c = this.contacts.get(id);
    if (!c) {
      c = { weight: 0, ground: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), size, site };
      this.contacts.set(id, c);
    }
    const was = c.weight;
    c.weight = weight;
    c.ground.copy(ground);
    c.normal.copy(normal);
    c.size = size;
    c.site = site;
    if (!live) return;
    if (was < 0.5 && weight >= 0.5) this.events.push({ kind: 'touchdown', strainId: id, ground: ground.clone(), normal: normal.clone(), size, site, time });
    else if (was >= 0.5 && weight < 0.5) this.events.push({ kind: 'liftoff', strainId: id, ground: ground.clone(), normal: normal.clone(), size, site, time });
    if (this.events.length > 64) this.events.shift();
  }

  /** Landing blend for a unit (0 = on its sim path, 1 = standing on the surface). */
  public landedAmount(id: string): number {
    return this.alpha.get(id) ?? 0;
  }

  /**
   * Blend a unit's sim pose toward its landed pose.
   * `pose` holds the sim pose on entry and the displayed pose on exit.
   */
  public apply(
    strainId: string,
    activityState: string,
    body: LandingBody | null,
    creatureSize: number,
    simTime: number,
    simDt: number,
    pose: LandingPose,
  ): void {
    const land = !!body && shouldLand(strainId, activityState, pose.position, body.center, body.radius);
    let a = this.alpha.get(strainId) ?? 0;
    if (simDt < 0 || simDt > 2) a = land ? 1 : 0; // seek / restart: snap
    else a = land ? Math.min(1, a + simDt * LAND_RATE) : Math.max(0, a - simDt * LAND_RATE);
    this.alpha.set(strainId, a);
    pose.scale = 1;
    const live = simDt >= 0 && simDt <= 2;
    if (a <= 0 || !body) {
      this.smoothQ.delete(strainId);
      const c = this.contacts.get(strainId);
      if (c) this.setContact(strainId, 0, c.ground, c.normal, c.size, c.site, simTime, live);
      return;
    }

    let hop = 0;
    let site = 0;
    if (ANCHORED.has(strainId)) {
      this.dir.copy(pose.position).sub(body.center);
      if (this.dir.lengthSq() < 1e-8) this.dir.set(1, 0, 0);
      this.dir.normalize();
      this.tangent.crossVectors(Y_AXIS, this.dir);
      if (this.tangent.lengthSq() < 1e-8) this.tangent.set(1, 0, 0);
      this.tangent.normalize();
    } else {
      const tr = surfaceTrack(strainId, simTime, this.dir, this.tangent);
      hop = tr.hop;
      site = tr.site;
      // Ride the body's rotation.
      this.dir.applyAxisAngle(Y_AXIS, body.spin);
      this.tangent.applyAxisAngle(Y_AXIS, body.spin);
    }

    const e = a * a * (3 - 2 * a);
    const scale = 1 + (landedScaleFor(strainId, creatureSize) - 1) * e;
    const size = creatureSize * scale;
    // Stand on rock with the belly just above the surface; wade into gas giant cloud decks.
    const clearance = body.gaseous ? -size * 0.12 : size * 0.28;
    const altitude = body.radius + clearance + hop * (body.radius * 0.22 + size * 0.6);
    this.landedP.copy(body.center).addScaledVector(this.dir, altitude);

    this.right.crossVectors(this.dir, this.tangent).normalize();
    this.basis.makeBasis(this.right, this.dir, this.tangent);
    this.landedQ.setFromRotationMatrix(this.basis);

    // Smooth the landed facing so a new hop turns the creature instead of snapping it.
    let q = this.smoothQ.get(strainId);
    if (!q) {
      q = this.landedQ.clone();
      this.smoothQ.set(strainId, q);
    } else if (simDt > 0) {
      q.slerp(this.landedQ, 1 - Math.exp(-simDt * 2.5));
    }

    // Touchdown arcs in from above rather than cutting through the crust.
    const approachLift = Math.sin(Math.PI * e) * creatureSize * 0.8;
    pose.position.lerp(this.landedP, e).addScaledVector(this.dir, approachLift * (1 - e));
    pose.quaternion.slerp(q, e);
    pose.scale = scale;

    // Ground contact: the surface point under the creature, weighted by how firmly it stands.
    this.right.copy(body.center).addScaledVector(this.dir, body.radius);
    this.setContact(strainId, e * (1 - Math.min(1, hop * 2.5)), this.right, this.dir, size, site, simTime, live);
  }
}
