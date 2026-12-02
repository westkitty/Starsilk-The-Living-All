import * as THREE from 'three';
import { STAR_LIGHT_INTENSITY, STARSILK_LIGHTING_GLSL, StellarLightRig } from '../visual/lightRig';
import { createScatteringAtmosphere, type ScatteringAtmosphere } from '../visual/atmosphere';
import { PlanetaryMemory } from '../visual/planetaryMemory';

/** Fallback rig for callers that do not supply one (tests, previews). */
const DEFAULT_RIG = new StellarLightRig();

let coronaTexture: THREE.DataTexture | null = null;
/** Exponential corona falloff (bright core edge, long faint tail). */
function getCoronaTexture(): THREE.DataTexture {
  if (coronaTexture) return coronaTexture;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2; // 0 centre … 1 edge
      const ang = Math.atan2(dy, dx);
      const streamers = 1 + 0.18 * Math.sin(ang * 7.0) * Math.sin(ang * 3.0 + 1.3);
      const v = r < 1 ? Math.exp(-r * 5.5 * (1 / streamers)) * (1 - r) : 0;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(Math.min(1, v * 1.6) * 255);
    }
  }
  coronaTexture = new THREE.DataTexture(data, size, size);
  coronaTexture.needsUpdate = true;
  coronaTexture.magFilter = THREE.LinearFilter;
  coronaTexture.minFilter = THREE.LinearFilter;
  return coronaTexture;
}
import type { CelestialBodyConfig, StarConfig } from './types';

export interface StarVisualRig {
  group: THREE.Group;
  photosphereMat: THREE.ShaderMaterial;
  coronaMat: THREE.ShaderMaterial;
  light: THREE.PointLight;
  update(time: number): void;
  dispose(): void;
}

export interface PlanetVisualRig {
  group: THREE.Group;
  surfaceMesh: THREE.Mesh;
  surfaceMat: THREE.ShaderMaterial;
  cloudMesh: THREE.Mesh | null;
  atmoMesh: THREE.Mesh | null;
  scarMesh: THREE.Mesh;
  /** Planetary Memory for this body (deposits from nearby working entities). */
  memory: PlanetaryMemory;
  update(dt: number, time: number, starPos: THREE.Vector3): void;
  applyConfig(cfg: CelestialBodyConfig): void;
  dispose(): void;
}

const STAR_VERT = `
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vObjPos;
  void main() {
    vObjPos = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const STAR_FRAG = `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uSpeed;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  varying vec3 vObjPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i+vec3(0,0,0)), hash(i+vec3(1,0,0)), f.x),
                   mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x),
                   mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
  }

  float fbm3(vec3 p) {
    return noise(p) * 0.5 + noise(p * 2.03) * 0.3 + noise(p * 4.1) * 0.2;
  }

  void main() {
    vec3 n = normalize(vObjPos);
    float t = uTime * uSpeed * 0.22;
    // Granulation: small, low-contrast convection cells that slowly boil.
    float gran = fbm3(n * 26.0 + vec3(t, -t * 0.7, t * 0.4));
    // Supergranulation & faculae: broad, faint brightness variation.
    float sup = fbm3(n * 5.0 - vec3(t * 0.25, 0.0, t * 0.18));
    // A few small, dark sunspots with penumbrae (rare, never crater-like).
    float spotField = noise(n * 3.2 + vec3(7.1, 2.3, t * 0.05));
    float umbra = (1.0 - smoothstep(0.045, 0.085, spotField));
    float penumbra = (1.0 - smoothstep(0.07, 0.13, spotField)) - umbra;

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float mu = clamp(dot(normalize(vNormal), viewDir), 0.0, 1.0);
    // Quadratic limb darkening (u1 = 0.6, u2 = 0.2) with reddening toward the limb.
    float limb = 1.0 - 0.6 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
    vec3 core = mix(uColor, vec3(1.0), 0.35) * 1.45;
    vec3 edge = uColor * vec3(1.0, 0.78, 0.6) * 0.9;
    vec3 col = mix(edge, core, mu) * limb;
    col *= 0.93 + gran * 0.14 + (sup - 0.5) * 0.08;
    col *= 1.0 - umbra * 0.7 - penumbra * 0.3;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createStarVisual(cfg: StarConfig): StarVisualRig {
  const group = new THREE.Group();
  group.name = `STAR_${cfg.id}`;
  group.position.set(...cfg.position);

  const color = new THREE.Color(cfg.colorHex);
  const photosphereMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: color },
      uSpeed: { value: cfg.granulationSpeed },
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
  });

  const sphere = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius, 48, 32), photosphereMat);
  group.add(sphere);

  // Thin chromosphere rim (only at the very limb) — never an opaque shell.
  const coronaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: color },
      uIntensity: { value: cfg.coronaIntensity },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = 1.0 - abs(dot(normalize(vNormal), viewDir));
        float a = pow(rim, 7.0) * 0.55 * uIntensity;
        gl_FragColor = vec4(uColor * vec3(1.0, 0.7, 0.55) * 1.3 * a, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    depthWrite: false,
  });
  const chromosphere = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.025, 48, 32), coronaMat);
  // Corona: camera-facing exponential glow (soft, no hard edge).
  const glowMat = new THREE.SpriteMaterial({
    map: getCoronaTexture(),
    color: color.clone().lerp(new THREE.Color(1, 1, 1), 0.25),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: Math.min(1, 0.55 * cfg.coronaIntensity + 0.25),
  });
  const corona = new THREE.Sprite(glowMat);
  corona.scale.setScalar(cfg.radius * 5.2);
  const prominenceShell = chromosphere;
  group.add(chromosphere, corona);

  const light = new THREE.PointLight(color, STAR_LIGHT_INTENSITY, 0, 0); // compressed-scale policy: no in-system falloff
  group.add(light);

  return {
    group,
    photosphereMat,
    coronaMat,
    light,
    update(time: number) {
      photosphereMat.uniforms.uTime.value = time;
      coronaMat.uniforms.uTime.value = time;
      prominenceShell.rotation.y = time * 0.08;
      corona.material.rotation = time * 0.01;
    },
    dispose() {
      sphere.geometry.dispose();
      glowMat.dispose();
      prominenceShell.geometry.dispose();
      photosphereMat.dispose();
      coronaMat.dispose();
    },
  };
}

const PLANET_VERT = `
  varying vec3 vObjPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vObjPos = position;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PLANET_FRAG = `
${STARSILK_LIGHTING_GLSL}
  uniform float uSeed;
  uniform int uType; // 0=terrestrial,1=gas,2=rocky,3=cryo,4=volcanic,5=oceanic,6=inhabited
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform float uOcean;
  uniform float uIce;
  uniform float uScar;
  uniform float uTime;
  uniform vec3 uStarPos;
  uniform float uInhabited;
  uniform vec3 uAtmoColor;
  uniform sampler2D uMemTex;
  uniform float uMemHydro;
  uniform float uMemBio;

  varying vec3 vObjPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i+vec3(0,0,0)), hash(i+vec3(1,0,0)), f.x),
                   mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x),
                   mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 n = normalize(vObjPos);
    vec3 seedOff = vec3(mod(uSeed, 97.0) * 0.31, mod(uSeed, 53.0) * 0.19, 0.0);
    float lat = abs(n.y);
    float nVal = fbm(n * 3.4 + seedOff);
    float fine = fbm(n * 9.5 + seedOff * 2.0);

    vec3 albedo = mix(uPrimary, uSecondary, smoothstep(0.32, 0.74, nVal));
    float seaMask = 0.0;

    if (uType == 1) {
      float band = sin(n.y * 20.0 + nVal * 5.0 + uTime * 0.06) * 0.5 + 0.5;
      float eddy = fbm(vec3(n.x * 6.0, n.y * 14.0, n.z * 6.0 + uTime * 0.04));
      albedo = mix(uPrimary, uSecondary, band * 0.72 + eddy * 0.28);
    } else if (uType == 0 || uType == 5 || uType == 6) {
      seaMask = step(nVal, uOcean * 0.85);
      vec3 oceanCol = mix(vec3(0.03, 0.14, 0.32), vec3(0.08, 0.36, 0.56), fine);
      albedo = mix(albedo, oceanCol, seaMask);
    } else if (uType == 4) {
      float fissure = smoothstep(0.56, 0.72, fine);
      albedo = mix(uPrimary, vec3(1.0, 0.35, 0.06), fissure * 1.25);
    }

    // Polar ice caps
    float iceMask = smoothstep(1.0 - uIce * 0.85, 1.0 - uIce * 0.45, lat + (fine - 0.5) * 0.18);
    albedo = mix(albedo, vec3(0.88, 0.95, 1.0), clamp(iceMask, 0.0, 1.0));

    // Tectonic / Terraforming Scar overlay
    if (uScar > 0.01) {
      float crack = smoothstep(0.56 - uScar * 0.2, 0.72, fine) * uScar;
      albedo = mix(albedo, vec3(0.98, 0.2, 0.12), crack * 0.88);
    }

    // Planetary Memory: local marks sampled with THREE.SphereGeometry's UV convention.
    float memPhi = atan(n.z, -n.x);
    if (memPhi < 0.0) memPhi += 6.2831853;
    vec4 mem = texture2D(uMemTex, vec2(memPhi / 6.2831853, 0.5 + asin(clamp(n.y, -1.0, 1.0)) / 3.14159265));
    float recede = seaMask * smoothstep(1.0 - uMemHydro, 1.0, fine + mem.g * 0.5);
    albedo = mix(albedo, vec3(0.78, 0.74, 0.66), recede * 0.85);
    albedo = mix(albedo, vec3(dot(albedo, vec3(0.4, 0.4, 0.2))) * vec3(1.05, 0.92, 0.78), clamp(uMemBio + mem.a, 0.0, 1.0) * (1.0 - seaMask) * 0.7);
    albedo = mix(albedo, albedo * vec3(0.9, 1.05, 0.8), mem.b * 0.4);
    albedo *= 1.0 - mem.r * 0.5;

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    // Shared Light and Matter: every star, with analytic eclipses by moons/planets.
    vec3 starLight = ssStarDiffuse(vWorldPos, N);
    vec3 L = ssPrimaryStarDir(vWorldPos);
    float ndl = dot(N, L);
    float sunVis = uSsStarCount > 0 ? ssOcclusion(vWorldPos, uSsStarPos[0], uSsStarRadius[0]) : 1.0;
    vec3 lit = albedo * (starLight + uSsAmbient + uSsFlash + ssEmitterDiffuse(vWorldPos, N) + ssWaveLight(vWorldPos));

    // Ocean sun-glint (primary star, eclipse-aware)
    if (seaMask > 0.5 && ndl > 0.0) {
      vec3 H = normalize(L + V);
      float spec = pow(max(0.0, dot(N, H)), 46.0) * 0.65 * sunVis;
      lit += (uSsStarCount > 0 ? uSsStarColor[0] : vec3(1.0)) * spec;
    }

    // Twilight band (warm terminator), dimmed inside eclipse shadow
    float term = (1.0 - smoothstep(-0.02, 0.24, ndl)) * smoothstep(-0.26, 0.02, ndl);
    lit += mix(vec3(0.95, 0.38, 0.16), uAtmoColor, 0.35) * term * 0.22 * sunVis;

    // Night-side city lights for inhabited worlds (also switch on inside eclipse shadow)
    float darkness = max((1.0 - smoothstep(-0.25, 0.08, ndl)), 1.0 - sunVis);
    if (uInhabited > 0.5 && nVal > uOcean * 0.85) {
      float city = smoothstep(0.68, 0.78, fine) * darkness;
      lit += vec3(1.0, 0.78, 0.38) * city * 0.95 * (1.0 - uScar * 0.85);
    }

    // Fractures glow from their contact points (emissive, visible on the night side too).
    lit += vec3(1.0, 0.28, 0.08) * pow(mem.r, 1.4) * 1.4;
    gl_FragColor = vec4(lit, 1.0);
  }
`;

const CLOUD_FRAG = `
${STARSILK_LIGHTING_GLSL}
  uniform float uTime;
  uniform float uCoverage;
  uniform vec3 uStarPos;
  varying vec3 vObjPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i+vec3(0,0,0)), hash(i+vec3(1,0,0)), f.x),
                   mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x),
                   mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
  }

  void main() {
    vec3 p = normalize(vObjPos) * 4.2 + vec3(uTime * 0.025, 0.0, -uTime * 0.015);
    float n = noise(p) * 0.6 + noise(p * 2.3) * 0.4;
    float alpha = smoothstep(1.0 - uCoverage * 0.75, 0.92, n) * 0.65;
    if (alpha < 0.02) discard;

    vec3 N = normalize(vWorldNormal);
    vec3 light = ssStarDiffuse(vWorldPos, N) + uSsAmbient * 2.0 + uSsFlash + ssWaveLight(vWorldPos);
    gl_FragColor = vec4(vec3(0.92, 0.96, 1.0) * light, alpha);
  }
`;

function mapPlanetTypeInt(t: CelestialBodyConfig['planetType']): number {
  switch (t) {
    case 'terrestrial': return 0;
    case 'gas_giant': return 1;
    case 'rocky': return 2;
    case 'cryo_ice': return 3;
    case 'volcanic': return 4;
    case 'oceanic': return 5;
    case 'inhabited': return 6;
  }
}

export function createPlanetVisual(cfg: CelestialBodyConfig, rig: StellarLightRig = DEFAULT_RIG): PlanetVisualRig {
  const group = new THREE.Group();
  group.name = `BODY_${cfg.id}`;
  const memory = new PlanetaryMemory();
  group.rotation.z = THREE.MathUtils.degToRad(cfg.axialTiltDeg);

  const surfaceMat = new THREE.ShaderMaterial({
    uniforms: {
      uSeed: { value: cfg.seed },
      uType: { value: mapPlanetTypeInt(cfg.planetType) },
      uPrimary: { value: new THREE.Color(cfg.primaryColor) },
      uSecondary: { value: new THREE.Color(cfg.secondaryColor) },
      uOcean: { value: cfg.oceanCoverage },
      uIce: { value: cfg.iceCoverage },
      uScar: { value: cfg.scarLevel },
      uTime: { value: 0 },
      uStarPos: { value: new THREE.Vector3() },
      uInhabited: { value: cfg.inhabitedLights ? 1 : 0 },
      uAtmoColor: { value: new THREE.Color(cfg.atmosphereColor) },
      uMemTex: { value: memory.texture },
      uMemHydro: { value: 0 },
      uMemBio: { value: 0 },
      ...rig.uniforms,
    },
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_FRAG,
  });

  const surfaceMesh = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius, 48, 32), surfaceMat);
  group.add(surfaceMesh);

  let cloudMesh: THREE.Mesh | null = null;
  let cloudMat: THREE.ShaderMaterial | null = null;
  if (cfg.cloudCoverage > 0.02 && cfg.planetType !== 'gas_giant') {
    cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCoverage: { value: cfg.cloudCoverage },
        uStarPos: { value: new THREE.Vector3() },
        ...rig.uniforms,
      },
      vertexShader: PLANET_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
    });
    cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.024, 36, 24), cloudMat);
    group.add(cloudMesh);
  }

  // Atmospheres That Obey Their Star: single-scattering shell lit by the shared rig.
  let atmosphere: ScatteringAtmosphere | null = null;
  if (cfg.atmosphereDensity > 0.02) {
    atmosphere = createScatteringAtmosphere({
      planetRadius: cfg.radius,
      atmosphereRadius: cfg.radius * (cfg.planetType === 'gas_giant' ? 1.06 : 1.085),
      color: cfg.atmosphereColor,
      density: cfg.atmosphereDensity,
      haze: cfg.planetType === 'volcanic' ? 0.8 : cfg.planetType === 'gas_giant' ? 0.5 : 0.25,
      rig,
    });
    group.add(atmosphere.mesh);
  }
  const atmoMesh = atmosphere?.mesh ?? null;
  const atmoCenter = new THREE.Vector3();

  // The flat red scar ring is gone: it read as a Blood Ring, which canon reserves for
  // Fallenstar Prime alone. Scars now live on the surface itself (Planetary Memory).
  const scarMesh = new THREE.Mesh();
  scarMesh.visible = false;

  let currentCfg = { ...cfg };

  return {
    group,
    surfaceMesh,
    surfaceMat,
    cloudMesh,
    atmoMesh,
    scarMesh,
    memory,
    applyConfig(next: CelestialBodyConfig) {
      currentCfg = { ...next };
      group.rotation.z = THREE.MathUtils.degToRad(next.axialTiltDeg);
      surfaceMat.uniforms.uSeed.value = next.seed;
      surfaceMat.uniforms.uType.value = mapPlanetTypeInt(next.planetType);
      surfaceMat.uniforms.uPrimary.value.set(next.primaryColor);
      surfaceMat.uniforms.uSecondary.value.set(next.secondaryColor);
      surfaceMat.uniforms.uOcean.value = next.oceanCoverage;
      surfaceMat.uniforms.uIce.value = next.iceCoverage;
      surfaceMat.uniforms.uScar.value = next.scarLevel;
      surfaceMat.uniforms.uInhabited.value = next.inhabitedLights ? 1 : 0;
      surfaceMat.uniforms.uAtmoColor.value.set(next.atmosphereColor);
      atmosphere?.setDensity(next.atmosphereDensity);
      atmosphere?.setColor(next.atmosphereColor);
      if (cloudMat) cloudMat.uniforms.uCoverage.value = next.cloudCoverage;

    },
    update(dt: number, time: number, starPos: THREE.Vector3) {
      surfaceMat.uniforms.uTime.value = time;
      if (atmosphere) atmosphere.update(group.getWorldPosition(atmoCenter));
      memory.bake(time);
      surfaceMat.uniforms.uMemBio.value = Math.min(1, currentCfg.scarLevel * 0.6);
      surfaceMat.uniforms.uStarPos.value.copy(starPos);
      surfaceMesh.rotation.y += dt * currentCfg.rotationSpeed;
      if (cloudMesh && cloudMat) {
        cloudMat.uniforms.uTime.value = time;
        cloudMat.uniforms.uStarPos.value.copy(starPos);
        cloudMesh.rotation.y += dt * (currentCfg.rotationSpeed * 1.35);
      }
    },
    dispose() {
      surfaceMesh.geometry.dispose();
      surfaceMat.dispose();
      if (cloudMesh) {
        cloudMesh.geometry.dispose();
        (cloudMesh.material as THREE.Material).dispose();
      }
      atmosphere?.dispose();
      memory.texture.dispose();
    },
  };
}
