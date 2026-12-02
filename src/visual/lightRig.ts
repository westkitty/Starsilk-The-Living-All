import * as THREE from 'three';

/**
 * Shared Light and Matter (Visual Proposal #1).
 *
 * One stellar light model for every renderer (canon, Worldbuilder, DRAXIS in-situ):
 *  - up to 4 stars (position, colour × intensity, angular size for soft penumbrae)
 *  - up to 6 spherical occluders (planets/moons) → analytic soft eclipses & moon shadows
 *  - up to 8 local emitters per frame (magma sockets, beams, gates) → light their surroundings
 *  - an event flash term (driven by the Cause & Consequence bus)
 *  - a reflection environment built from the actual stars instead of fixed fake lights
 *
 * Uniform objects are shared by reference: every material that includes the chunk sees
 * updates immediately with no per-material bookkeeping.
 */

export const SS_MAX_STARS = 4;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export const SS_MAX_OCCLUDERS = 6;
export const SS_MAX_EMITTERS = 8;

/** Compressed-scale lighting policy: no distance falloff inside a system, one exposure. */
export const STAR_LIGHT_INTENSITY = 1.6;

export const STARSILK_LIGHTING_GLSL = /* glsl */ `
#ifndef STARSILK_LIGHTING
#define STARSILK_LIGHTING
uniform int uSsStarCount;
uniform vec3 uSsStarPos[${SS_MAX_STARS}];
uniform vec3 uSsStarColor[${SS_MAX_STARS}];
uniform float uSsStarRadius[${SS_MAX_STARS}];
uniform int uSsOccCount;
uniform vec4 uSsOcc[${SS_MAX_OCCLUDERS}];
uniform int uSsEmitCount;
uniform vec3 uSsEmitPos[${SS_MAX_EMITTERS}];
uniform vec4 uSsEmitColor[${SS_MAX_EMITTERS}];
uniform vec3 uSsAmbient;
uniform vec3 uSsFlash;
// Travelling light front (Cause & Consequence): xyz origin, w front radius.
uniform vec4 uSsWave;
uniform vec4 uSsWaveColor; // rgb * intensity, w = front thickness

vec3 ssWaveLight(vec3 p) {
  if (uSsWaveColor.w <= 0.0) return vec3(0.0);
  float d = distance(p, uSsWave.xyz) - uSsWave.w;
  float band = exp(-(d * d) / (uSsWaveColor.w * uSsWaveColor.w));
  // Behind the front a faint afterglow lingers.
  float after = d < 0.0 ? 0.12 * exp(d / (uSsWaveColor.w * 6.0)) : 0.0;
  return uSsWaveColor.rgb * (band + after);
}

// Soft analytic occlusion of a spherical light by spherical occluders. The occluder that
// contains (or nearly contains) the shaded point is the point's own body and is skipped.
float ssOcclusion(vec3 p, vec3 lightPos, float lightRadius) {
  vec3 toL = lightPos - p;
  float distL = length(toL);
  vec3 dir = toL / max(distL, 1e-4);
  float vis = 1.0;
  for (int i = 0; i < ${SS_MAX_OCCLUDERS}; i++) {
    if (i >= uSsOccCount) break;
    vec3 c = uSsOcc[i].xyz;
    float r = uSsOcc[i].w;
    vec3 pc = c - p;
    if (dot(pc, pc) < r * r * 1.44) continue;
    float t = dot(pc, dir);
    if (t <= 0.0 || t >= distL) continue;
    float d = length(pc - dir * t);
    // Penumbra widens with the star's angular radius as seen from the point.
    float pen = r * 0.08 + lightRadius * (t / distL);
    vis *= smoothstep(r - pen, r + pen, d);
  }
  return vis;
}

vec3 ssStarDiffuse(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${SS_MAX_STARS}; i++) {
    if (i >= uSsStarCount) break;
    vec3 L = normalize(uSsStarPos[i] - p);
    float ndl = max(0.0, dot(n, L));
    if (ndl <= 0.0) continue;
    sum += uSsStarColor[i] * ndl * ssOcclusion(p, uSsStarPos[i], uSsStarRadius[i]);
  }
  return sum;
}

// Brightest star direction (for terminators, glints, scattering).
vec3 ssPrimaryStarDir(vec3 p) {
  if (uSsStarCount <= 0) return vec3(0.0, 1.0, 0.0);
  return normalize(uSsStarPos[0] - p);
}

vec3 ssEmitterDiffuse(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${SS_MAX_EMITTERS}; i++) {
    if (i >= uSsEmitCount) break;
    vec3 toE = uSsEmitPos[i] - p;
    float d = length(toE);
    float range = max(uSsEmitColor[i].w, 1e-3);
    float atten = 1.0 / (1.0 + (d * d) / (range * range));
    atten *= 1.0 - smoothstep(range * 2.0, range * 3.0, d);
    sum += uSsEmitColor[i].rgb * atten * (0.35 + 0.65 * max(0.0, dot(n, toE / max(d, 1e-4))));
  }
  return sum;
}
#endif
`;

export interface StellarSource {
  position: THREE.Vector3;
  color: THREE.Color;
  /** Scene-unit radius (used for penumbra width). */
  radius: number;
  intensity?: number;
}

export interface QualityLike {
  id: string;
}

export class StellarLightRig {
  public readonly uniforms = {
    uSsStarCount: { value: 0 },
    uSsStarPos: { value: Array.from({ length: SS_MAX_STARS }, () => new THREE.Vector3()) },
    uSsStarColor: { value: Array.from({ length: SS_MAX_STARS }, () => new THREE.Vector3()) },
    uSsStarRadius: { value: new Array<number>(SS_MAX_STARS).fill(0) },
    uSsOccCount: { value: 0 },
    uSsOcc: { value: Array.from({ length: SS_MAX_OCCLUDERS }, () => new THREE.Vector4()) },
    uSsEmitCount: { value: 0 },
    uSsEmitPos: { value: Array.from({ length: SS_MAX_EMITTERS }, () => new THREE.Vector3()) },
    uSsEmitColor: { value: Array.from({ length: SS_MAX_EMITTERS }, () => new THREE.Vector4()) },
    uSsAmbient: { value: new THREE.Vector3(0.012, 0.014, 0.02) },
    uSsFlash: { value: new THREE.Vector3() },
    uSsWave: { value: new THREE.Vector4() },
    uSsWaveColor: { value: new THREE.Vector4() },
  };

  /** Light front sweeping outward from an event (0 thickness disables it). */
  public setWave(origin: THREE.Vector3, frontRadius: number, thickness: number, color: THREE.ColorRepresentation, intensity: number): void {
    const c = new THREE.Color(color);
    this.uniforms.uSsWave.value.set(origin.x, origin.y, origin.z, frontRadius);
    this.uniforms.uSsWaveColor.value.set(c.r * intensity, c.g * intensity, c.b * intensity, intensity > 0.001 ? thickness : 0);
  }

  private emitterBudget = SS_MAX_EMITTERS;
  private pendingEmitters: { pos: THREE.Vector3; color: THREE.Vector4; weight: number }[] = [];
  private envKey = '';

  public setStars(stars: StellarSource[]): void {
    const n = Math.min(SS_MAX_STARS, stars.length);
    this.uniforms.uSsStarCount.value = n;
    for (let i = 0; i < n; i++) {
      const s = stars[i];
      this.uniforms.uSsStarPos.value[i].copy(s.position);
      const k = s.intensity ?? 1;
      this.uniforms.uSsStarColor.value[i].set(s.color.r * k, s.color.g * k, s.color.b * k);
      this.uniforms.uSsStarRadius.value[i] = s.radius;
    }
  }

  public setOccluders(spheres: { center: THREE.Vector3; radius: number }[]): void {
    const n = Math.min(SS_MAX_OCCLUDERS, spheres.length);
    this.uniforms.uSsOccCount.value = n;
    for (let i = 0; i < n; i++) {
      this.uniforms.uSsOcc.value[i].set(spheres[i].center.x, spheres[i].center.y, spheres[i].center.z, spheres[i].radius);
    }
  }

  /** Quality tiers: Battery 2, Balanced 4, High 8 local emitters. */
  public setQuality(presetId: string): void {
    this.emitterBudget = presetId === 'battery' ? 2 : presetId === 'high_fidelity' ? 8 : 4;
  }

  /** Queue a local light source for this frame; the brightest N survive `commitEmitters`. */
  public submitEmitter(pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, range: number): void {
    if (intensity <= 0.001) return;
    const c = new THREE.Color(color);
    this.pendingEmitters.push({
      pos: pos.clone(),
      color: new THREE.Vector4(c.r * intensity, c.g * intensity, c.b * intensity, range),
      weight: intensity * range,
    });
  }

  public commitEmitters(): void {
    this.pendingEmitters.sort((a, b) => b.weight - a.weight);
    const n = Math.min(this.emitterBudget, this.pendingEmitters.length);
    this.uniforms.uSsEmitCount.value = n;
    for (let i = 0; i < n; i++) {
      this.uniforms.uSsEmitPos.value[i].copy(this.pendingEmitters[i].pos);
      this.uniforms.uSsEmitColor.value[i].copy(this.pendingEmitters[i].color);
    }
    this.pendingEmitters = [];
  }

  public getEmitterCount(): number {
    return this.uniforms.uSsEmitCount.value;
  }

  /** Event flash (Cause & Consequence climax light), added on lit surfaces. */
  public setFlash(color: THREE.ColorRepresentation, intensity: number): void {
    const c = new THREE.Color(color);
    this.uniforms.uSsFlash.value.set(c.r * intensity, c.g * intensity, c.b * intensity);
  }

  /**
   * Reflection environment built from the real stars (directions as seen from `origin`)
   * plus a faint deep-space gradient. Rebuild only when the star set changes.
   */
  public buildEnvironment(
    renderer: THREE.WebGLRenderer,
    origin = new THREE.Vector3(),
    previous?: THREE.WebGLRenderTarget | null,
  ): THREE.WebGLRenderTarget | null {
    const key = this.environmentKey(origin);
    if (previous && key === this.envKey) return null;
    this.envKey = key;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(100, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'varying vec3 vDir; void main(){ float band = exp(-abs(vDir.y) * 7.0); gl_FragColor = vec4(vec3(0.010,0.013,0.022) + vec3(0.030,0.026,0.040) * band, 1.0); }',
      }),
    );
    env.add(dome);
    const disposables: THREE.BufferGeometry[] = [dome.geometry];
    const mats: THREE.Material[] = [dome.material as THREE.Material];
    for (let i = 0; i < this.uniforms.uSsStarCount.value; i++) {
      const pos = this.uniforms.uSsStarPos.value[i];
      const col = this.uniforms.uSsStarColor.value[i];
      const dir = pos.clone().sub(origin);
      const dist = Math.max(1e-3, dir.length());
      dir.divideScalar(dist);
      // Angular size preserved, clamped so tiny distant stars still give a usable highlight.
      const angular = Math.min(0.35, Math.max(0.05, this.uniforms.uSsStarRadius.value[i] / dist));
      const geo = new THREE.SphereGeometry(Math.tan(angular) * 60, 16, 12);
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col.x, col.y, col.z).multiplyScalar(3.0) });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(dir.multiplyScalar(60));
      env.add(m);
      disposables.push(geo);
      mats.push(mat);
    }
    // PMREMGenerator changes the renderer's viewport/scissor; restore them, otherwise the next
    // frame is drawn into a sub-rectangle and the rest of the screen stays black.
    const viewport = renderer.getViewport(new THREE.Vector4());
    const scissor = renderer.getScissor(new THREE.Vector4());
    const scissorTest = renderer.getScissorTest();
    const target = renderer.getRenderTarget();
    const rt = pmrem.fromScene(env, 0.035);
    pmrem.dispose();
    renderer.setRenderTarget(target);
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(scissorTest);
    disposables.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    return rt;
  }

  private environmentKey(origin: THREE.Vector3): string {
    const parts: string[] = [];
    for (let i = 0; i < this.uniforms.uSsStarCount.value; i++) {
      const d = this.uniforms.uSsStarPos.value[i].clone().sub(origin).normalize();
      const c = this.uniforms.uSsStarColor.value[i];
      parts.push([d.x, d.y, d.z, c.x, c.y, c.z].map((v) => v.toFixed(2)).join(','));
    }
    return parts.join('|');
  }

  /**
   * Injects analytic eclipses (primary star), local-emitter light, the event flash and the
   * rig ambient into built-in Standard/Physical materials. Idempotent per material.
   */
  public injectInto(material: THREE.Material): void {
    const m = material as THREE.MeshStandardMaterial;
    if (!m.isMeshStandardMaterial || m.userData.ssInjected) return;
    m.userData.ssInjected = true;
    const uniforms = this.uniforms;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      prev?.call(m, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSsWorldPos;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n  vSsWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vSsWorldPos;\n${STARSILK_LIGHTING_GLSL}`)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
  {
    float ssOcc = uSsStarCount > 0 ? ssOcclusion(vSsWorldPos, uSsStarPos[0], uSsStarRadius[0]) : 1.0;
    reflectedLight.directDiffuse *= ssOcc;
    reflectedLight.directSpecular *= ssOcc;
    vec3 ssN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    reflectedLight.directDiffuse += diffuseColor.rgb * (ssEmitterDiffuse(vSsWorldPos, ssN) + uSsAmbient + uSsFlash + ssWaveLight(vSsWorldPos));
  }`,
        );
    };
    const prevKey = m.customProgramCacheKey?.bind(m);
    const prevSrc = prev ? prev.toString() : '';
    // Materials that already customise their shader must never share a compiled program
    // with plain ones: fold the previous hook into the cache key.
    m.customProgramCacheKey = () => `starsilk-rig-v1|${prevKey ? prevKey() : ''}|${prevSrc.length}:${hashString(prevSrc)}`;
    m.needsUpdate = true;
  }

  public injectIntoTree(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((mat) => this.injectInto(mat));
    });
  }
}
