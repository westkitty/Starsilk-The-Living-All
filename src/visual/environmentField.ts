import * as THREE from 'three';
import type { SpatialEventBus } from './eventBus';

/**
 * The Flux Field (Visual Proposal #4): one environmental medium everything moves through.
 *
 * Space has no wind, but it has stellar outflow, gravity wells, vortices raised by Drakken
 * and shock fronts from events. This field combines them analytically — evaluated
 * identically on the CPU (`sample`) and the GPU (`FLUX_FIELD_GLSL`) from one source list —
 * plus uniform wind for planetary surfaces, and a seeded, exactly divergence-free turbulence so ambient motion feels authored.
 *
 * Consumers: particles (drift), creature springs (external force), dust lanes, debris.
 */

export const FF_MAX_SOURCES = 12;

export type FieldSourceKind = 'outflow' | 'well' | 'vortex' | 'impulse' | 'wind';
const KIND_ID: Record<FieldSourceKind, number> = { outflow: 0, well: 1, vortex: 2, impulse: 3, wind: 4 };

export interface FieldSource {
  kind: FieldSourceKind;
  position: THREE.Vector3;
  /** Peak speed contribution (scene units / second). */
  strength: number;
  /** Characteristic radius (scene units). */
  radius: number;
  /** Vortex spin axis. */
  axis?: THREE.Vector3;
  /** Impulse front radius and thickness. */
  front?: number;
  width?: number;
}

export const FLUX_FIELD_GLSL = /* glsl */ `
#ifndef FLUX_FIELD
#define FLUX_FIELD
uniform int uFfCount;
uniform vec4 uFfA[${FF_MAX_SOURCES}]; // xyz position, w strength
uniform vec4 uFfB[${FF_MAX_SOURCES}]; // xyz axis | (front, width, 0), w kind
uniform float uFfRadius[${FF_MAX_SOURCES}];
uniform vec4 uFfTurb; // x amplitude, y spatial frequency, z time, w seed

vec3 ffTurbulence(vec3 p) {
  float f = uFfTurb.y;
  float t = uFfTurb.z * 0.3 + uFfTurb.w;
  // Each component depends only on the other two coordinates → divergence-free.
  vec3 v = vec3(
    sin(p.y * f + t) + 0.5 * sin(p.z * f * 2.1 - t * 1.3),
    sin(p.z * f * 1.1 + t * 0.9 + 1.7) + 0.5 * sin(p.x * f * 1.9 + t * 1.1),
    sin(p.x * f * 0.9 - t * 0.8 + 3.1) + 0.5 * sin(p.y * f * 2.3 - t * 0.7)
  );
  return v * uFfTurb.x;
}

vec3 ffSample(vec3 p) {
  vec3 v = ffTurbulence(p);
  for (int i = 0; i < ${FF_MAX_SOURCES}; i++) {
    if (i >= uFfCount) break;
    vec3 c = uFfA[i].xyz;
    float s = uFfA[i].w;
    float r = max(uFfRadius[i], 1e-3);
    vec3 d = p - c;
    float dist = max(length(d), 1e-3);
    vec3 dir = d / dist;
    int k = int(uFfB[i].w + 0.5);
    if (k == 0) {
      v += dir * s * (r / (r + dist)) * smoothstep(r * 0.6, r, dist);
    } else if (k == 1) {
      v -= dir * s * (r * r) / (r * r + dist * dist);
    } else if (k == 2) {
      vec3 axis = normalize(uFfB[i].xyz);
      vec3 tang = cross(axis, d);
      float tl = length(tang);
      if (tl > 1e-4) v += (tang / tl) * s * exp(-dist / r) - dir * s * 0.15 * exp(-dist / r);
    } else if (k == 3) {
      float x = (dist - uFfB[i].x) / max(uFfB[i].y, 1e-3);
      v += dir * s * exp(-x * x);
    } else {
      // Uniform wind (planetary surfaces, environment lab), gusting with the turbulence clock.
      v += normalize(uFfB[i].xyz) * s * (0.8 + 0.2 * sin(uFfTurb.z * 0.7 + float(i)));
    }
  }
  return v;
}
#endif
`;

export class EnvironmentField {
  public readonly uniforms = {
    uFfCount: { value: 0 },
    uFfA: { value: Array.from({ length: FF_MAX_SOURCES }, () => new THREE.Vector4()) },
    uFfB: { value: Array.from({ length: FF_MAX_SOURCES }, () => new THREE.Vector4()) },
    uFfRadius: { value: new Array<number>(FF_MAX_SOURCES).fill(1) },
    uFfTurb: { value: new THREE.Vector4(0.25, 0.05, 0, 0) },
  };
  private sources: FieldSource[] = [];

  constructor(seed = 1, turbulence = 0.25, spatialFrequency = 0.05) {
    this.uniforms.uFfTurb.value.set(turbulence, spatialFrequency, 0, (seed % 997) * 0.731);
  }

  public setTime(t: number): void {
    this.uniforms.uFfTurb.value.z = t;
  }

  public setTurbulence(amplitude: number, spatialFrequency?: number): void {
    this.uniforms.uFfTurb.value.x = amplitude;
    if (spatialFrequency !== undefined) this.uniforms.uFfTurb.value.y = spatialFrequency;
  }

  /** Replace the persistent sources (stars, wells, vortices). Impulses are added per frame. */
  public setSources(sources: FieldSource[]): void {
    this.sources = sources.slice(0, FF_MAX_SOURCES);
    this.commit();
  }

  /** Adds travelling impulses from live events on the bus (shock fronts). */
  public setSourcesWithEvents(sources: FieldSource[], bus: SpatialEventBus | null): void {
    const all = sources.slice();
    if (bus) {
      for (const e of bus.active()) {
        const front = bus.frontRadius(e);
        if (front <= 0) continue;
        const fade = Math.exp(-front / (e.radius * 6));
        all.push({
          kind: 'impulse',
          position: e.origin,
          strength: e.energy * 6 * fade,
          radius: e.radius,
          front,
          width: e.radius * 0.5,
        });
      }
    }
    // Keep the strongest when over budget.
    all.sort((a, b) => b.strength * b.radius - a.strength * a.radius);
    this.setSources(all);
  }

  public getSources(): readonly FieldSource[] {
    return this.sources;
  }

  private commit(): void {
    const u = this.uniforms;
    u.uFfCount.value = this.sources.length;
    this.sources.forEach((s, i) => {
      u.uFfA.value[i].set(s.position.x, s.position.y, s.position.z, s.strength);
      if (s.kind === 'impulse') u.uFfB.value[i].set(s.front ?? 0, s.width ?? 1, 0, KIND_ID[s.kind]);
      else {
        const ax = s.axis ?? new THREE.Vector3(0, 1, 0);
        u.uFfB.value[i].set(ax.x, ax.y, ax.z, KIND_ID[s.kind]);
      }
      u.uFfRadius.value[i] = s.radius;
    });
  }

  /** CPU twin of ffTurbulence(). */
  public turbulence(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const [a, f, time, seed] = this.uniforms.uFfTurb.value.toArray();
    const t = time * 0.3 + seed;
    return out.set(
      Math.sin(p.y * f + t) + 0.5 * Math.sin(p.z * f * 2.1 - t * 1.3),
      Math.sin(p.z * f * 1.1 + t * 0.9 + 1.7) + 0.5 * Math.sin(p.x * f * 1.9 + t * 1.1),
      Math.sin(p.x * f * 0.9 - t * 0.8 + 3.1) + 0.5 * Math.sin(p.y * f * 2.3 - t * 0.7),
    ).multiplyScalar(a);
  }

  /** CPU twin of ffSample(): field velocity at p. */
  public sample(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    this.turbulence(p, out);
    const d = new THREE.Vector3();
    for (const s of this.sources) {
      const r = Math.max(s.radius, 1e-3);
      d.subVectors(p, s.position);
      const dist = Math.max(d.length(), 1e-3);
      const dir = d.clone().divideScalar(dist);
      if (s.kind === 'outflow') {
        out.addScaledVector(dir, s.strength * (r / (r + dist)) * THREE.MathUtils.smoothstep(dist, r * 0.6, r));
      } else if (s.kind === 'well') {
        out.addScaledVector(dir, (-s.strength * r * r) / (r * r + dist * dist));
      } else if (s.kind === 'vortex') {
        const axis = (s.axis ?? new THREE.Vector3(0, 1, 0)).clone().normalize();
        const tang = new THREE.Vector3().crossVectors(axis, d);
        const tl = tang.length();
        if (tl > 1e-4) {
          out.addScaledVector(tang.divideScalar(tl), s.strength * Math.exp(-dist / r));
          out.addScaledVector(dir, -s.strength * 0.15 * Math.exp(-dist / r));
        }
      } else if (s.kind === 'impulse') {
        const x = (dist - (s.front ?? 0)) / Math.max(s.width ?? 1, 1e-3);
        out.addScaledVector(dir, s.strength * Math.exp(-x * x));
      } else {
        const i = this.sources.indexOf(s);
        const gust = 0.8 + 0.2 * Math.sin(this.uniforms.uFfTurb.value.z * 0.7 + i);
        out.addScaledVector((s.axis ?? new THREE.Vector3(1, 0, 0)).clone().normalize(), s.strength * gust);
      }
    }
    return out;
  }
}

/** The field of whichever scene is currently presenting (canon or Worldbuilder). */
let activeField: EnvironmentField | null = null;
export function setActiveEnvironmentField(field: EnvironmentField | null): void {
  activeField = field;
}
export function getActiveEnvironmentField(): EnvironmentField | null {
  return activeField;
}
