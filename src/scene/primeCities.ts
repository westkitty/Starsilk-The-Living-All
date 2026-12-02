import * as THREE from 'three';
import { hash01 } from '../visual/fx';
import type { CitySite } from './textures';

/**
 * Fallenstar Prime's cities, one by one.
 *
 * Each city is a real place on Prime's land (taken from the planet's own city-density field) and
 * is drawn as a procedural night-side sprawl decal: a bright core, arterial roads, a ring road and
 * districts of lights that stay smooth at any zoom. As the harvest spreads outward from the
 * Gorevault caldera, cities go dark in order (nearest first). Each death flares once, and its
 * Starsilk rises from that exact city. A few shelters far from the caldera never go dark: the
 * ~0.5% of Prime that survives.
 */

export interface PrimeCity {
  /** Unit direction in Prime's local (rotating) frame. */
  dir: THREE.Vector3;
  /** Sprawl radius (scene units; Prime's radius is 10). */
  size: number;
  /** The city goes dark once the surviving fraction falls below this (< 0 for shelters). */
  threshold: number;
  shelter: boolean;
  /** Share of Prime's population (sums to 1 over all cities). */
  weight: number;
  seed: number;
}

export const MAX_CITIES = 180;
export const SHELTER_COUNT = 5;
/** Starsilk strands released over the whole harvest (spread across cities by population). */
export const PRIME_STRANDS_TOTAL = 40;

/** Canvas pixel → unit direction, matching THREE.SphereGeometry's UV convention exactly. */
export function siteDirection(x: number, y: number, w: number, h: number, out = new THREE.Vector3()): THREE.Vector3 {
  const phi = (x / w) * Math.PI * 2;
  const theta = (y / h) * Math.PI;
  return out.set(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
}

/**
 * Build the city list. `baseDir` is the Gorevault caldera (local frame): the harvest spreads from
 * it, so distance from it orders the deaths, and the shelters are the cities farthest from it.
 */
export function buildPrimeCities(sites: CitySite[], w: number, h: number, baseDir: THREE.Vector3): PrimeCity[] {
  const base = baseDir.clone().normalize();
  const chosen = [...sites].sort((a, b) => b.density - a.density).slice(0, MAX_CITIES);
  const cities: PrimeCity[] = chosen.map((s, i) => ({
    dir: siteDirection(s.x, s.y, w, h),
    size: Math.min(0.62, Math.max(0.2, 0.2 + (s.density - 0.62) * 2.2 + (s.coastal ? 0.05 : 0))),
    threshold: 0,
    shelter: false,
    weight: 0,
    seed: hash01(s.x * 7919 + s.y * 104729 + i),
  }));
  if (cities.length === 0) return cities;
  // Shelters: greedy farthest-from-caldera, spread apart from each other.
  const angTo = (a: THREE.Vector3, b: THREE.Vector3) => Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
  const shelters: PrimeCity[] = [];
  for (let k = 0; k < Math.min(SHELTER_COUNT, cities.length); k++) {
    let best: PrimeCity | null = null;
    let bestScore = -Infinity;
    for (const c of cities) {
      if (c.shelter) continue;
      const fromBase = angTo(c.dir, base);
      const fromOthers = shelters.length ? Math.min(...shelters.map((o) => angTo(c.dir, o.dir))) : Math.PI;
      const score = fromBase + Math.min(fromOthers, 0.9) * 1.5;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best) {
      best.shelter = true;
      best.size = Math.min(best.size, 0.28);
      shelters.push(best);
    }
  }
  // Death order: nearest to the caldera first, with regional noise.
  const mortal = cities.filter((c) => !c.shelter);
  const order = mortal
    .map((c) => ({ c, key: angTo(c.dir, base) / Math.PI * 0.75 + c.seed * 0.25 }))
    .sort((a, b) => a.key - b.key);
  order.forEach(({ c }, rank) => {
    c.threshold = 0.015 + 0.965 * (1 - rank / Math.max(1, order.length - 1));
  });
  shelters.forEach((c) => {
    c.threshold = -1;
  });
  // Population share ~ sprawl area; shelters hold the survivors.
  const total = mortal.reduce((s, c) => s + c.size * c.size, 0) || 1;
  mortal.forEach((c) => {
    c.weight = (c.size * c.size) / total;
  });
  return cities;
}

/** 1 = lit, 0 = dark; a short band where the lights fail. */
export function cityLife(threshold: number, survival: number): number {
  if (threshold < 0) return 1;
  const band = 0.012;
  return Math.min(1, Math.max(0, (survival - threshold) / band + 0.5));
}

const VERT = /* glsl */ `
  attribute vec4 aState; // x alive, y death flare, z shelter, w seed
  varying vec2 vP;
  varying vec3 vN;
  varying vec4 vState;
  void main() {
    vP = (uv - 0.5) * 2.0;
    vState = aState;
    mat4 m = modelMatrix * instanceMatrix;
    vN = normalize(mat3(m) * vec3(0.0, 0.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec2 vP;
  varying vec3 vN;
  varying vec4 vState;
  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  void main() {
    float r = length(vP);
    if (r > 1.0) discard;
    float seed = vState.w;
    float a = atan(vP.y, vP.x);
    // Irregular outline: sprawl follows terrain, never a disc.
    float edge = 0.72 + 0.16 * sin(a * 3.0 + seed * 9.0) + 0.1 * sin(a * 5.0 + seed * 23.0) + 0.06 * sin(a * 9.0 + seed * 4.0);
    float rr = r / edge;
    float fall = 1.0 - smoothstep(0.2, 1.0, rr);
    if (fall <= 0.0) discard;
    float core = exp(-rr * rr * 26.0);
    // A few arterial roads leaving the core at irregular angles.
    float roads = 0.0;
    for (int k = 0; k < 3; k++) {
      float ang = seed * 6.283 + float(k) * (2.1 + seed);
      float d = abs(sin(a - ang - rr * 0.6 * (seed - 0.5)));
      roads += pow(1.0 - d, 160.0) * step(0.5, fract(seed * 7.0 + float(k) * 0.37) + 0.3);
    }
    roads *= (1.0 - smoothstep(0.1, 0.95, rr)) * 0.5;
    // Districts: smooth jittered dots that average out (never alias to blocks) when far away.
    vec2 g = vP * (12.0 + seed * 5.0) + seed * 17.0;
    vec2 cell = floor(g);
    vec2 jit = vec2(h21(cell + 1.7), h21(cell + 3.1)) - 0.5;
    float hh = h21(cell);
    float dens = smoothstep(0.15, 0.75, fall + (h21(floor(g * 0.25)) - 0.5) * 0.5);
    float dots = (1.0 - smoothstep(0.05, 0.26, length(fract(g) - 0.5 + jit * 0.45))) * step(1.0 - dens, hh) * (0.5 + 0.5 * hh);
    float aa = clamp(1.6 - fwidth(g.x) * 2.5, 0.0, 1.0);
    dots = mix(0.3 * dens, dots, aa);
    // Kept in range: over-bright additive cores hue-shift (blue) through the grade pass.
    float lum = min(1.0, core * 0.7 + roads + dots * 0.8);

    float ndl = dot(normalize(vN), normalize(uSunDir));
    float night = 1.0 - smoothstep(-0.22, 0.1, ndl);
    float alive = vState.x;
    vec3 col = vec3(1.0, 0.74, 0.4) * lum * alive * night * 1.7;
    // Shelters: steady, whiter, with a slow beacon that can just be seen by day.
    if (vState.z > 0.5) {
      float beacon = 0.55 + 0.45 * sin(uTime * 1.6 + seed * 40.0);
      col = vec3(1.0, 0.86, 0.62) * lum * night * 1.9 + vec3(0.7, 0.95, 1.0) * core * beacon * (0.25 + night * 0.9);
    }
    // The moment a city dies: a red-orange flare, day or night.
    col += vec3(1.0, 0.36, 0.12) * (core * 2.2 + fall * 0.5) * vState.y;
    col = min(col, vec3(1.0));
    if (col.r + col.g + col.b < 0.004) discard;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class PrimeCityLights {
  public readonly mesh: THREE.InstancedMesh;
  private readonly state: Float32Array;
  private readonly stateAttr: THREE.InstancedBufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly deathTime: Float32Array;
  private readonly wasAlive: Uint8Array;
  private acc = 0;
  private natural = 0;
  private naturalCount = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(public readonly cities: PrimeCity[], planetRadius: number) {
    const n = Math.max(1, cities.length);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uSunDir: { value: new THREE.Vector3(1, 0, 0) }, uTime: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(1, 1);
    this.state = new Float32Array(n * 4);
    this.stateAttr = new THREE.InstancedBufferAttribute(this.state, 4);
    this.stateAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aState', this.stateAttr);
    this.mesh = new THREE.InstancedMesh(geo, this.material, n);
    this.mesh.name = 'PRIME_CITIES';
    this.mesh.frustumCulled = false;
    this.mesh.count = cities.length;
    const dummy = new THREE.Object3D();
    const z = new THREE.Vector3(0, 0, 1);
    cities.forEach((c, i) => {
      dummy.position.copy(c.dir).multiplyScalar(planetRadius + 0.03);
      dummy.quaternion.setFromUnitVectors(z, c.dir);
      dummy.rotateZ(c.seed * Math.PI * 2);
      dummy.scale.setScalar(c.size * 2);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
      this.state[i * 4 + 2] = c.shelter ? 1 : 0;
      this.state[i * 4 + 3] = c.seed;
    });
    this.deathTime = new Float32Array(n).fill(-1e6);
    this.wasAlive = new Uint8Array(n).fill(1);
  }

  public reset(): void {
    this.deathTime.fill(-1e6);
    this.wasAlive.fill(1);
    this.acc = 0;
    this.natural = 0;
    this.naturalCount = 0;
  }

  /**
   * Advance the cities. `survival` is Prime's surviving fraction. For each death (and for the
   * natural trickle of the living) `emit` receives the city's local direction.
   */
  public update(
    survival: number,
    simTime: number,
    simDt: number,
    sunDirWorld: THREE.Vector3,
    emit: (localDir: THREE.Vector3) => void,
  ): void {
    this.material.uniforms.uSunDir.value.copy(sunDirWorld);
    this.material.uniforms.uTime.value = simTime;
    const living: number[] = [];
    this.cities.forEach((c, i) => {
      const life = cityLife(c.threshold, survival);
      const alive = life > 0.5;
      if (this.wasAlive[i] && !alive) {
        this.deathTime[i] = simTime;
        this.acc += c.weight * PRIME_STRANDS_TOTAL;
        // Population lost here becomes Starsilk rising from this very city.
        while (this.acc >= 1) {
          this.acc -= 1;
          emit(c.dir);
        }
      } else if (!this.wasAlive[i] && alive) {
        this.deathTime[i] = -1e6; // restarted / scrubbed back
      }
      this.wasAlive[i] = alive ? 1 : 0;
      if (alive && !c.shelter) living.push(i);
      const since = simTime - this.deathTime[i];
      // Lights stutter as the city fails, then the flare.
      const failing = c.threshold >= 0 && survival - c.threshold < 0.02 && alive;
      const stutter = failing ? 0.55 + 0.45 * Math.sign(Math.sin(simTime * 23 + c.seed * 50)) : 1;
      this.state[i * 4] = life * stutter;
      this.state[i * 4 + 1] = since >= 0 && since < 5 ? Math.exp(-since * 1.1) : 0;
    });
    this.stateAttr.needsUpdate = true;
    // Natural mortality among the living (stops once only the sheltered few remain).
    if (simDt > 0 && simDt < 2 && living.length > 0) {
      this.natural += (survival * simDt) / 22;
      while (this.natural >= 1) {
        this.natural -= 1;
        const pick = living[Math.floor(hash01(++this.naturalCount * 131 + 7) * living.length)];
        emit(this.cities[pick].dir);
      }
    }
  }

  /** World position of city i given Prime's surface object (for focusing the camera). */
  public cityWorld(i: number, planet: THREE.Object3D, radius: number): THREE.Vector3 {
    return planet.localToWorld(this.tmp.copy(this.cities[i].dir).multiplyScalar(radius));
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
