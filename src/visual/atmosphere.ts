import * as THREE from 'three';
import { STARSILK_LIGHTING_GLSL, type StellarLightRig } from './lightRig';

/**
 * Atmospheres That Obey Their Star (Visual Proposal #3).
 *
 * Analytic single scattering (Rayleigh + Henyey–Greenstein Mie) ray-marched through a
 * spherical shell, lit by every star in the shared rig, shadowed by the planet itself and
 * eclipsed by moons. Night limbs stay dark, terminators warm naturally (Rayleigh-coloured
 * extinction), and a backlit planet blazes with a forward-scattering ring.
 *
 * Deliberately not @takram/three-atmosphere: it is Earth-only in practice, requires unlit
 * materials and the `postprocessing` dependency; alien atmospheres need free coefficients.
 */

const MAX_STEPS = 16;
const registry = new Set<THREE.ShaderMaterial>();
let qualitySteps = 8;

/** Battery 4 / Balanced 8 / High 16 ray-march steps for every atmosphere. */
export function setAtmosphereQuality(presetId: string): void {
  qualitySteps = presetId === 'battery' ? 4 : presetId === 'high_fidelity' ? 16 : 8;
  registry.forEach((m) => {
    m.uniforms.uSteps.value = qualitySteps;
  });
}

const VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  ${STARSILK_LIGHTING_GLSL}
  uniform vec3 uCenter;
  uniform float uRp;
  uniform float uRa;
  uniform float uDensity;
  uniform float uScaleH;
  uniform vec3 uBetaR;
  uniform float uMie;
  uniform float uStrength;
  uniform int uSteps;
  varying vec3 vWorldPos;

  vec2 raySphere(vec3 ro, vec3 rd, vec3 c, float r) {
    vec3 oc = ro - c;
    float b = dot(oc, rd);
    float cc = dot(oc, oc) - r * r;
    float h = b * b - cc;
    if (h < 0.0) return vec2(1e9, -1e9);
    h = sqrt(h);
    return vec2(-b - h, -b + h);
  }

  float phaseHG(float mu, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(1.0 + g2 - 2.0 * g * mu, 1.5)) * 12.566;
  }

  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vWorldPos - ro);
    vec2 a = raySphere(ro, rd, uCenter, uRa);
    if (a.x > a.y) discard;
    float t0 = max(a.x, 0.0);
    float t1 = a.y;
    vec2 pl = raySphere(ro, rd, uCenter, uRp);
    if (pl.x > 0.0 && pl.x < t1) t1 = pl.x;
    if (t1 <= t0) discard;

    float shell = max(1e-4, uRa - uRp);
    float seg = (t1 - t0) / float(uSteps);
    float k = 1.0 / shell;
    vec3 sumR = vec3(0.0);
    vec3 sumM = vec3(0.0);
    float odView = 0.0;
    for (int i = 0; i < ${MAX_STEPS}; i++) {
      if (i >= uSteps) break;
      vec3 pos = ro + rd * (t0 + seg * (float(i) + 0.5));
      float h = clamp((length(pos - uCenter) - uRp) / shell, 0.0, 1.0);
      float dens = exp(-h / uScaleH) * uDensity;
      odView += dens * seg * k;
      for (int s = 0; s < 4; s++) {
        if (s >= uSsStarCount) break;
        vec3 L = normalize(uSsStarPos[s] - pos);
        vec2 shadow = raySphere(pos, L, uCenter, uRp);
        if (shadow.x > 0.0) continue; // night side: the planet blocks this star
        vec2 ex = raySphere(pos, L, uCenter, uRa);
        float odLight = dens * max(ex.y, 0.0) * k * 0.6;
        // Optical depth is in shell-thickness units; a grazing limb path spans ~10 shells.
        vec3 tau = (uBetaR + vec3(uMie * 1.1)) * (odView + odLight) * 0.12;
        vec3 att = exp(-tau);
        float vis = ssOcclusion(pos, uSsStarPos[s], uSsStarRadius[s]);
        float mu = dot(rd, L);
        vec3 light = uSsStarColor[s] * att * vis * dens * seg * k;
        sumR += light * 0.75 * (1.0 + mu * mu);
        sumM += light * phaseHG(mu, 0.76);
      }
    }
    vec3 col = (sumR * uBetaR + sumM * uMie) * uStrength;
    col += ssWaveLight(uCenter) * min(odView, 1.0) * 0.4;
    col = vec3(1.0) - exp(-col); // soft HDR shoulder
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface ScatteringAtmosphereOptions {
  planetRadius: number;
  atmosphereRadius: number;
  color: THREE.ColorRepresentation;
  density: number;
  rig: StellarLightRig;
  /** Mie haze amount (0 clear … 1 hazy). */
  haze?: number;
  scaleHeight?: number;
  strength?: number;
}

export interface ScatteringAtmosphere {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setDensity(d: number): void;
  setColor(c: THREE.ColorRepresentation): void;
  setHaze(h: number): void;
  /** Call each frame (or when moved) with the planet's world-space centre. */
  update(worldCenter: THREE.Vector3): void;
  dispose(): void;
}

/** Rayleigh coefficients from an authored sky colour (normalised so brightness is stable). */
export function betaFromColor(color: THREE.ColorRepresentation): THREE.Vector3 {
  const c = new THREE.Color(color);
  const max = Math.max(c.r, c.g, c.b, 1e-3);
  return new THREE.Vector3(c.r / max, c.g / max, c.b / max).multiplyScalar(1.15);
}

export function createScatteringAtmosphere(opts: ScatteringAtmosphereOptions): ScatteringAtmosphere {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...opts.rig.uniforms,
      uCenter: { value: new THREE.Vector3() },
      uRp: { value: opts.planetRadius },
      uRa: { value: opts.atmosphereRadius },
      uDensity: { value: opts.density },
      uScaleH: { value: opts.scaleHeight ?? 0.32 },
      uBetaR: { value: betaFromColor(opts.color) },
      uMie: { value: 0.08 + (opts.haze ?? 0.25) * 0.5 },
      uStrength: { value: opts.strength ?? 0.6 },
      uSteps: { value: qualitySteps },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    depthWrite: false,
  });
  registry.add(material);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(opts.atmosphereRadius, 48, 32), material);
  mesh.name = 'SCATTERING_ATMOSPHERE';
  mesh.renderOrder = 3;
  return {
    mesh,
    material,
    setDensity(d) {
      material.uniforms.uDensity.value = Math.max(0, d);
    },
    setColor(c) {
      material.uniforms.uBetaR.value.copy(betaFromColor(c));
    },
    setHaze(h) {
      material.uniforms.uMie.value = 0.08 + Math.max(0, h) * 0.5;
    },
    update(worldCenter) {
      material.uniforms.uCenter.value.copy(worldCenter);
    },
    dispose() {
      registry.delete(material);
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
