import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Real Gravity (Visual Proposal #9): screen-space gravitational lensing.
 *
 * Point-lens mapping β = θ − θE²/θ applied per lens in screen space: the background behind
 * a collapsed star (or, faintly, a `gravitational_lensing` Drakken) is bent into an Einstein
 * ring at θE, with a dark shadow inside for true black holes. One full-screen pass,
 * evaluated only for up to 4 on-screen lenses.
 */

export const MAX_LENSES = 4;

export interface ScreenLens {
  /** Screen centre in UV (0..1). */
  center: THREE.Vector2;
  /** Einstein radius in UV-height units. */
  thetaE: number;
  /** 0..1: 1 = black hole (with shadow), small values = faint lensing creatures. */
  strength: number;
}

export function createLensingPass(): ShaderPass & { setLenses(lenses: ScreenLens[], aspect: number): void } {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uLensCount: { value: 0 },
      uLens: { value: Array.from({ length: MAX_LENSES }, () => new THREE.Vector4()) },
      uAspect: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform int uLensCount;
      uniform vec4 uLens[${MAX_LENSES}];
      uniform float uAspect;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        float shadow = 1.0;
        for (int i = 0; i < ${MAX_LENSES}; i++) {
          if (i >= uLensCount) break;
          vec2 c = uLens[i].xy;
          float tE = uLens[i].z;
          float k = uLens[i].w;
          vec2 d = uv - c;
          d.x *= uAspect;
          float r = max(length(d), 1e-5);
          // Limit the deflection near the centre so sampling stays stable.
          float defl = min(k * tE * tE / (r * r), 1.6);
          vec2 src = d * (1.0 - defl);
          src.x /= uAspect;
          // Fade the lens out over ~6 Einstein radii so it blends into undistorted space.
          float influence = 1.0 - smoothstep(tE * 3.0, tE * 6.0, r);
          uv = mix(uv, c + src, influence);
          // Black-hole shadow (photon capture) inside ~0.5 θE.
          if (k > 0.8) shadow *= smoothstep(tE * 0.42, tE * 0.52, r);
        }
        vec4 col = texture2D(tDiffuse, clamp(uv, vec2(0.001), vec2(0.999)));
        gl_FragColor = vec4(col.rgb * shadow, col.a);
      }
    `,
  }) as ShaderPass & { setLenses(lenses: ScreenLens[], aspect: number): void };
  pass.material.name = 'GravitationalLensing';
  pass.setLenses = (lenses: ScreenLens[], aspect: number) => {
    const u = pass.material.uniforms;
    const n = Math.min(MAX_LENSES, lenses.length);
    u.uLensCount.value = n;
    u.uAspect.value = aspect;
    for (let i = 0; i < n; i++) u.uLens.value[i].set(lenses[i].center.x, lenses[i].center.y, lenses[i].thetaE, lenses[i].strength);
    pass.enabled = n > 0;
  };
  pass.enabled = false;
  return pass;
}

/** Projects a world-space lens (centre + Einstein radius) into screen UV, or null if off-screen. */
export function projectLens(camera: THREE.Camera, worldPos: THREE.Vector3, einsteinRadius: number, strength: number): ScreenLens | null {
  const ndc = worldPos.clone().project(camera);
  if (ndc.z > 1 || ndc.z < -1) return null;
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).multiplyScalar(einsteinRadius);
  const edge = worldPos.clone().add(up).project(camera);
  const thetaE = Math.abs(edge.y - ndc.y) * 0.5;
  const center = new THREE.Vector2(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
  // Skip lenses far off-screen.
  if (center.x < -0.5 || center.x > 1.5 || center.y < -0.5 || center.y > 1.5 || thetaE < 1e-4) return null;
  return { center, thetaE: Math.min(thetaE, 0.6), strength };
}
