import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uDread: { value: 0 },
    uVignette: { value: 0.34 },
    uGrain: { value: 0.0085 },
    uChromatic: { value: 0.0011 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDread;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChromatic;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist2 = dot(centered, centered);

      // Subtle optical edge chromatic dispersion (outer edges only)
      vec2 caOffset = centered * dist2 * uChromatic * (1.0 + uDread * 0.6);
      float r = texture2D(tDiffuse, vUv + caOffset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - caOffset).b;
      vec3 col = vec3(r, g, b);

      // Filmic contrast & split-toning (cool obsidian shadows, warm solar highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.015, 0.025, 0.048);
      vec3 crimsonTint = vec3(0.032, 0.006, 0.012);
      col += mix(shadowTint, crimsonTint, uDread * 0.75) * (1.0 - smoothstep(0.0, 0.28, luma));

      // Gentle S-curve contrast without crushing starlight
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);

      // Optical telescope vignette
      float vigStrength = uVignette + uDread * 0.14;
      float vig = 1.0 - smoothstep(0.22, 0.85, dist2) * vigStrength;
      col *= vig;

      // Dithering grain to eliminate 8-bit dark-space banding
      float noise = (hash12(gl_FragCoord.xy + fract(uTime * 17.3)) - 0.5) * uGrain;
      col = max(vec3(0.0), col + noise);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export function createCinematicGradePass(): ShaderPass {
  return new ShaderPass(CinematicGradeShader);
}
