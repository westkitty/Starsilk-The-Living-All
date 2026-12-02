import * as THREE from 'three';
import { EnvironmentField, FLUX_FIELD_GLSL } from './environmentField';

/**
 * One Particle Language (Visual Proposal #5).
 *
 * Stateless GPU particles: every particle's position is a closed-form function of
 * (seed, age, emitter, Flux Field) — deterministic, scrubbable, frame-rate independent,
 * zero CPU uploads per frame. Soft analytic sprites (no hard squares). Each registry effect
 * kind has its own motion grammar, so the 11 kinds are recognisable at a glance.
 * Energy beams are camera-facing world-width ribbons carrying travelling packets.
 */

export type FxKind =
  | 'genesis_pulse'
  | 'seismic_fracture'
  | 'barometric_vortex'
  | 'spore_colonization'
  | 'hydrological_surge'
  | 'orbital_extrusion'
  | 'gravitational_lensing'
  | 'structural_assimilation'
  | 'biomass_crucible'
  | 'harmonic_resonance'
  | 'reality_glitch';

export const FX_KINDS: FxKind[] = [
  'genesis_pulse',
  'seismic_fracture',
  'barometric_vortex',
  'spore_colonization',
  'hydrological_surge',
  'orbital_extrusion',
  'gravitational_lensing',
  'structural_assimilation',
  'biomass_crucible',
  'harmonic_resonance',
  'reality_glitch',
];

/** Per-kind tempo: base life (s), size factor, field coupling. */
const GRAMMAR: Record<FxKind, { life: number; size: number; field: number }> = {
  genesis_pulse: { life: 2.4, size: 1.0, field: 0.15 },
  seismic_fracture: { life: 1.8, size: 1.6, field: 0.25 },
  barometric_vortex: { life: 2.6, size: 0.9, field: 0.35 },
  spore_colonization: { life: 6.0, size: 1.9, field: 0.6 },
  hydrological_surge: { life: 1.6, size: 0.8, field: 0.2 },
  orbital_extrusion: { life: 2.2, size: 0.7, field: 0.1 },
  gravitational_lensing: { life: 3.4, size: 0.45, field: 0.0 },
  structural_assimilation: { life: 2.0, size: 0.6, field: 0.05 },
  biomass_crucible: { life: 2.2, size: 0.9, field: 0.45 },
  harmonic_resonance: { life: 2.8, size: 0.6, field: 0.05 },
  reality_glitch: { life: 1.5, size: 0.8, field: 0.0 },
};

/** Deterministic 32-bit hash → [0,1). */
export function hash01(n: number): number {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const FX_VERT = /* glsl */ `
  ${FLUX_FIELD_GLSL}
  attribute vec4 aRand;
  uniform float uTime;
  uniform float uLife;
  uniform float uActivity;
  uniform float uReach;
  uniform float uSize;
  uniform float uFieldGain;
  uniform vec3 uOrigin;
  uniform vec3 uDir;
  uniform int uKind;
  varying vec2 vCorner;
  varying float vAlpha;
  varying float vMix;

  float h1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

  void main() {
    const float PI = 3.14159265;
    float period = uLife * (0.7 + 0.6 * aRand.x);
    float age = mod(uTime + aRand.y * period, period);
    float a = age / period;
    // Emission fraction: raising activity reveals more particles (fades, never pops).
    float alive = smoothstep(aRand.z - 0.05, aRand.z, uActivity);
    vec3 d = normalize(uDir);
    vec3 helper = abs(d.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 t1 = normalize(cross(d, helper));
    vec3 t2 = cross(d, t1);
    float th = aRand.x * 6.2831853;
    vec3 rnd = normalize(vec3(aRand.x - 0.5, aRand.w - 0.5, aRand.z - 0.5) + 1e-4);
    float r = uReach;
    vec3 pos = uOrigin;
    float size = uSize;
    float fade = sin(PI * a);
    vec3 vel = d;
    vMix = a;

    if (uKind == 0) {          // genesis_pulse: expanding shell of motes
      pos += rnd * r * a * 1.2;
      size *= 0.6 + a;
      vel = rnd;
    } else if (uKind == 1) {   // seismic_fracture: ground-hugging dust sheets
      vec3 lat = t1 * cos(th) + t2 * sin(th);
      pos += -d * r * 0.2 + lat * r * (0.3 + a * 1.1) + d * r * 0.25 * sin(PI * a) * aRand.w;
      size *= 0.8 + a * 1.4;
      vel = lat;
    } else if (uKind == 2) {   // barometric_vortex: rising spiral
      float ang = th + age * (2.5 + aRand.w * 2.0);
      float rad = r * (0.25 + 0.6 * a);
      pos += d * a * r * 1.6 + (t1 * cos(ang) + t2 * sin(ang)) * rad;
      vel = normalize(-t1 * sin(ang) + t2 * cos(ang) + d * 0.3);
    } else if (uKind == 3) {   // spore_colonization: slow clumps that settle
      pos += rnd * r * 0.9 * (1.0 - exp(-age * 0.8)) + d * 0.2 * r * a;
      pos += (t1 * sin(age * 2.1 + aRand.x * 9.0) + t2 * cos(age * 1.7 + aRand.w * 7.0)) * 0.08 * r;
      fade = smoothstep(0.0, 0.15, a) * (1.0 - smoothstep(0.75, 1.0, a));
      vel = rnd;
    } else if (uKind == 4) {   // hydrological_surge: sheet ribbons
      pos += d * r * 1.5 * a + t1 * (aRand.x - 0.5) * r * 1.2 + t2 * sin(a * PI + aRand.w * 2.0) * 0.3 * r;
      vel = d;
    } else if (uKind == 5) {   // orbital_extrusion: streaming arc
      float ang = a * 2.2 + aRand.w * 0.2;
      pos += (t1 * (cos(ang) - 1.0) + d * sin(ang)) * r * 1.2 + t2 * (aRand.x - 0.5) * r * 0.15;
      vel = normalize(-t1 * sin(ang) + d * cos(ang));
    } else if (uKind == 6) {   // gravitational_lensing: faint accretion infall
      float rad = r * 1.6 * (1.0 - a);
      float ang = th + a * 9.0;
      pos += (t1 * cos(ang) + t2 * sin(ang)) * rad + d * (aRand.w - 0.5) * 0.1 * r;
      size *= 0.6 + 0.6 * (1.0 - a);
      vel = normalize(-t1 * sin(ang) + t2 * cos(ang));
    } else if (uKind == 7) {   // structural_assimilation: lattice steps
      float steps = floor(a * 6.0);
      vec3 acc = vec3(0.0);
      for (int s = 0; s < 6; s++) {
        if (float(s) >= steps) break;
        float hs = h1(aRand.x * 31.0 + float(s));
        acc += (hs < 0.33 ? t1 : hs < 0.66 ? t2 : d) * (h1(aRand.w * 17.0 + float(s)) < 0.5 ? -1.0 : 1.0);
      }
      pos += acc * r * 0.22;
      fade *= 0.6 + 0.4 * step(0.5, fract(a * 6.0));
      vel = d;
    } else if (uKind == 8) {   // biomass_crucible: rising embers
      pos += d * r * 1.3 * a + rnd * r * 0.3 * a + t1 * sin(age * 5.0 + aRand.x * 11.0) * 0.06 * r;
      fade *= 0.75 + 0.25 * sin(age * 23.0 + aRand.w * 40.0);
      vel = d;
    } else if (uKind == 9) {   // harmonic_resonance: standing-wave rings
      float rad = r * (0.35 + 1.1 * a);
      pos += (t1 * cos(th) + t2 * sin(th)) * rad + d * sin(th * 4.0 + uTime * 3.0) * 0.06 * r;
      fade *= 0.5 + 0.5 * sin(th * 8.0 - uTime * 4.0);
      vel = t1 * cos(th) + t2 * sin(th);
    } else {                   // reality_glitch: quantised teleports
      float tq = floor(uTime * 6.0);
      vec3 jump = vec3(h1(aRand.x * 13.0 + tq), h1(aRand.w * 29.0 + tq), h1(aRand.z * 7.0 + tq)) - 0.5;
      pos += jump * r * 1.4;
      fade *= step(0.35, h1(aRand.y * 5.0 + tq));
      vMix = h1(aRand.x + tq);
    }

    // The Flux Field carries every particle (outflow, vortices, event fronts, wind).
    pos += ffSample(pos) * min(age, 3.0) * uFieldGain;

    vAlpha = alive * fade;
    vCorner = position.xy;
    vec4 mv = viewMatrix * vec4(pos, 1.0);
    // Streak along view-space velocity for flowing kinds.
    vec3 vv = (viewMatrix * vec4(vel, 0.0)).xyz;
    vec2 along = length(vv.xy) > 1e-3 ? normalize(vv.xy) : vec2(1.0, 0.0);
    vec2 side = vec2(-along.y, along.x);
    float stretch = (uKind == 4 || uKind == 5) ? 3.0 : 1.0;
    vec2 off = (along * position.x * stretch + side * position.y) * size;
    mv.xy += off * step(0.001, vAlpha);
    gl_Position = projectionMatrix * mv;
  }
`;

const FX_FRAG = /* glsl */ `
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform float uIntensity;
  varying vec2 vCorner;
  varying float vAlpha;
  varying float vMix;
  void main() {
    float d = length(vCorner);
    if (d > 1.0 || vAlpha < 0.003) discard;
    float soft = exp(-d * d * 3.2) * (1.0 - d);
    vec3 col = mix(uPrimary, uSecondary, smoothstep(0.2, 1.0, vMix));
    gl_FragColor = vec4(col * uIntensity * soft * vAlpha, 1.0);
  }
`;

/** Shared calm field for viewers without their own (DRAXIS studio, tests). */
const CALM_FIELD = new EnvironmentField(1, 0.08, 0.2);

export interface FxUpdate {
  time: number;
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  /** 0 dormant … 1 full action. */
  activity: number;
  /** Brightness multiplier. */
  intensity: number;
  /** Spatial reach in world units. */
  reach: number;
  /** Sprite half-size in world units. */
  size: number;
}

export class StarsilkFx {
  public readonly object: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  public readonly kind: FxKind;

  constructor(opts: {
    kind: FxKind | string;
    count: number;
    primary: THREE.ColorRepresentation;
    secondary: THREE.ColorRepresentation;
    field?: EnvironmentField | null;
    seed?: number;
  }) {
    this.kind = (FX_KINDS as string[]).includes(opts.kind) ? (opts.kind as FxKind) : 'genesis_pulse';
    const g = GRAMMAR[this.kind];
    const count = this.kind === 'gravitational_lensing' ? Math.min(opts.count, 60) : opts.count;
    const base = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    const rand = new Float32Array(count * 4);
    const seed = opts.seed ?? 1;
    for (let i = 0; i < count * 4; i++) rand[i] = hash01(seed * 7919 + i * 31 + 17);
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4));
    geo.instanceCount = count;
    const field = opts.field ?? CALM_FIELD;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...field.uniforms,
        uTime: { value: 0 },
        uLife: { value: g.life },
        uActivity: { value: 0 },
        uReach: { value: 1 },
        uSize: { value: 0.2 },
        uFieldGain: { value: g.field },
        uOrigin: { value: new THREE.Vector3() },
        uDir: { value: new THREE.Vector3(0, 1, 0) },
        uKind: { value: FX_KINDS.indexOf(this.kind) },
        uPrimary: { value: new THREE.Color(opts.primary) },
        uSecondary: { value: new THREE.Color(opts.secondary) },
        uIntensity: { value: 1 },
      },
      vertexShader: FX_VERT,
      fragmentShader: FX_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.object = new THREE.Mesh(geo, this.material);
    this.object.frustumCulled = false;
    this.object.name = `FX_${this.kind}`;
  }

  public update(u: FxUpdate): void {
    const m = this.material.uniforms;
    m.uTime.value = u.time;
    m.uActivity.value = Math.min(1, Math.max(0, u.activity));
    m.uOrigin.value.copy(u.origin);
    if (u.direction.lengthSq() > 1e-8) m.uDir.value.copy(u.direction).normalize();
    m.uReach.value = u.reach;
    m.uSize.value = u.size * GRAMMAR[this.kind].size;
    m.uIntensity.value = u.intensity;
    this.object.visible = u.activity > 0.001;
  }

  public setColors(primary: THREE.ColorRepresentation, secondary?: THREE.ColorRepresentation): void {
    this.material.uniforms.uPrimary.value.set(primary);
    if (secondary !== undefined) this.material.uniforms.uSecondary.value.set(secondary);
  }

  public dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}

const BEAM_VERT = /* glsl */ `
  uniform vec3 uA;
  uniform vec3 uB;
  uniform float uWidth;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = mix(uA, uB, uv.x);
    vec3 axis = normalize(uB - uA);
    vec3 toCam = normalize(cameraPosition - p);
    vec3 side = normalize(cross(axis, toCam));
    // Slight swell mid-span; tapers at both ends.
    float taper = smoothstep(0.0, 0.06, uv.x) * (1.0 - smoothstep(0.94, 1.0, uv.x));
    p += side * (uv.y - 0.5) * uWidth * (0.4 + 0.6 * taper);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uPackets;
  uniform float uSpeed;
  varying vec2 vUv;
  void main() {
    float y = abs(vUv.y - 0.5) * 2.0;
    float core = exp(-y * y * 18.0);
    float glow = exp(-y * y * 3.0) * 0.35;
    // Energy packets travel from source (u=0) to target (u=1).
    float ph = fract(vUv.x * uPackets - uTime * uSpeed);
    float packet = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.08, 0.32, ph));
    float e = (core * (0.55 + packet * 1.4) + glow * (0.6 + packet)) * uIntensity;
    gl_FragColor = vec4(uColor * e, 1.0);
  }
`;

/** Camera-facing, world-width energy beam with travelling packets (replaces 1px lines). */
export class EnergyBeam {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(color: THREE.ColorRepresentation, width = 0.12) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uA: { value: new THREE.Vector3() },
        uB: { value: new THREE.Vector3(0, 1, 0) },
        uWidth: { value: width },
        uColor: { value: new THREE.Color(color) },
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uPackets: { value: 5 },
        uSpeed: { value: 0.9 },
      },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 24, 1).translate(0.5, 0.5, 0), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'FX_ENERGY_BEAM';
  }

  public update(a: THREE.Vector3, b: THREE.Vector3, time: number, intensity: number, width?: number): void {
    const u = this.material.uniforms;
    u.uA.value.copy(a);
    u.uB.value.copy(b);
    u.uTime.value = time;
    u.uIntensity.value = intensity;
    if (width !== undefined) u.uWidth.value = width;
    this.mesh.visible = intensity > 0.01 && a.distanceToSquared(b) > 1e-8;
  }

  public setColor(c: THREE.ColorRepresentation): void {
    this.material.uniforms.uColor.value.set(c);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
