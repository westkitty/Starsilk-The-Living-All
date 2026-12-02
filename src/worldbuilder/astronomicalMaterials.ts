import * as THREE from 'three';
import { STAR_LIGHT_INTENSITY, STARSILK_LIGHTING_GLSL, StellarLightRig } from '../visual/lightRig';

/** Fallback rig for callers that do not supply one (tests, previews). */
const DEFAULT_RIG = new StellarLightRig();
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

  void main() {
    vec3 nPos = normalize(vObjPos) * 5.2;
    float t = uTime * uSpeed * 0.38;
    float g1 = noise(nPos + vec3(t, -t * 0.6, t * 0.3));
    float g2 = noise(nPos * 2.6 - vec3(t * 0.8, t * 0.4, 0.0));
    float g3 = noise(nPos * 5.4 + vec3(0.0, t * 1.1, -t * 0.5));
    float gran = g1 * 0.55 + g2 * 0.3 + g3 * 0.15;
    float spot = smoothstep(0.24, 0.13, g2);

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float limb = pow(max(0.04, dot(normalize(vNormal), viewDir)), 0.52);
    vec3 hot = uColor * (1.35 + gran * 0.72);
    vec3 col = mix(hot * 0.36, hot, limb) * (1.0 - spot * 0.62);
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

  const coronaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: color },
      uIntensity: { value: cfg.coronaIntensity },
    },
    vertexShader: `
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
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vObjPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vNormal), viewDir))), 2.5);
        float flare = 0.8 + 0.2 * sin(vObjPos.x * 1.3 + uTime * 1.4) * cos(vObjPos.y * 1.7 - uTime * 1.1);
        gl_FragColor = vec4(uColor * 1.55 * flare, rim * 0.72 * uIntensity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    depthWrite: false,
  });

  const corona = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.32, 36, 24), coronaMat);
  const prominenceShell = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.14, 32, 20), coronaMat);
  group.add(corona, prominenceShell);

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
    },
    dispose() {
      sphere.geometry.dispose();
      corona.geometry.dispose();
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
    float term = smoothstep(0.24, -0.02, ndl) * smoothstep(-0.26, 0.02, ndl);
    lit += mix(vec3(0.95, 0.38, 0.16), uAtmoColor, 0.35) * term * 0.22 * sunVis;

    // Night-side city lights for inhabited worlds (also switch on inside eclipse shadow)
    float darkness = max(smoothstep(0.08, -0.25, ndl), 1.0 - sunVis);
    if (uInhabited > 0.5 && nVal > uOcean * 0.85) {
      float city = smoothstep(0.68, 0.78, fine) * darkness;
      lit += vec3(1.0, 0.78, 0.38) * city * 0.95 * (1.0 - uScar * 0.85);
    }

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

  let atmoMesh: THREE.Mesh | null = null;
  if (cfg.atmosphereDensity > 0.02) {
    const aMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(cfg.atmosphereColor) },
        uDensity: { value: cfg.atmosphereDensity },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uDensity;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fres = pow(max(0.0, 1.0 - abs(dot(normalize(vNormal), viewDir))), 2.6);
          gl_FragColor = vec4(uColor * 1.2, fres * 0.78 * uDensity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
    });
    atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.085, 36, 24), aMat);
    group.add(atmoMesh);
  }

  const scarMesh = new THREE.Mesh(
    new THREE.RingGeometry(cfg.radius * 1.15, cfg.radius * 1.55, 48),
    new THREE.MeshBasicMaterial({
      color: 0x991b1b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: cfg.scarLevel > 0.5 ? (cfg.scarLevel - 0.5) * 0.7 : 0,
    }),
  );
  scarMesh.rotation.x = Math.PI / 2;
  surfaceMesh.add(scarMesh);

  let currentCfg = { ...cfg };

  return {
    group,
    surfaceMesh,
    surfaceMat,
    cloudMesh,
    atmoMesh,
    scarMesh,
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
      if (cloudMat) cloudMat.uniforms.uCoverage.value = next.cloudCoverage;
      (scarMesh.material as THREE.MeshBasicMaterial).opacity =
        next.scarLevel > 0.5 ? (next.scarLevel - 0.5) * 0.7 : 0;
    },
    update(dt: number, time: number, starPos: THREE.Vector3) {
      surfaceMat.uniforms.uTime.value = time;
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
      if (atmoMesh) {
        atmoMesh.geometry.dispose();
        (atmoMesh.material as THREE.Material).dispose();
      }
      scarMesh.geometry.dispose();
      (scarMesh.material as THREE.Material).dispose();
    },
  };
}
