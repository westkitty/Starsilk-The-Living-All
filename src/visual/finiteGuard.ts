import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Finite-colour guard: replaces NaN/Inf pixels with black *before* bloom. Bloom blurs across
 * its mip chain, so a single non-finite pixel (e.g. a degenerate normal during a fast camera
 * fly-in) otherwise smears into a large black rectangle. One cheap full-screen pass.
 */
export function createFiniteGuardPass(): ShaderPass {
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        bool bad = any(isnan(c)) || any(isinf(c));
        gl_FragColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : max(c, vec4(0.0));
      }
    `,
  });
  pass.material.name = 'FiniteGuard';
  return pass;
}
