import * as THREE from 'three';
import { createFiniteGuardPass } from '../visual/finiteGuard';
import { createLensingPass, projectLens, type ScreenLens } from '../visual/lensingPass';
import { createZodiacalBand } from '../visual/scaleAndDepth';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createCinematicGradePass } from './cinematicGradePass';
import { PLANET_RADIUS, RING_RADIUS, SEGMENT_COUNT } from '../sim/types';
import { StellarLightRig } from '../visual/lightRig';
import { PrimeCityLights, buildPrimeCities } from './primeCities';
import { getSoftGlowTexture } from '../visual/renderBudget';
import { PlanetaryMemory, createMemoryUniforms, injectPlanetaryMemory, memoryKindForEffect } from '../visual/planetaryMemory';
import { createScatteringAtmosphere, setAtmosphereQuality, type ScatteringAtmosphere } from '../visual/atmosphere';

/** Fallenstar Prime's natural sky before the invasion converts it. */
const PRIME_SKY = new THREE.Color(0.32, 0.6, 1.0);
const PRIME_CONVERTED_SKY = new THREE.Color(0.62, 0.95, 0.42);
import { CameraTrauma, SpatialEventBus, releaseTime, type SpatialEvent } from '../visual/eventBus';
import { EnvironmentField, setActiveEnvironmentField, type FieldSource } from '../visual/environmentField';
import { applyMaterialStandard, materialFamilyFor } from '../visual/materialStandard';
import { setDrakkenMaterialHook } from './drakkenMeshes';
import { getDraxisEntry } from '../draxis/draxisRegistry';
import { OrbitalConstructionEngine } from '../sim/engine';
import { CameraMode, computeCameraTargetPose } from './cameraState';
import {
  createMoonTextures,
  createNebulaBackdropTexture,
  createPlanetTextures,
  createRingTextures,
} from './textures';
import { BloodRingBuilder } from './ringBuilder';
import { ExtrusionSystem } from './extrusionSystem';
import { SystemScene } from './systemScene';
import { DrakkenStrainId, SystemBodyId } from '../sim/forceComposition';

export interface SceneSelectionCallbacks {
  onSelectSegment: (segmentIndex: number) => void;
  onSelectPacket: (packetId: number) => void;
  onSelectDrakken?: (strainId: DrakkenStrainId) => void;
  onSelectBody?: (bodyId: SystemBodyId) => void;
  onSelectSpacecraft?: (unitId: string) => void;
  onClearSelection?: () => void;
}

const SUN_DIR = new THREE.Vector3(48, 9, -18).normalize();

export class OrbitalScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  public readonly lightRig = new StellarLightRig();
  private primeCities!: PrimeCityLights;
  private lastCityTime = 0;
  private readonly lensingPass = createLensingPass();
  private primeAtmosphere!: ScatteringAtmosphere;
  /** Planetary Memory: Fallenstar Prime records where and how it was worked. */
  public readonly primeMemory = new PlanetaryMemory();
  private readonly primeMemoryUniforms = createMemoryUniforms(this.primeMemory);
  private readonly events = new SpatialEventBus();
  public readonly field = new EnvironmentField(303, 0.2, 0.04);
  private readonly trauma = new CameraTrauma(0.35, 0.012, 0.8);
  private lastActiveGroup: number | null = null;
  private lastAnchored = false;
  private envRebuiltAt = -Infinity;
  private readonly tmpMoonPos = new THREE.Vector3();
  private readonly bloomPass: UnrealBloomPass;
  private readonly cinematicGradePass: ShaderPass;
  private readonly starfieldMat!: THREE.ShaderMaterial;
  private readonly orbitalDust: THREE.Points;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;

  private readonly primeSystemGroup = new THREE.Group();
  private readonly planetGroup = new THREE.Group();
  private readonly planetMesh: THREE.Mesh;
  private readonly primeScarMat: THREE.MeshBasicMaterial;
  private readonly cloudShadowMesh: THREE.Mesh;
  private readonly stormMesh: THREE.Mesh;
  private readonly cirrusMesh: THREE.Mesh;
  private readonly lightningMat: THREE.ShaderMaterial;
  private readonly cityLightsMat: THREE.ShaderMaterial;
  private readonly frontAtmoMat: THREE.ShaderMaterial;
  private readonly backAtmoMat: THREE.ShaderMaterial;
  private readonly starLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly moonMesh: THREE.Mesh;
  private readonly ringBuilder: BloodRingBuilder;
  private readonly extrusionSystem: ExtrusionSystem;
  private readonly systemScene: SystemScene;

  private readonly ringShadowData = new Uint8Array(SEGMENT_COUNT * 4);
  private readonly ringShadowMaskTex: THREE.DataTexture;
  private readonly ringShadowUniforms: {
    uSunDir: { value: THREE.Vector3 };
    uPrimePos: { value: THREE.Vector3 };
    uRingMaskTex: { value: THREE.DataTexture };
    uRingRotation: { value: number };
    uRingRadius: { value: number };
    uRingHalfWidth: { value: number };
  };

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };

  private cameraMode: CameraMode = 'overview';
  private selectedSegmentIndex = 6;
  private followedPacketId: number | null = null;
  private trackedTarget:
    | { kind: 'drakken'; id: DrakkenStrainId }
    | { kind: 'body'; id: SystemBodyId }
    | { kind: 'spacecraft'; id: string }
    | null = null;
  private userOverrodeOrbit = false;
  private lastFocusPos: THREE.Vector3 | null = null;
  private readonly tmpFocus = new THREE.Vector3();
  private transitionAlpha = 1;

  private readonly desiredPos = new THREE.Vector3(8, 15, 46);
  private readonly desiredLookAt = new THREE.Vector3(0, 0, 0);
  private envRenderTarget: THREE.WebGLRenderTarget;

  private readonly callbacks: SceneSelectionCallbacks;

  constructor(container: HTMLElement, callbacks: SceneSelectionCallbacks) {
    this.callbacks = callbacks;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x020308);
    // Shared Light and Matter: The Unfallen Star at the origin drives eclipses, emitter light
    // and a reflection environment built from its real direction.
    this.lightRig.setStars([{ position: new THREE.Vector3(), color: new THREE.Color(0xfff1dc), radius: 18, intensity: 1.0 }]);
    this.envRenderTarget = this.lightRig.buildEnvironment(this.renderer, SUN_DIR.clone().multiplyScalar(-120))!;
    this.scene.environment = this.envRenderTarget.texture;
    setDrakkenMaterialHook((root, strainId) => {
      const entry = getDraxisEntry(strainId);
      const channels = applyMaterialStandard(root, materialFamilyFor(entry?.family, entry?.visualContract?.materials));
      this.lightRig.injectIntoTree(root);
      return channels;
    });

    const aspect = w / h;
    this.camera = new THREE.PerspectiveCamera(44, aspect, 0.05, 3200);
    this.camera.position.set(0, 245, 460);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 1400;
    // Navigation: zoom toward whatever is under the cursor, and any drag hands control to the
    // user in every camera mode (the director no longer pulls the camera back).
    this.controls.zoomToCursor = true;
    this.controls.zoomSpeed = 1.2;
    this.controls.rotateSpeed = 0.9;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('start', () => {
      this.userOverrodeOrbit = true;
    });

    // Post-processing: Restrained HDR Bloom + Filmic Observatory Grade + OutputPass
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(createFiniteGuardPass());
    this.composer.addPass(this.lensingPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.56, 0.85);
    this.composer.addPass(this.bloomPass);
    this.cinematicGradePass = createCinematicGradePass();
    this.composer.addPass(this.cinematicGradePass);
    this.composer.addPass(new OutputPass());

    // Lighting: Crisp solar key light tracking Fallenstar Prime's orbit around The Unfallen Star
    this.starLight = new THREE.DirectionalLight(0xfff6ea, 3.0);
    this.starLight.position.copy(SUN_DIR).multiplyScalar(52);
    this.starLight.castShadow = true;
    this.starLight.shadow.mapSize.set(2048, 2048);
    this.starLight.shadow.camera.near = 10;
    this.starLight.shadow.camera.far = 100;
    const d = 24;
    this.starLight.shadow.camera.left = -d;
    this.starLight.shadow.camera.right = d;
    this.starLight.shadow.camera.top = d;
    this.starLight.shadow.camera.bottom = -d;
    this.starLight.shadow.bias = -0.0005;
    this.starLight.shadow.normalBias = 0.04;
    this.scene.add(this.starLight);
    this.scene.add(this.starLight.target);

    const hemiLight = new THREE.HemisphereLight(0x88b4e8, 0x160e1c, 0.09);
    this.scene.add(hemiLight);

    this.rimLight = new THREE.DirectionalLight(0x6394e6, 0.42);
    this.rimLight.position.copy(SUN_DIR).multiplyScalar(-45);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);

    const ambient = new THREE.AmbientLight(0x0c1018, 0.025);
    this.scene.add(ambient);

    // Subtle Milky Way sky dome & scintillating starfield
    const skyGeo = new THREE.SphereGeometry(1600, 32, 24);
    const skyMat = new THREE.MeshBasicMaterial({
      map: createNebulaBackdropTexture(),
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));
    const starfield = this.createStarfield();
    this.starfieldMat = starfield.material as THREE.ShaderMaterial;
    this.scene.add(starfield);
    this.orbitalDust = this.createOrbitalDustField();
    this.primeSystemGroup.add(this.orbitalDust);
    this.scene.add(this.primeSystemGroup);

    // Live analytical Blood Ring filtered-light shadow mask
    this.ringShadowMaskTex = new THREE.DataTexture(
      this.ringShadowData,
      SEGMENT_COUNT,
      1,
      THREE.RGBAFormat,
    );
    this.ringShadowMaskTex.magFilter = THREE.LinearFilter;
    this.ringShadowMaskTex.minFilter = THREE.LinearFilter;
    this.ringShadowMaskTex.wrapS = THREE.RepeatWrapping;
    this.ringShadowMaskTex.needsUpdate = true;

    this.ringShadowUniforms = {
      uSunDir: { value: SUN_DIR.clone() },
      uPrimePos: { value: new THREE.Vector3(0, 0, 0) },
      uRingMaskTex: { value: this.ringShadowMaskTex },
      uRingRotation: { value: 0 },
      uRingRadius: { value: RING_RADIUS },
      uRingHalfWidth: { value: 0.9 },
    };

    const applyRingShadowHook = (mat: THREE.MeshStandardMaterial, cacheKey: string) => {
      mat.customProgramCacheKey = () => `${cacheKey}-heliocentric`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uSunDir = this.ringShadowUniforms.uSunDir;
        shader.uniforms.uPrimePos = this.ringShadowUniforms.uPrimePos;
        shader.uniforms.uRingMaskTex = this.ringShadowUniforms.uRingMaskTex;
        shader.uniforms.uRingRotation = this.ringShadowUniforms.uRingRotation;
        shader.uniforms.uRingRadius = this.ringShadowUniforms.uRingRadius;
        shader.uniforms.uRingHalfWidth = this.ringShadowUniforms.uRingHalfWidth;

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             varying vec3 vRingShadowWorldPos;`,
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
             vRingShadowWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform vec3 uSunDir;
             uniform vec3 uPrimePos;
             uniform sampler2D uRingMaskTex;
             uniform float uRingRotation;
             uniform float uRingRadius;
             uniform float uRingHalfWidth;
             varying vec3 vRingShadowWorldPos;`,
          )
          .replace(
            '#include <opaque_fragment>',
            `#include <opaque_fragment>
             vec3 rsSun = normalize(uSunDir);
             vec3 rsRelPos = vRingShadowWorldPos - uPrimePos;
             vec2 rsP = rsRelPos.xz;
             vec2 rsD = rsSun.xz;
             float rsA = dot(rsD, rsD);
             float rsB = 2.0 * dot(rsP, rsD);
             float rsC = dot(rsP, rsP) - uRingRadius * uRingRadius;
             float rsDisc = rsB * rsB - 4.0 * rsA * rsC;
             if (rsA > 0.0001 && rsDisc > 0.0) {
               float rsSq = sqrt(rsDisc);
               float t1 = (-rsB - rsSq) / (2.0 * rsA);
               float t2 = (-rsB + rsSq) / (2.0 * rsA);
               float shadowAccum = 0.0;
               for (int k = 0; k < 2; k++) {
                 float t = (k == 0) ? t1 : t2;
                 if (t > 0.0) {
                   vec3 hitPt = rsRelPos + rsSun * t;
                   float wallMask = 1.0 - smoothstep(0.75, 1.08, abs(hitPt.y));
                   if (wallMask > 0.01) {
                     float localAng = atan(hitPt.z, hitPt.x) + uRingRotation;
                     float segU = fract(localAng / 6.28318530718);
                     float segCover = texture2D(uRingMaskTex, vec2(segU, 0.5)).r;
                     shadowAccum = max(shadowAccum, wallMask * segCover);
                   }
                 }
               }
               if (shadowAccum > 0.005) {
                 gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.32, 0.06, 0.09), clamp(shadowAccum, 0.0, 1.0));
               }
             }`,
          );
      };
    };

    // Fallenstar Prime (Living vibrant world with Sobel normal relief + ocean glint + ring shadow)
    const planetTextures = createPlanetTextures();
    const planetGeo = new THREE.SphereGeometry(PLANET_RADIUS, 64, 48);
    const planetMat = new THREE.MeshStandardMaterial({
      map: planetTextures.albedoMap,
      roughnessMap: planetTextures.roughnessMap,
      bumpMap: planetTextures.bumpMap,
      bumpScale: 0.08,
      normalMap: planetTextures.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.08,
    });
    applyRingShadowHook(planetMat, 'planet-ring-shadow-v2');
    this.lightRig.injectInto(planetMat);
    injectPlanetaryMemory(planetMat, this.primeMemoryUniforms);
    this.planetMesh = new THREE.Mesh(planetGeo, planetMat);
    this.planetMesh.castShadow = true;
    this.planetMesh.receiveShadow = true;
    this.planetGroup.add(this.planetMesh);

    // Persistent rotating tectonic fissure scars locked to Fallenstar Prime's crust
    this.primeScarMat = new THREE.MeshBasicMaterial({
      color: 0xff5420,
      transparent: true,
      opacity: 0.0,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const primeScarMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(PLANET_RADIUS + 0.018, 3), this.primeScarMat);
    // (The wireframe scar shell drew red asterisks at its vertices; fractures now live in
    // Planetary Memory on the surface itself.)
    void primeScarMesh;

    // Night-side extinguishing city lights shell
    const cityGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.025, 64, 48);
    this.cityLightsMat = new THREE.ShaderMaterial({
      uniforms: {
        uCityMap: { value: planetTextures.cityLightsMap },
        uSunDir: { value: SUN_DIR.clone() },
        uSurvivalRatio: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uCityMap;
        uniform vec3 uSunDir;
        uniform float uSurvivalRatio;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vec4 city = texture2D(uCityMap, vUv);
          if (city.a < 0.01) discard;
          float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
          float nightMask = (1.0 - smoothstep(-0.24, 0.08, ndotl));
          float extinguishEdge = 1.0 - uSurvivalRatio;
          float alive = smoothstep(extinguishEdge - 0.08, extinguishEdge + 0.08, city.a) * smoothstep(0.0, 0.08, uSurvivalRatio);
          vec3 col = city.rgb * nightMask * alive * 2.1;
          if (length(col) < 0.005) discard;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    void cityGeo;
    // Prime's cities as real places: sprawl decals that go dark one by one (see primeCities.ts).
    const caldera = new THREE.Vector3(Math.cos(-0.14), 0, Math.sin(-0.14));
    this.primeCities = new PrimeCityLights(buildPrimeCities(planetTextures.citySites, 2048, 1024, caldera), PLANET_RADIUS);
    this.planetGroup.add(this.primeCities.mesh);

    // Cloud drop-shadow layer underneath the storm deck
    const cloudShadowGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.035, 48, 36);
    const cloudShadowMat = new THREE.MeshBasicMaterial({
      color: 0x03050a,
      alphaMap: planetTextures.stormMap,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.cloudShadowMesh = new THREE.Mesh(cloudShadowGeo, cloudShadowMat);
    this.cloudShadowMesh.rotation.y = -0.022;
    this.planetGroup.add(this.cloudShadowMesh);

    // Main storm & cyclone cloud deck with Sobel cloud normal relief & ring shadow
    const stormGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.14, 48, 36);
    const stormMat = new THREE.MeshStandardMaterial({
      map: planetTextures.stormMap,
      normalMap: planetTextures.cloudNormalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      transparent: true,
      opacity: 0.92,
      roughness: 0.88,
      envMapIntensity: 0.0,
      depthWrite: false,
    });
    applyRingShadowHook(stormMat, 'storm-ring-shadow-v2');
    this.stormMesh = new THREE.Mesh(stormGeo, stormMat);
    this.planetGroup.add(this.stormMesh);

    // Night & terminator storm lightning layer
    const lightningGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.16, 48, 36);
    this.lightningMat = new THREE.ShaderMaterial({
      uniforms: {
        uStormMap: { value: planetTextures.stormMap },
        uSunDir: { value: SUN_DIR.clone() },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uStormMap;
        uniform vec3 uSunDir;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        void main() {
          float cloud = texture2D(uStormMap, vUv).a;
          if (cloud < 0.62) discard;
          float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
          float nightSide = (1.0 - smoothstep(-0.25, 0.12, ndotl));
          if (nightSide < 0.05) discard;
          vec2 cell = floor(vUv * vec2(36.0, 18.0));
          float bucket = floor(uTime * 4.5);
          float rnd = hash21(cell + bucket * 7.13);
          float flash = step(0.986, rnd) * pow(1.0 - fract(uTime * 4.5), 2.5);
          float radial = 1.0 - smoothstep(0.0, 0.55, length(fract(vUv * vec2(36.0, 18.0)) - 0.5));
          vec3 col = vec3(0.75, 0.88, 1.0) * flash * radial * nightSide * cloud * 2.4;
          if (length(col) < 0.01) discard;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.planetGroup.add(new THREE.Mesh(lightningGeo, this.lightningMat));

    // High-altitude wispy cirrus layer for 3D parallax
    const cirrusGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.25, 48, 36);
    const cirrusMat = new THREE.MeshStandardMaterial({
      map: planetTextures.cirrusMap,
      transparent: true,
      opacity: 0.65,
      roughness: 0.9,
      envMapIntensity: 0.0,
      depthWrite: false,
    });
    this.cirrusMesh = new THREE.Mesh(cirrusGeo, cirrusMat);
    this.planetGroup.add(this.cirrusMesh);

    // FrontSide Rayleigh + Terminator scattering shell
    const frontAtmoGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.26, 48, 36);
    this.frontAtmoMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: SUN_DIR.clone() },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          float ndotv = max(0.0, dot(normalize(vWorldNormal), normalize(vViewDir)));
          float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
          float limb = pow(1.0 - ndotv, 3.2);
          float daySide = smoothstep(-0.2, 0.5, ndotl);
          float terminator = exp(-pow((ndotl + 0.02) * 5.2, 2.0));
          vec3 rayleigh = vec3(0.32, 0.64, 1.0) * limb * daySide * 0.72;
          vec3 sunset = vec3(0.95, 0.44, 0.24) * terminator * (0.16 + 0.48 * limb);
          vec3 col = rayleigh + sunset;
          float alpha = clamp(length(col), 0.0, 0.85);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    // Replaced by the shared single-scattering atmosphere (Visual Proposal #3); kept unattached
    // so legacy uniform updates stay harmless.
    frontAtmoGeo.dispose();

    // Outer BackSide atmospheric limb halo (strictly on sunlit limb, no cartoon blue night outline)
    const atmoGeo = new THREE.SphereGeometry(PLANET_RADIUS + 0.34, 48, 36);
    this.backAtmoMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: SUN_DIR.clone() },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        varying vec3 vWorldNormal;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(1.0 - max(0.0, dot(normalize(vWorldNormal), normalize(vViewDir))), 4.5);
          float daySide = smoothstep(-0.12, 0.45, dot(normalize(vWorldNormal), normalize(uSunDir)));
          vec3 skyCol = vec3(0.32, 0.62, 0.96);
          float alpha = fresnel * daySide * 0.72;
          gl_FragColor = vec4(skyCol * alpha, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
    });
    atmoGeo.dispose();
    this.primeAtmosphere = createScatteringAtmosphere({
      planetRadius: PLANET_RADIUS,
      atmosphereRadius: PLANET_RADIUS + 0.34,
      color: PRIME_SKY,
      density: 1.0,
      haze: 0.2,
      rig: this.lightRig,
    });
    this.primeSystemGroup.add(this.primeAtmosphere.mesh);

    this.primeSystemGroup.add(this.planetGroup);

    // Distant Orbiting Moon
    const moonTextures = createMoonTextures();
    const moonGeo = new THREE.SphereGeometry(2.1, 36, 28);
    const moonMat = new THREE.MeshStandardMaterial({
      map: moonTextures.albedoMap,
      bumpMap: moonTextures.bumpMap,
      bumpScale: 0.06,
      normalMap: moonTextures.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.0,
    });
    this.lightRig.injectInto(moonMat);
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMesh.castShadow = true;
    this.moonMesh.receiveShadow = true;
    this.primeSystemGroup.add(this.moonMesh);

    // Ring Builder & Extrusion System
    const ringTextures = createRingTextures();
    this.ringBuilder = new BloodRingBuilder(ringTextures, SUN_DIR);
    this.primeSystemGroup.add(this.ringBuilder.group);

    this.extrusionSystem = new ExtrusionSystem();
    this.primeSystemGroup.add(this.extrusionSystem.planetAnchorGroup);
    this.primeSystemGroup.add(this.extrusionSystem.worldGroup);

    this.systemScene = new SystemScene();
    this.scene.add(this.systemScene.group);
    this.systemScene.attachAtmospheres(this.lightRig);
    // Real Distance: the system's dust plane catches forward-scattered starlight.
    this.scene.add(createZodiacalBand(340, this.lightRig, this.field));

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.addEventListener('dblclick', this.onDoubleClick);
    window.addEventListener('resize', this.onResize);
  }

  private createStarfield(): THREE.Points {
    const count = 4800;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    let s = 424242;
    const next = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const u = next();
      const v = next();
      const theta = u * 2 * Math.PI;
      const bandBias = i < count * 0.4 ? (v - 0.5) * 0.42 : Math.acos(2 * v - 1) - Math.PI / 2;
      const phi = Math.PI / 2 + bandBias;
      const rad = 650 + next() * 700;

      positions[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = rad * Math.cos(phi);
      positions[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);

      const mag = Math.pow(next(), 1.9);
      const b = 0.62 + mag * 0.88;
      sizes[i] = 1.8 + mag * 3.8;
      phases[i] = next() * Math.PI * 2;

      const tint = next();
      if (tint < 0.25) {
        colors[i * 3] = b * 0.82;
        colors[i * 3 + 1] = b * 0.92;
        colors[i * 3 + 2] = b;
      } else if (tint < 0.55) {
        colors[i * 3] = b;
        colors[i * 3 + 1] = b * 0.88;
        colors[i * 3 + 2] = b * 0.7;
      } else {
        colors[i * 3] = b;
        colors[i * 3 + 1] = b;
        colors[i * 3 + 2] = b;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const pixelRatio = this.renderer.getPixelRatio();
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: pixelRatio },
        uTime: { value: 0 },
      },
      vertexShader: `
        uniform float uPixelRatio;
        uniform float uTime;
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 color;
        varying vec3 vColor;
        void main() {
          float twinkle = 0.88 + 0.12 * sin(uTime * 1.15 + aPhase);
          vColor = color * twinkle;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          float rawSize = aSize * uPixelRatio * (540.0 / max(220.0, -mvPos.z));
          gl_PointSize = clamp(rawSize, 1.5 * uPixelRatio, 7.5 * uPixelRatio);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 3.6);
          float halo = (1.0 - d) * 0.52;
          float alpha = clamp(core + halo, 0.0, 1.0);
          gl_FragColor = vec4(vColor * alpha, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  private createOrbitalDustField(): THREE.Points {
    let seed = 918273;
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const count = 420;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = next() * Math.PI * 2;
      const r = 13.5 + next() * 24.0;
      const y = (next() - 0.5) * 6.5;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * r;
      const warm = next();
      colors[i * 3] = 0.55 + warm * 0.35;
      colors[i * 3 + 1] = 0.45 + warm * 0.25;
      colors[i * 3 + 2] = 0.65 - warm * 0.25;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      map: getSoftGlowTexture(), // soft round dust instead of hard squares
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.userOverrodeOrbit = false;
    this.transitionAlpha = 0;
  }

  public setSelectedSegmentIndex(index: number): void {
    this.selectedSegmentIndex = index;
    if (this.cameraMode === 'inspect_arc' || this.cameraMode === 'sectional') {
      this.transitionAlpha = 0;
    }
  }

  public setFollowedPacketId(packetId: number | null): void {
    this.followedPacketId = packetId;
  }

  public setTrackedTarget(
    target:
      | { kind: 'drakken'; id: DrakkenStrainId }
      | { kind: 'body'; id: SystemBodyId }
      | { kind: 'spacecraft'; id: string }
      | null,
  ): void {
    this.trackedTarget = target;
    if (target) {
      this.cameraMode = 'track_drakken';
      this.userOverrodeOrbit = false;
      this.transitionAlpha = 0;
    }
  }

  public releaseFocus(): void {
    this.trackedTarget = null;
    this.followedPacketId = null;
    this.userOverrodeOrbit = true;
    this.transitionAlpha = 1;
    this.controls.enabled = true;
  }

  /** Position and radius of whatever the camera is focused on (null in free system view). */
  private resolveFocus(engine: OrbitalConstructionEngine): { pos: THREE.Vector3; radius: number } | null {
    const t = this.trackedTarget;
    if (t?.kind === 'drakken') {
      const u = engine.campaign.units.find((x) => x.id === t.id);
      if (!u) return null;
      const h = this.systemScene.getDrakkenWorldPosition(t.id, this.tmpFocus);
      return { pos: h ?? this.tmpFocus.set(u.position.x, u.position.y, u.position.z), radius: 1.2 };
    }
    if (t?.kind === 'spacecraft') {
      const sc = engine.campaign.fleet.find((x) => x.id === t.id);
      return sc ? { pos: this.tmpFocus.set(sc.position.x, sc.position.y, sc.position.z), radius: 0.8 } : null;
    }
    if (t?.kind === 'body') {
      const b = engine.campaign.bodies[t.id];
      return b ? { pos: this.tmpFocus.set(b.position.x, b.position.y, b.position.z), radius: b.radius } : null;
    }
    if (this.cameraMode === 'system') return null;
    // Every Prime-centred mode follows Fallenstar Prime.
    return { pos: this.tmpFocus.copy(this.tmpPrimePos), radius: PLANET_RADIUS };
  }

  /**
   * Free orbit around a moving focus: once the user has taken control, the camera and pivot
   * ride along with the focused body as it travels, so rotating and zooming stay anchored to
   * it. The minimum distance follows the body's radius so you can skim the surface.
   */
  private followFocus(engine: OrbitalConstructionEngine): void {
    const focus = this.resolveFocus(engine);
    if (!focus) {
      this.lastFocusPos = null;
      this.controls.minDistance = 0.6;
      return;
    }
    if (this.userOverrodeOrbit && this.lastFocusPos) {
      const delta = focus.pos.clone().sub(this.lastFocusPos);
      if (delta.lengthSq() < 400) {
        this.camera.position.add(delta);
        this.controls.target.add(delta);
      }
    }
    this.lastFocusPos = (this.lastFocusPos ?? new THREE.Vector3()).copy(focus.pos);
    const nearSurface = this.controls.target.distanceTo(focus.pos) < focus.radius * 0.5;
    this.controls.minDistance = this.userOverrodeOrbit && nearSurface ? focus.radius * 1.015 + 0.15 : 0.6;
  }

  /** Double-click: fly to and focus a body / Drakken / craft; on empty space, release. */
  private onDoubleClick = (e: MouseEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const sysHits = this.raycaster.intersectObjects(this.systemScene.getRaycastTargets(), false);
    if (sysHits.length > 0) {
      const ud = sysHits[0].object.userData;
      if (ud?.kind === 'drakken' && ud.strainId) this.focusOn({ kind: 'drakken', id: ud.strainId as DrakkenStrainId });
      else if (ud?.kind === 'spacecraft' && ud.unitId) this.focusOn({ kind: 'spacecraft', id: ud.unitId as string });
      else if (ud?.kind === 'body' && ud.bodyId) this.focusOn({ kind: 'body', id: ud.bodyId as SystemBodyId });
      return;
    }
    if (this.raycaster.intersectObject(this.planetMesh, false).length > 0) {
      this.trackedTarget = null;
      this.setCameraMode('overview');
      return;
    }
    // Empty space: stop following, stay exactly where we are.
    this.trackedTarget = null;
    this.cameraMode = 'system';
    this.userOverrodeOrbit = true;
    this.lastFocusPos = null;
  };

  /** Smoothly flies to a target, then hands orbit control back to the user around it. */
  public focusOn(target: { kind: 'drakken'; id: DrakkenStrainId } | { kind: 'body'; id: SystemBodyId } | { kind: 'spacecraft'; id: string }): void {
    this.setTrackedTarget(target);
  }

  public isFreeExplore(): boolean {
    return this.userOverrodeOrbit && this.trackedTarget === null;
  }

  public async swapDrakkenAsset(strainId: DrakkenStrainId, assetId: string): Promise<void> {
    await this.systemScene.swapDrakkenAsset(strainId, assetId);
  }

  /** Occluders (Prime, its moon), active Drakken emitters, and a throttled reflection rebuild. */
  private syncLightRig(engine: OrbitalConstructionEngine): void {
    this.moonMesh.getWorldPosition(this.tmpMoonPos);
    this.lightRig.setOccluders([
      { center: this.tmpPrimePos.clone(), radius: PLANET_RADIUS },
      { center: this.tmpMoonPos.clone(), radius: 2.1 },
    ]);
    this.systemScene.submitLightEmitters(this.lightRig, engine.campaign);
    this.lightRig.commitEmitters();
    const now = performance.now();
    if (now - this.envRebuiltAt > 2000) {
      this.envRebuiltAt = now;
      const rt = this.lightRig.buildEnvironment(this.renderer, this.tmpPrimePos, this.envRenderTarget);
      if (rt) {
        this.envRenderTarget.dispose();
        this.envRenderTarget = rt;
        this.scene.environment = rt.texture;
      }
    }
  }

  /** Working Drakken leave persistent marks exactly where they touch Prime. */
  private recordPrimeMemory(engine: OrbitalConstructionEngine, dt: number): void {
    if (dt > 0) {
      this.planetMesh.updateMatrixWorld();
      for (const unit of engine.campaign.units) {
        if (unit.targetBodyId !== 'fallenstar_prime') continue;
        if (unit.activityState !== 'active' && unit.activityState !== 'transferring') continue;
        // Deposit where the creature actually stands (landed pose), not its sim path.
        const world = this.systemScene.getDrakkenWorldPosition(unit.id, new THREE.Vector3())
          ?? new THREE.Vector3(unit.position.x, unit.position.y, unit.position.z);
        const local = this.planetMesh.worldToLocal(world);
        if (local.lengthSq() < 1e-6) continue;
        const { lat, lon } = PlanetaryMemory.toLatLon(local);
        const kind = memoryKindForEffect(getDraxisEntry(unit.id)?.effectProfile?.kind);
        this.primeMemory.deposit(lat, lon, kind, dt * 0.05, kind === 'fracture' ? 0.3 : 0.45);
      }
    }
    // Each work site keeps the mark of the strain that worked it (lava vent, crater, drained basin…).
    for (const td of this.systemScene.consumeTouchdowns()) {
      if (td.bodyId !== 'fallenstar_prime') continue;
      const local = this.planetMesh.worldToLocal(td.ground.clone());
      if (local.lengthSq() < 1e-6) continue;
      const { lat, lon } = PlanetaryMemory.toLatLon(local);
      const kind = memoryKindForEffect(getDraxisEntry(td.strainId)?.effectProfile?.kind);
      this.primeMemory.deposit(lat, lon, kind, 0.85, 0.12 + td.size * 0.035);
    }
    this.primeMemory.bake(engine.timeElapsed);
  }

  /** Canon happenings published on the shared event bus (Cause & Consequence). */
  private stepEvents(engine: OrbitalConstructionEngine, dt: number): void {
    const group = engine.campaign.activeGroup;
    if (group !== this.lastActiveGroup) {
      if (this.lastActiveGroup !== null && group > this.lastActiveGroup) {
        // A new invasion wave announces itself from deep space beyond Prime.
        this.events.publish({
          type: 'group_arrival',
          origin: this.tmpPrimePos.clone().addScaledVector(this.tmpSunDir, -38),
          energy: 0.45,
          radius: 14,
          propagationSpeed: 26,
          color: '#9fc4ff',
        });
      }
      this.lastActiveGroup = group;
    }
    const anchored = engine.isRingthroatAnchored();
    if (anchored && !this.lastAnchored) {
      this.events.publish({
        type: 'ring_anchor',
        origin: this.tmpPrimePos.clone(),
        energy: 0.7,
        radius: PLANET_RADIUS * 2.2,
        propagationSpeed: 14,
        color: '#ff3b45',
      });
      // The anchor tears a deep fracture into the crust beneath Ringthroat.
      const rt = engine.campaign.units.find((u) => u.id === '029_ringthroat');
      if (rt) {
        const local = this.planetMesh.worldToLocal(new THREE.Vector3(rt.position.x, rt.position.y, rt.position.z));
        const { lat, lon } = PlanetaryMemory.toLatLon(local);
        this.primeMemory.deposit(lat, lon, 'fracture', 1.2, 0.45);
      }
    }
    this.lastAnchored = anchored;
    // Settlements taken out by Nullthorn: the strike flash reaches near bodies before far ones.
    for (const origin of this.systemScene.consumeSettlementStrikes()) {
      this.events.publish({ type: 'impact', origin, energy: 0.6, radius: 9, propagationSpeed: 30, color: '#ffb070' });
    }

    this.events.step(dt);
    this.trauma.step(dt);
    // The Flux Field: stellar outflow, Prime's well, working vortex Drakken, event fronts.
    const sources: FieldSource[] = [
      { kind: 'outflow', position: new THREE.Vector3(), strength: 1.4, radius: 30 },
      { kind: 'well', position: this.tmpPrimePos.clone(), strength: 0.5, radius: PLANET_RADIUS * 3 },
      ...this.systemScene.collectVortexSources(engine.campaign),
    ];
    this.field.setTime(engine.timeElapsed);
    this.field.setSourcesWithEvents(sources, this.events);
    setActiveEnvironmentField(this.field);
    let lead: SpatialEvent | null = null;
    let leadStrength = 0;
    const now = this.events.now();
    for (const e of this.events.active()) {
      this.trauma.atLeast(this.events.intensityAt(e, this.camera.position) * 0.45);
      const since = now - e.t0 - releaseTime(e.envelope);
      if (since < 0) continue;
      const strength = e.energy * Math.exp(-since / Math.max(0.3, e.envelope.aftermath * 0.35));
      if (strength > leadStrength) {
        lead = e;
        leadStrength = strength;
      }
    }
    if (lead) this.lightRig.setWave(lead.origin, this.events.frontRadius(lead), lead.radius * 0.4, lead.color, leadStrength * 0.6);
    else this.lightRig.setWave(this.tmpPrimePos, 0, 0, 0x000000, 0);
  }

  public getEventBus(): SpatialEventBus {
    return this.events;
  }

  /** Clears campaign-history visuals when the canon campaign restarts. */
  public resetCampaignVisuals(): void {
    this.primeMemory.clear();
    this.events.reset();
    this.lastActiveGroup = null;
    this.lastAnchored = false;
    this.primeCities.reset();
    this.lastCityTime = 0;
    this.systemScene.resetCampaignVisuals();
  }

  /** Quality tier → local emitter budget. */
  public setLightQuality(presetId: string): void {
    this.lightRig.setQuality(presetId);
    setAtmosphereQuality(presetId);
  }

  /** Perf/visual triage: show or hide every object with the given name. Returns the count. */
  public setNamedVisible(name: string, visible: boolean): number {
    let n = 0;
    this.scene.traverse((o) => {
      if (o.name === name) {
        o.visible = visible;
        n++;
      }
    });
    return n;
  }

  /** Visible renderable objects grouped by top-level scene child (perf triage). */
  public getDrawBreakdown(maxDepth = 2): Record<string, number> {
    const out: Record<string, number> = {};
    const visit = (o: THREE.Object3D, bucket: string, depth: number): void => {
      if (!o.visible) return;
      const label = depth <= maxDepth ? `${bucket}/${o.name || o.type}` : bucket;
      if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) {
        const key = (o.userData?.kind as string | undefined) ?? label;
        out[key] = (out[key] ?? 0) + 1;
      }
      for (const c of o.children) visit(c, label, depth + 1);
    };
    for (const top of this.scene.children) visit(top, 'scene', 1);
    return out;
  }

  public getRenderMetrics(): {
    drawCalls: number;
    triangles: number;
    drakkenAssets: Record<string, { activeAssetId: string; loadingState: string }>;
  } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      drakkenAssets: this.systemScene.getDrakkenAssetStates(),
    };
  }

  private readonly tmpPrimePos = new THREE.Vector3();
  private readonly tmpSunDir = new THREE.Vector3();

  public update(engine: OrbitalConstructionEngine, realDeltaSeconds: number): void {
    // Count draw calls for the whole frame (bloom/grade passes included), not just the last pass.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    // Position Fallenstar Prime & its orbital system along its orbit around The Unfallen Star (0,0,0)
    const primePos = engine.campaign.bodies.fallenstar_prime.position;
    this.tmpPrimePos.set(primePos.x, primePos.y, primePos.z);
    this.primeSystemGroup.position.copy(this.tmpPrimePos);
    this.syncLightRig(engine);
    this.primeAtmosphere.update(this.tmpPrimePos);
    {
      // The invasion converts Prime's air: hue drifts toward a toxic green and haze thickens.
      const conv = engine.campaign.bodies.fallenstar_prime.atmosphereConverted;
      this.primeAtmosphere.setColor(PRIME_SKY.clone().lerp(PRIME_CONVERTED_SKY, conv));
      this.primeAtmosphere.setHaze(0.2 + conv * 0.9);
      const prime = engine.campaign.bodies.fallenstar_prime;
      this.primeMemoryUniforms.uMemHydro.value = prime.hydrologicalShift;
      this.primeMemoryUniforms.uMemBio.value = prime.biosphereHarvestedRatio;
      this.primeMemoryUniforms.uMemConv.value = conv;
      this.recordPrimeMemory(engine, realDeltaSeconds);
    }

    // Compute dynamic vector from Fallenstar Prime toward The Unfallen Star (0,0,0)
    this.tmpSunDir.set(-primePos.x, -primePos.y, -primePos.z);
    if (this.tmpSunDir.lengthSq() < 1e-6) {
      this.tmpSunDir.copy(SUN_DIR);
    } else {
      this.tmpSunDir.normalize();
    }

    this.starLight.position.copy(this.tmpPrimePos).addScaledVector(this.tmpSunDir, 52);
    this.starLight.target.position.copy(this.tmpPrimePos);
    this.rimLight.position.copy(this.tmpPrimePos).addScaledVector(this.tmpSunDir, -45);
    this.rimLight.target.position.copy(this.tmpPrimePos);

    this.ringShadowUniforms.uSunDir.value.copy(this.tmpSunDir);
    this.ringShadowUniforms.uPrimePos.value.copy(this.tmpPrimePos);
    this.cityLightsMat.uniforms.uSunDir.value.copy(this.tmpSunDir);
    this.lightningMat.uniforms.uSunDir.value.copy(this.tmpSunDir);
    this.frontAtmoMat.uniforms.uSunDir.value.copy(this.tmpSunDir);
    this.backAtmoMat.uniforms.uSunDir.value.copy(this.tmpSunDir);
    this.ringBuilder.setSunAndPrime(this.tmpSunDir, this.tmpPrimePos);

    // Independent dual rotation + multi-layer weather parallax
    this.planetGroup.rotation.y = engine.planetRotationAngle;
    this.stormMesh.rotation.y = engine.timeElapsed * 0.012;
    this.cloudShadowMesh.rotation.y = engine.timeElapsed * 0.012 - 0.022;
    this.cirrusMesh.rotation.y = engine.timeElapsed * 0.017;
    this.lightningMat.uniforms.uTime.value = engine.timeElapsed;
    this.starfieldMat.uniforms.uTime.value = engine.timeElapsed;
    this.orbitalDust.rotation.y = engine.timeElapsed * 0.018;
    const closureRatio = engine.getCompletionStatus().meanCoverage;
    this.cinematicGradePass.uniforms.uTime.value = engine.timeElapsed;
    this.cinematicGradePass.uniforms.uDread.value = closureRatio;

    // Update live analytical Blood Ring shadow mask
    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const seg = engine.segments[i];
      const solid = seg.shapedMass + seg.connectedMass + seg.stabilizedMass;
      const density = solid > 0.4 ? Math.min(1, (solid / seg.targetMass) * seg.coverage) : 0;
      const byteVal = Math.floor(density * 255);
      this.ringShadowData[i * 4] = byteVal;
      this.ringShadowData[i * 4 + 1] = byteVal;
      this.ringShadowData[i * 4 + 2] = byteVal;
      this.ringShadowData[i * 4 + 3] = 255;
    }
    this.ringShadowMaskTex.needsUpdate = true;
    this.ringShadowUniforms.uRingRotation.value = engine.ringRotationAngle;

    // Night-side city lights extinguish progressively as Gorevault harvests ~99.5% of Prime's biosphere (~0.5% surviving)
    const primeBody = engine.campaign.bodies.fallenstar_prime;
    this.cityLightsMat.uniforms.uSurvivalRatio.value = Math.max(0.005, Math.min(1, 1.0 - primeBody.biosphereHarvestedRatio));
    {
      // Cities go dark one by one; each death's Starsilk rises from that city.
      const t = engine.timeElapsed;
      const simDt = t - this.lastCityTime;
      this.lastCityTime = t;
      this.planetGroup.updateMatrixWorld(true);
      this.primeCities.update(1 - primeBody.biosphereHarvestedRatio, t, simDt, this.tmpSunDir, (dir) => {
        const world = this.planetMesh.localToWorld(dir.clone().multiplyScalar(PLANET_RADIUS + 0.05));
        this.systemScene.emitStarsilkAt(world, t);
      });
    }
    this.primeScarMat.opacity = primeBody.tectonicScarring * 0.22;

    this.systemScene.update(engine.campaign, engine.timeElapsed, realDeltaSeconds, engine.planetRotationAngle);

    // Distant orbiting moon
    const moonAngle = engine.timeElapsed * 0.018 + 0.9;
    const moonDist = 44.0;
    const inclination = (13 * Math.PI) / 180;
    const mx = Math.cos(moonAngle) * moonDist;
    const mz = Math.sin(moonAngle) * moonDist;
    this.moonMesh.position.set(
      mx,
      Math.sin(moonAngle) * moonDist * Math.sin(inclination),
      mz * Math.cos(inclination),
    );
    this.moonMesh.rotation.y = -moonAngle;

    const highlightSeg = this.cameraMode === 'inspect_arc' || this.cameraMode === 'sectional';
    this.ringBuilder.update(
      engine.segments,
      engine.ringRotationAngle,
      this.selectedSegmentIndex,
      this.cameraMode === 'sectional',
      highlightSeg,
    );

    const isActivelyFeeding = !engine.feedstockCut && engine.preparedFeedstock > 0.1;
    this.extrusionSystem.update(
      engine.packets,
      engine.planetRotationAngle,
      engine.ringRotationAngle,
      engine.timeElapsed,
      isActivelyFeeding,
      this.followedPacketId,
      engine.isRingthroatAnchored(),
    );

    let followedPacket = engine.packets.find((p) => p.id === this.followedPacketId) ?? null;
    if (this.cameraMode === 'follow_packet' && !followedPacket && engine.packets.length > 0) {
      followedPacket = engine.packets[0];
      this.followedPacketId = followedPacket.id;
    }

    this.followFocus(engine);

    if (!this.userOverrodeOrbit) {
      let trackedPosition: { x: number; y: number; z: number } | null = null;
      let trackedRadius = 3.5;
      let trackedSurface: { center: THREE.Vector3; radius: number } | null = null;
      if (this.cameraMode === 'track_drakken' && this.trackedTarget) {
        if (this.trackedTarget.kind === 'drakken') {
          const u = engine.campaign.units.find((x) => x.id === this.trackedTarget?.id);
          if (u) {
            // Track the visual (landed) pose, not the sim path.
            const hp = this.systemScene.getDrakkenWorldPosition(u.id, new THREE.Vector3());
            trackedPosition = hp ?? u.position;
            trackedRadius = u.id === '031_nullthorn' ? 11.0 : u.id === '044_gorevault' ? 5.5 : 3.5;
            const tb = engine.campaign.bodies[u.targetBodyId];
            if (hp && tb) {
              trackedSurface = { center: new THREE.Vector3(tb.position.x, tb.position.y, tb.position.z), radius: tb.radius };
            }
          }
        } else if (this.trackedTarget.kind === 'spacecraft') {
          const s = engine.campaign.fleet.find((x) => x.id === this.trackedTarget?.id);
          if (s) {
            trackedPosition = s.position;
            trackedRadius = 3.2;
          }
        } else {
          const b = engine.campaign.bodies[this.trackedTarget.id];
          if (b) {
            trackedPosition = b.position;
            trackedRadius = b.radius * 1.4;
          }
        }
      }

      const pose = computeCameraTargetPose({
        mode: this.cameraMode,
        planetRotationAngle: engine.planetRotationAngle,
        ringRotationAngle: engine.ringRotationAngle,
        selectedSegmentIndex: this.selectedSegmentIndex,
        followedPacket,
        primePosition: primePos,
        trackedPosition,
        trackedRadius,
      });

      this.desiredPos.set(pose.position.x, pose.position.y, pose.position.z);
      this.desiredLookAt.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
      if (trackedSurface && trackedPosition) {
        // A Drakken standing on a world: look down at it from above the surface, never from inside.
        const hp = new THREE.Vector3(trackedPosition.x, trackedPosition.y, trackedPosition.z);
        const n = hp.clone().sub(trackedSurface.center);
        if (n.length() < trackedSurface.radius * 1.6 && n.lengthSq() > 1e-6) {
          n.normalize();
          const tangent = new THREE.Vector3(0, 1, 0).cross(n);
          if (tangent.lengthSq() < 1e-6) tangent.set(1, 0, 0);
          tangent.normalize();
          // Landed Drakken are drawn at LANDED_SCALE, so frame them closer.
          const d = Math.max(5.0, trackedRadius * 1.6);
          this.desiredPos.copy(hp).addScaledVector(n, d * 0.8).addScaledVector(tangent, d * 0.55);
        }
      }

      const isTracking = this.cameraMode !== 'system';

      if (this.transitionAlpha < 1 || isTracking) {
        const lerpRate = Math.min(1, realDeltaSeconds * 4.5);
        this.camera.position.lerp(this.desiredPos, lerpRate);
        this.controls.target.lerp(this.desiredLookAt, lerpRate);
        this.transitionAlpha = Math.min(1, this.transitionAlpha + realDeltaSeconds * 1.4);
      }
    }

    this.controls.update();
    this.stepEvents(engine, realDeltaSeconds);
    // Real Gravity: working lensing-kind Drakken (e.g. Nullthorn) bend the stars behind them.
    {
      const lenses: ScreenLens[] = [];
      for (const unit of engine.campaign.units) {
        if (unit.activityState !== 'active' && unit.activityState !== 'transferring') continue;
        if (getDraxisEntry(unit.id)?.effectProfile?.kind !== 'gravitational_lensing') continue;
        const l = projectLens(this.camera, new THREE.Vector3(unit.position.x, unit.position.y, unit.position.z), 2.4, 0.22);
        if (l) lenses.push(l);
      }
      const size = this.renderer.getSize(new THREE.Vector2());
      this.lensingPass.setLenses(lenses, size.x / Math.max(1, size.y));
    }
    this.trauma.reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    this.trauma.apply(this.camera);
    this.composer.render();
    this.trauma.restore(this.camera);
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent): void => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 5) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);

    const packetHits = this.raycaster.intersectObjects(this.extrusionSystem.getRaycastTargets(), false);
    if (packetHits.length > 0) {
      const pid = this.extrusionSystem.getPacketIdFromHit(packetHits[0].object);
      if (pid !== null) {
        this.callbacks.onSelectPacket(pid);
        return;
      }
    }

    const segHits = this.raycaster.intersectObjects(this.ringBuilder.getRaycastTargets(), false);
    if (segHits.length > 0) {
      const segIdx = segHits[0].object.userData?.segmentIndex;
      if (typeof segIdx === 'number') {
        this.callbacks.onSelectSegment(segIdx);
        return;
      }
    }

    const sysHits = this.raycaster.intersectObjects(this.systemScene.getRaycastTargets(), false);
    if (sysHits.length > 0) {
      const ud = sysHits[0].object.userData;
      if (ud?.kind === 'drakken' && ud.strainId && this.callbacks.onSelectDrakken) {
        this.callbacks.onSelectDrakken(ud.strainId as DrakkenStrainId);
      } else if (ud?.kind === 'spacecraft' && ud.unitId && this.callbacks.onSelectSpacecraft) {
        this.callbacks.onSelectSpacecraft(ud.unitId as string);
      } else if (ud?.kind === 'body' && ud.bodyId && this.callbacks.onSelectBody) {
        this.callbacks.onSelectBody(ud.bodyId as SystemBodyId);
      }
      return;
    }

    const primeHits = this.raycaster.intersectObject(this.planetMesh, false);
    if (primeHits.length > 0 && this.callbacks.onSelectBody) {
      this.callbacks.onSelectBody('fallenstar_prime');
      return;
    }

    // Clicked away from any object: release tracking/selection back to free explore
    this.releaseFocus();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      document.activeElement.blur();
    }
    this.callbacks.onClearSelection?.();
  };

  private onResize = (): void => {
    const parent = this.renderer.domElement.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  /** R33: applies the governor's pixel-ratio cap and bloom policy to the canon renderer. */
  public applyQuality(spec: { pixelRatioCap: number; bloomEnabled: boolean }): void {
    const ratio = Math.min(Math.max(1, window.devicePixelRatio || 1), spec.pixelRatioCap);
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 1e-3) {
      this.renderer.setPixelRatio(ratio);
      this.composer.setPixelRatio(ratio);
      this.onResize();
    }
    this.bloomPass.enabled = spec.bloomEnabled;
  }

  public getRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }

  public dispose(): void {
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClick);
    window.removeEventListener('resize', this.onResize);
    this.controls.dispose();
    this.ringBuilder.dispose();
    this.extrusionSystem.dispose();
    this.systemScene.dispose();
    this.ringShadowMaskTex.dispose();
    this.envRenderTarget.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
