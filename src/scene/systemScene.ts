import * as THREE from 'three';
import { StarsilkFlow, type DeathSource } from '../livingAll/starsilkRibbon';
import type { StellarLightRig } from '../visual/lightRig';
import { createScatteringAtmosphere, type ScatteringAtmosphere } from '../visual/atmosphere';
import type { FieldSource } from '../visual/environmentField';
import { getDraxisEntry } from '../draxis/draxisRegistry';
import { dominantEmissive, getSoftGlowTexture } from '../visual/renderBudget';
import {
  DrakkenCampaignState,
  DrakkenStrainId,
  SystemBodyId,
} from '../sim/forceComposition';
import { createDrakkenMesh, DrakkenVisualHandle } from './drakkenMeshes';
import { DrakkenEffectSystem } from './drakkenEffects';
import { SpacecraftScene } from './spacecraftScene';
import { DrakkenLanding, type LandingBody } from './drakkenLanding';
import { Settlements } from './settlements';
import { LandingFx } from './landingFx';
import type { LandingEvent } from './drakkenLanding';
import { createWorldSurfaceMaterial } from '../visual/worldSurface';
import { getDefaultAssetForStrain } from './drakkenRegistry';
import { createStarGlowTexture } from './textures';

function createTurbulentGasTexture(
  palette: [string, string, string, string],
  seed: number,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, palette[0]);
  grad.addColorStop(0.24, palette[1]);
  grad.addColorStop(0.5, palette[2]);
  grad.addColorStop(0.76, palette[1]);
  grad.addColorStop(1.0, palette[3]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Turbulent shear bands & eddies
  for (let y = 0; y < h; y += 2) {
    const wave = Math.sin(y * 0.09 + seed) * 0.5 + 0.5;
    const fine = Math.cos(y * 0.31 + seed * 2.1) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(255, 240, 218, ${0.02 + wave * 0.07 + fine * 0.03})`;
    ctx.fillRect(0, y, w, 2);
  }

  // Oval anticyclonic storms
  for (let i = 0; i < 10; i++) {
    const sx = ((i * 197 + seed * 83) % (w - 80)) + 40;
    const sy = ((i * 89 + seed * 41) % (h - 120)) + 60;
    const rx = 24 + (i % 4) * 14;
    const ry = 10 + (i % 3) * 6;
    const stormGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, rx);
    stormGrad.addColorStop(0, 'rgba(255, 232, 200, 0.36)');
    stormGrad.addColorStop(0.55, 'rgba(180, 110, 65, 0.22)');
    stormGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = stormGrad;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function createDetailedRockyTexture(
  baseHex: string,
  accentHex: string,
  scarHex: string,
  isCryo: boolean,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Stratified regolith / ice plains
  for (let i = 0; i < 160; i++) {
    const x = (i * 137) % w;
    const y = (i * 79) % h;
    const r = 10 + (i % 28);
    ctx.fillStyle = i % 3 === 0 ? accentHex : i % 2 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.08)';
    ctx.globalAlpha = i % 3 === 0 ? 0.16 : 1.0;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1.0;

  // Impact craters with rim highlights
  for (let i = 0; i < 38; i++) {
    const x = (i * 173 + 31) % w;
    const y = (i * 103 + 29) % h;
    const r = 8 + (i % 18);
    ctx.strokeStyle = isCryo ? 'rgba(210, 240, 255, 0.35)' : 'rgba(255, 210, 175, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Tectonic / cryo fractures
  ctx.strokeStyle = scarHex;
  ctx.lineWidth = isCryo ? 1.8 : 2.5;
  for (let i = 0; i < 22; i++) {
    ctx.beginPath();
    const sx = (i * 97) % w;
    const sy = 24 + ((i * 37) % (h - 48));
    ctx.moveTo(sx, sy);
    ctx.lineTo((sx + 85) % w, sy + (i % 2 === 0 ? 28 : -24));
    ctx.lineTo((sx + 150) % w, sy + (i % 2 === 0 ? 14 : -38));
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Recent Starsilk ingress points the star's surface responds to. */
const INGRESS_SLOTS = 8;

/** Dust / spray colour thrown up by a landing on each body. */
const DUST_COLOR: Partial<Record<SystemBodyId, string>> = {
  fallenstar_prime: '#b8a58a',
  donor_gas_giant: '#e8c896',
  surviving_gas_giant: '#c0d6ee',
  inner_rocky_world: '#a0704c',
  outer_cryo_world: '#e8f0f8',
};

export class SystemScene {
  public readonly group = new THREE.Group();

  private readonly bodyMeshes = new Map<SystemBodyId, THREE.Mesh>();
  private readonly cryoMoons: THREE.Mesh[] = [];
  private readonly drakkenHandles = new Map<DrakkenStrainId, DrakkenVisualHandle>();
  private readonly raycastTargets: THREE.Object3D[] = [];

  public readonly effects = new DrakkenEffectSystem();
  public readonly spacecraft = new SpacecraftScene();

  private readonly gasStreamTube: THREE.Mesh;
  private readonly gasStreamParticles: THREE.Points;
  private readonly gasCurve: THREE.QuadraticBezierCurve3;
  private readonly particlePhases: Float32Array;

  private readonly starMat: THREE.ShaderMaterial;
  private readonly unfallenStarCoronaInner: THREE.Sprite;
  private readonly starsilk: StarsilkFlow;
  private lastSimTime = 0;
  private readonly primeSource: DeathSource = { id: 'fallenstar_prime', position: new THREE.Vector3(), radius: 10 };
  private readonly emitterColors = new Map<string, THREE.Color>();
  private readonly campaignResetHooks: (() => void)[] = [];
  private readonly landing = new DrakkenLanding();
  private readonly landingFx = new LandingFx();
  private readonly touchdowns: (LandingEvent & { bodyId: SystemBodyId })[] = [];
  private settlements: Settlements | null = null;
  private readonly surfaceMats = new Map<SystemBodyId, THREE.ShaderMaterial>();
  private readonly tmpNull = new THREE.Vector3();
  private readonly tmpCryo = new THREE.Vector3();
  private readonly tmpRocky = new THREE.Vector3();
  private readonly landingBody: LandingBody = { center: new THREE.Vector3(), radius: 1, spin: 0, gaseous: false };
  private readonly landingPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1 };
  private readonly atmospheres = new Map<SystemBodyId, ScatteringAtmosphere>();
  private readonly starsilkOrigin = new THREE.Vector3(0, 0, 0);
  private readonly unfallenStarCoronaOuter: THREE.Sprite;
  private readonly donorDepletionUniform = { value: 0.0 };
  private readonly donorVortexCollar: THREE.Mesh;
  private readonly rockyScarMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group.add(this.effects.group);
    this.group.add(this.spacecraft.group);
    this.group.add(this.landingFx.group);

    // 0. THE UNFALLEN STAR at (0, 0, 0) with GLSL Photospheric Granulation & Convection
    this.starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        // The star answers each Starsilk strand it takes in (xyz = entry direction, w = time).
        uIngress: { value: Array.from({ length: INGRESS_SLOTS }, () => new THREE.Vector4(0, 1, 0, -1e6)) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vPos;
        varying vec3 vViewDir;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vPos = position;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec4 uIngress[${INGRESS_SLOTS}];
        varying vec3 vNormal;
        varying vec3 vPos;
        varying vec3 vViewDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
                mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        void main() {
          vec3 p = normalize(vPos) * 5.2 + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.06);
          float n1 = noise3(p);
          float n2 = noise3(p * 2.3 - vec3(uTime * 0.12));
          float gran = n1 * 0.65 + n2 * 0.35;
          float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
          float limb = pow(ndotv, 0.45);
          vec3 hotCore = vec3(1.0, 0.97, 0.86);
          vec3 midPhotosphere = vec3(1.0, 0.72, 0.34);
          vec3 chromoEdge = vec3(0.95, 0.36, 0.12);
          vec3 col = mix(midPhotosphere, hotCore, smoothstep(0.35, 0.78, gran));
          col = mix(chromoEdge, col, limb);
          // Starsilk ingress: a cool flare where the strand enters, then a ring spreading outward.
          vec3 nrm = normalize(vPos);
          for (int i = 0; i < ${INGRESS_SLOTS}; i++) {
            float dt = uTime - uIngress[i].w;
            if (dt < 0.0 || dt > 9.0) continue;
            float ang = acos(clamp(dot(nrm, uIngress[i].xyz), -1.0, 1.0));
            float flare = exp(-ang * ang / 0.0035) * exp(-dt * 1.1);
            float ringR = dt * 0.085;
            float ring = exp(-pow((ang - ringR) / (0.02 + dt * 0.006), 2.0)) * exp(-dt * 0.55);
            col += vec3(0.62, 0.9, 1.0) * flare * 1.6 + vec3(1.0, 0.86, 0.62) * ring * 0.55;
          }
          gl_FragColor = vec4(col * 1.15, 1.0);
        }
      `,
    });
    const starCore = new THREE.Mesh(new THREE.SphereGeometry(18, 48, 36), this.starMat);
    this.group.add(starCore);

    const glowTex = createStarGlowTexture();
    this.unfallenStarCoronaInner = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xffebb8,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.unfallenStarCoronaInner.scale.set(92, 92, 1);
    this.group.add(this.unfallenStarCoronaInner);

    this.unfallenStarCoronaOuter = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xff9f45,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.unfallenStarCoronaOuter.scale.set(175, 175, 1);
    this.group.add(this.unfallenStarCoronaOuter);

    // Starsilk is born only from death: strands leave dying worlds and drift into the star.
    this.starsilk = new StarsilkFlow(18, 303);
    this.group.add(this.starsilk.group);
    this.campaignResetHooks.push(() => {
      this.starsilk.reset();
      this.landing.reset();
      this.landingFx.reset();
      this.touchdowns.length = 0;
      (this.starMat.uniforms.uIngress.value as THREE.Vector4[]).forEach((v) => v.set(0, 1, 0, -1e6));
      this.ingressGlow = 0;
      this.lastGlowTime = 0;
      this.settlements?.reset();
      this.lastSimTime = 0;
    });

    const solarPoint = new THREE.PointLight(0xfff4e0, 2.8, 0, 0);
    solarPoint.position.set(0, 0, 0);
    this.group.add(solarPoint);

    // Subtle orbital path rings for all 5 planets around The Unfallen Star
    const orbitRadii = [58, 105, 165, 225, 285];
    for (let i = 0; i < orbitRadii.length; i++) {
      const r = orbitRadii[i];
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 128; k++) {
        const a = (k / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const orbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const orbitMat = new THREE.LineBasicMaterial({
        color: i === 1 ? 0xb83842 : 0x5c7290,
        transparent: true,
        opacity: i === 1 ? 0.24 : 0.13,
        depthWrite: false,
      });
      this.group.add(new THREE.LineLoop(orbitGeo, orbitMat));
    }

    // 1. Donor Gas Giant (with atmospheric depletion shader & extraction vortex collar)
    const donorTex = createTurbulentGasTexture(['#4a3324', '#8e6442', '#c79767', '#352216'], 1.2);
    const donorMat = new THREE.MeshStandardMaterial({
      map: donorTex,
      roughness: 0.85,
      metalness: 0.04,
      envMapIntensity: 0.0,
    });
    donorMat.customProgramCacheKey = () => 'donor-gas-depletion-v1';
    donorMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDepletion = this.donorDepletionUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uDepletion;')
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
           float bandStrip = smoothstep(0.15, 0.85, abs(vMapUv.y - 0.5) * 2.0);
           gl_FragColor.rgb *= mix(1.0, 0.42 + 0.35 * (1.0 - bandStrip), uDepletion);`,
        );
    };
    const donorMesh = new THREE.Mesh(new THREE.SphereGeometry(16.5, 48, 36), donorMat);
    donorMesh.userData = { kind: 'body', bodyId: 'donor_gas_giant' as SystemBodyId };

    this.donorVortexCollar = new THREE.Mesh(
      new THREE.TorusGeometry(19.5, 1.4, 10, 40),
      new THREE.MeshBasicMaterial({
        color: 0x76c8e8,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.donorVortexCollar.rotation.x = Math.PI / 2;
    donorMesh.add(this.donorVortexCollar);

    this.group.add(donorMesh);
    this.bodyMeshes.set('donor_gas_giant', donorMesh);
    this.raycastTargets.push(donorMesh);

    // 2. Surviving Gas Giant (coherent, with subtle atmospheric limb)
    const survTex = createTurbulentGasTexture(['#2b3e54', '#507292', '#89adc9', '#1e2c3d'], 3.7);
    const survMesh = new THREE.Mesh(
      new THREE.SphereGeometry(15.0, 48, 36),
      new THREE.MeshStandardMaterial({
        map: survTex,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.0,
      }),
    );
    survMesh.userData = { kind: 'body', bodyId: 'surviving_gas_giant' as SystemBodyId };
    this.group.add(survMesh);
    this.bodyMeshes.set('surviving_gas_giant', survMesh);
    this.raycastTargets.push(survMesh);

    // 3. Inner Arid Rocky World (with persistent glowing tectonic scar shell)
    const rockyTex = createDetailedRockyTexture('#5e4334', '#8f6348', '#d45a28', false);
    const rockyMesh = new THREE.Mesh(
      new THREE.SphereGeometry(6.2, 40, 30),
      new THREE.MeshStandardMaterial({
        map: rockyTex,
        roughness: 0.92,
        metalness: 0.06,
        envMapIntensity: 0.0,
      }),
    );
    this.rockyScarMat = new THREE.MeshBasicMaterial({
      color: 0xff5a20,
      transparent: true,
      opacity: 0.0,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rockyScarShell = new THREE.Mesh(new THREE.IcosahedronGeometry(6.24, 2), this.rockyScarMat);
    rockyMesh.add(rockyScarShell);
    rockyMesh.userData = { kind: 'body', bodyId: 'inner_rocky_world' as SystemBodyId };
    this.group.add(rockyMesh);
    this.bodyMeshes.set('inner_rocky_world', rockyMesh);
    this.raycastTargets.push(rockyMesh);

    // 4. Outer Cryo World + 2 Moons
    const cryoTex = createDetailedRockyTexture('#6b7f92', '#9fb7cb', '#68c8ff', true);
    const cryoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(7.4, 40, 30),
      new THREE.MeshStandardMaterial({
        map: cryoTex,
        roughness: 0.62,
        metalness: 0.08,
        envMapIntensity: 0.0,
      }),
    );
    cryoMesh.userData = { kind: 'body', bodyId: 'outer_cryo_world' as SystemBodyId };
    this.group.add(cryoMesh);
    this.bodyMeshes.set('outer_cryo_world', cryoMesh);
    this.raycastTargets.push(cryoMesh);

    for (let m = 0; m < 2; m++) {
      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(1.35 - m * 0.35, 16, 12),
        new THREE.MeshStandardMaterial({
          color: m === 0 ? 0x9aa6b2 : 0x7b8591,
          roughness: 0.88,
          envMapIntensity: 0.0,
        }),
      );
      this.group.add(moon);
      this.cryoMoons.push(moon);
    }

    // Gas transfer plume from Donor Gas Giant to Fallenstar Prime
    this.gasCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-96, 6, -58),
      new THREE.Vector3(-42, 18, -14),
      new THREE.Vector3(-6, 1.5, -2),
    );
    const tubeGeo = new THREE.TubeGeometry(this.gasCurve, 48, 0.95, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: 0x62b4d8,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.gasStreamTube = new THREE.Mesh(tubeGeo, tubeMat);
    this.group.add(this.gasStreamTube);

    const pCount = 120;
    const pPositions = new Float32Array(pCount * 3);
    this.particlePhases = new Float32Array(pCount);
    for (let i = 0; i < pCount; i++) {
      this.particlePhases[i] = i / pCount;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      map: getSoftGlowTexture(),
      color: 0x8be2ff,
      size: 1.8,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.gasStreamParticles = new THREE.Points(pGeo, pMat);
    this.group.add(this.gasStreamParticles);

    // Pre-instantiate all 15 Drakken strain visual handles
    const allIds: DrakkenStrainId[] = [
      '005_tremorhound',
      '007_quarrymind',
      '032_lyriboris',
      '033_helionth',
      '012_vortenbray',
      '003_fault_tongue',
      '009_cloudmaw',
      '031_nullthorn',
      '008_aerokarst',
      '001_magma_pleuron',
      '010_atmantid',
      '024_currenthalo',
      '043_harborhex',
      '044_gorevault',
      '029_ringthroat',
    ];
    for (const id of allIds) {
      const handle = createDrakkenMesh(id);
      this.group.add(handle.group);
      this.drakkenHandles.set(id, handle);
      if (id !== '029_ringthroat') {
        this.raycastTargets.push(handle.hitMesh);
      }
    }
  }

  public async swapDrakkenAsset(strainId: DrakkenStrainId, assetId: string): Promise<void> {
    const handle = this.drakkenHandles.get(strainId);
    if (!handle) return;
    await handle.swapAsset(assetId);
  }

  public getDrakkenAssetStates(): Record<string, { activeAssetId: string; loadingState: string }> {
    const out: Record<string, { activeAssetId: string; loadingState: string }> = {};
    this.drakkenHandles.forEach((h, id) => {
      out[id] = { activeAssetId: h.activeAssetId, loadingState: h.loadingState };
    });
    return out;
  }

  /** Hook for campaign-history visuals (Starsilk flows, landings, colony) to reset. */
  public resetCampaignVisuals(): void {
    this.campaignResetHooks.forEach((h) => h());
  }

  /**
   * Detailed procedural surfaces for the other worlds (lit by the shared rig), and the smaller
   * civilisations that Nullthorn takes out.
   */
  private attachSurfaces(rig: StellarLightRig): void {
    const specs: [SystemBodyId, 'gas' | 'rocky' | 'ice', number, [string, string, string, string]][] = [
      ['donor_gas_giant', 'gas', 211, ['#3a2416', '#9a6a40', '#e2b882', '#c0502a']],
      ['surviving_gas_giant', 'gas', 137, ['#1c2a3e', '#4f7298', '#a9c9e6', '#eef5ff']],
      ['inner_rocky_world', 'rocky', 59, ['#3a2418', '#8a5a3c', '#c99a6c', '#ff5a1e']],
      ['outer_cryo_world', 'ice', 83, ['#7d8ea0', '#c8d8e6', '#eef6ff', '#8a5a40']],
    ];
    for (const [id, kind, seed, palette] of specs) {
      const mesh = this.bodyMeshes.get(id);
      if (!mesh) continue;
      const old = mesh.material as THREE.MeshStandardMaterial;
      old.map?.dispose();
      old.dispose();
      const mat = createWorldSurfaceMaterial({ kind, seed, palette, rig });
      mesh.material = mat;
      this.surfaceMats.set(id, mat);
    }
    // The wireframe scar shell is replaced by fractures in the rocky surface itself.
    const rocky = this.bodyMeshes.get('inner_rocky_world');
    rocky?.children.filter((c) => (c as THREE.Mesh).material === this.rockyScarMat).forEach((c) => rocky.remove(c));

    this.settlements = new Settlements(rig);
    const rockyMat = this.surfaceMats.get('inner_rocky_world');
    if (rockyMat) this.settlements.attachRocky(rockyMat);
    this.group.add(this.settlements.group);
    this.raycastTargets.push(this.settlements.colonyMesh);
  }

  private ingressSlot = 0;
  private ingressGlow = 0;
  /** The star takes in the dead: each arriving strand flares and ripples on the photosphere. */
  private recordIngresses(simTime: number): void {
    const slots = this.starMat.uniforms.uIngress.value as THREE.Vector4[];
    for (const ing of this.starsilk.consumeIngresses()) {
      slots[this.ingressSlot].set(ing.dir.x, ing.dir.y, ing.dir.z, ing.time);
      this.ingressSlot = (this.ingressSlot + 1) % slots.length;
      this.ingressGlow = Math.min(1.5, this.ingressGlow + 0.35);
    }
    // A brief swell of the inner corona for each strand taken in.
    this.ingressGlow *= Math.exp(-Math.max(0, simTime - this.lastGlowTime) * 0.6);
    this.lastGlowTime = simTime;
  }
  private lastGlowTime = 0;

  /** Drakken touchdowns since the last call (each work site leaves a lasting mark). */
  public consumeTouchdowns(): (LandingEvent & { bodyId: SystemBodyId })[] {
    return this.touchdowns.splice(0, this.touchdowns.length);
  }

  /** A death at an exact place on a world: its Starsilk rises from there into the star. */
  public emitStarsilkAt(worldPoint: THREE.Vector3, simTime: number): void {
    this.starsilk.emitAt(worldPoint, simTime, this.starsilkOrigin);
  }

  /** Strike origins (settlements taken out) since the last call, for the event bus. */
  public consumeSettlementStrikes(): THREE.Vector3[] {
    return this.settlements?.consumeStrikes() ?? [];
  }

  /** Scattering atmospheres for the gas giants (donor density follows extraction). */
  public attachAtmospheres(rig: StellarLightRig): void {
    this.attachSurfaces(rig);
    const specs: [SystemBodyId, THREE.ColorRepresentation, number][] = [
      ['donor_gas_giant', '#ffc98a', 0.5],
      ['surviving_gas_giant', '#a8c8ff', 0.4],
    ];
    for (const [id, color, haze] of specs) {
      const mesh = this.bodyMeshes.get(id);
      if (!mesh) continue;
      mesh.geometry.computeBoundingSphere();
      const r = mesh.geometry.boundingSphere!.radius;
      const atm = createScatteringAtmosphere({ planetRadius: r, atmosphereRadius: r * 1.06, color, density: 1, haze, rig });
      mesh.add(atm.mesh);
      this.atmospheres.set(id, atm);
    }
  }

  private updateAtmospheres(campaign: DrakkenCampaignState): void {
    const c = new THREE.Vector3();
    this.atmospheres.forEach((atm, id) => {
      const mesh = this.bodyMeshes.get(id);
      if (!mesh) return;
      atm.update(mesh.getWorldPosition(c));
      // Scale the shell with the body (meshes are scaled as they are stripped).
      const s = new THREE.Vector3();
      mesh.getWorldScale(s);
      atm.material.uniforms.uRp.value = (atm.mesh.geometry as THREE.SphereGeometry).parameters.radius / 1.06 * s.x;
      atm.material.uniforms.uRa.value = (atm.mesh.geometry as THREE.SphereGeometry).parameters.radius * s.x;
      atm.setDensity(campaign.bodies[id].atmosphericMassRatio);
    });
  }

  /** Vortex-type Drakken stir the Flux Field while they work. */
  public collectVortexSources(campaign: DrakkenCampaignState): FieldSource[] {
    const out: FieldSource[] = [];
    for (const unit of campaign.units) {
      const handle = this.drakkenHandles.get(unit.id);
      if (!handle || !handle.group.visible) continue;
      if (unit.activityState !== 'active' && unit.activityState !== 'transferring') continue;
      const kind = getDraxisEntry(unit.id)?.effectProfile?.kind;
      if (kind !== 'barometric_vortex' && kind !== 'orbital_extrusion') continue;
      out.push({ kind: 'vortex', position: handle.group.getWorldPosition(new THREE.Vector3()), strength: 1.6, radius: 4 });
    }
    return out;
  }

  /** Working Drakken light their surroundings through the shared rig (Shared Light and Matter). */
  public submitLightEmitters(rig: StellarLightRig, campaign: DrakkenCampaignState): void {
    const pos = new THREE.Vector3();
    for (const unit of campaign.units) {
      const handle = this.drakkenHandles.get(unit.id);
      if (!handle || !handle.group.visible) continue;
      const working = unit.activityState === 'active' || unit.activityState === 'transferring';
      if (!working) continue;
      handle.group.getWorldPosition(pos);
      let color = this.emitterColors.get(unit.id);
      if (!color) {
        color = dominantEmissive(handle.group);
        if (color.r + color.g + color.b < 0.05) color = new THREE.Color(0xffa050);
        this.emitterColors.set(unit.id, color);
      }
      rig.submitEmitter(pos, color, 0.9, 3.2);
    }
    // Beam impacts light the surface they strike.
    this.effects.forEachActiveBeam((target, color) => rig.submitEmitter(target, color, 1.1, 2.2));
  }

  private readonly sizeCache = new Map<string, number>();
  private creatureSize(id: DrakkenStrainId): number {
    let v = this.sizeCache.get(id);
    if (v === undefined) {
      try {
        v = getDefaultAssetForStrain(id).targetSize;
      } catch {
        v = 5;
      }
      this.sizeCache.set(id, v);
    }
    return v;
  }

  /** Visual surface of a body right now: centre, radius (after stripping), spin, gaseous. */
  private resolveLandingBody(
    campaign: DrakkenCampaignState,
    bodyId: SystemBodyId | undefined,
    planetRotationAngle: number,
  ): LandingBody | null {
    if (!bodyId) return null;
    const body = campaign.bodies[bodyId];
    if (!body) return null;
    const lb = this.landingBody;
    lb.center.set(body.position.x, body.position.y, body.position.z);
    if (bodyId === 'fallenstar_prime') {
      lb.radius = body.radius;
      lb.spin = planetRotationAngle;
      lb.gaseous = false;
      return lb;
    }
    const mesh = this.bodyMeshes.get(bodyId);
    if (!mesh) return null;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    lb.radius = mesh.geometry.boundingSphere!.radius * mesh.scale.x;
    lb.spin = mesh.rotation.y;
    lb.gaseous = bodyId === 'donor_gas_giant' || bodyId === 'surviving_gas_giant';
    return lb;
  }

  /** World position of a Drakken's visual (after landing offsets), for camera focus. */
  public getDrakkenWorldPosition(id: string, out: THREE.Vector3): THREE.Vector3 | null {
    const h = this.drakkenHandles.get(id as DrakkenStrainId);
    return h ? h.group.getWorldPosition(out) : null;
  }

  public getRaycastTargets(): THREE.Object3D[] {
    return [...this.raycastTargets, ...this.spacecraft.getRaycastTargets()];
  }

  public update(campaign: DrakkenCampaignState, simTime: number, dt: number, planetRotationAngle = 0): void {
    this.starMat.uniforms.uTime.value = simTime;
    // Starsilk: Fallenstar Prime's dead leave as strands and drift into The Unfallen Star.
    const simDt = Math.max(0, simTime - this.lastSimTime);
    this.lastSimTime = simTime;
    const primeBody = campaign.bodies.fallenstar_prime;
    this.primeSource.position.set(primeBody.position.x, primeBody.position.y, primeBody.position.z);
    this.primeSource.radius = primeBody.radius;
    // Prime's dead are emitted city by city from OrbitalScene (emitStarsilkAt).
    this.starsilk.update(simTime, this.starsilkOrigin);
    this.recordIngresses(simTime);
    this.updateAtmospheres(campaign);
    const pulse = 1 + Math.sin(simTime * 0.9) * 0.03;
    const swell = 1 + this.ingressGlow * 0.06;
    this.unfallenStarCoronaInner.scale.set(92 * pulse * swell, 92 * pulse * swell, 1);
    this.unfallenStarCoronaOuter.scale.set(175 * (2 - pulse), 175 * (2 - pulse), 1);

    // Donor Gas Giant: atmospheric depletion shader + swirling vortex collar
    const donor = campaign.bodies.donor_gas_giant;
    const donorMesh = this.bodyMeshes.get('donor_gas_giant');
    if (donorMesh) {
      donorMesh.position.set(donor.position.x, donor.position.y, donor.position.z);
      const scale = 0.72 + 0.28 * donor.atmosphericMassRatio;
      donorMesh.scale.setScalar(scale);
      donorMesh.rotation.y = simTime * 0.03;
      this.donorDepletionUniform.value = 1.0 - donor.atmosphericMassRatio;
      (this.donorVortexCollar.material as THREE.MeshBasicMaterial).opacity =
        campaign.gasTransfer.active ? 0.28 : 0.0;
      this.donorVortexCollar.rotation.z = simTime * 0.8;
    }

    const surv = campaign.bodies.surviving_gas_giant;
    const survMesh = this.bodyMeshes.get('surviving_gas_giant');
    if (survMesh) {
      survMesh.position.set(surv.position.x, surv.position.y, surv.position.z);
      survMesh.rotation.y = simTime * 0.025;
    }

    const rocky = campaign.bodies.inner_rocky_world;
    const rockyMesh = this.bodyMeshes.get('inner_rocky_world');
    if (rockyMesh) {
      rockyMesh.position.set(rocky.position.x, rocky.position.y, rocky.position.z);
      rockyMesh.rotation.y = simTime * 0.04;
      this.rockyScarMat.opacity = rocky.tectonicScarring * 0.24;
    }

    const cryo = campaign.bodies.outer_cryo_world;
    const cryoMesh = this.bodyMeshes.get('outer_cryo_world');
    if (cryoMesh) {
      cryoMesh.position.set(cryo.position.x, cryo.position.y, cryo.position.z);
      cryoMesh.rotation.y = simTime * 0.02;
      this.cryoMoons.forEach((m, idx) => {
        const ang = simTime * (0.18 + idx * 0.11) + idx * 2.1;
        const r = 12.5 + idx * 5.0;
        m.position.set(
          cryo.position.x + Math.cos(ang) * r,
          cryo.position.y + (idx === 0 ? 1.5 : -2.0),
          cryo.position.z + Math.sin(ang) * r,
        );
      });
    }

    // Update Donor Gas Giant -> orbiting Fallenstar Prime gas transfer stream
    const prime = campaign.bodies.fallenstar_prime;
    const activeRate = campaign.gasTransfer.active ? campaign.gasTransfer.rate : 0;
    (this.gasStreamTube.material as THREE.MeshBasicMaterial).opacity = activeRate * 0.16;
    (this.gasStreamParticles.material as THREE.PointsMaterial).opacity = activeRate * 0.78;
    this.gasStreamTube.visible = activeRate > 0.01;
    this.gasStreamParticles.visible = activeRate > 0.01;

    if (activeRate > 0.01) {
      this.gasCurve.v0.set(donor.position.x, donor.position.y, donor.position.z);
      this.gasCurve.v1.set(
        (donor.position.x + prime.position.x) * 0.5,
        (donor.position.y + prime.position.y) * 0.5 + 22,
        (donor.position.z + prime.position.z) * 0.5,
      );
      this.gasCurve.v2.set(prime.position.x, prime.position.y + 1.2, prime.position.z);

      this.gasStreamTube.geometry.dispose();
      this.gasStreamTube.geometry = new THREE.TubeGeometry(this.gasCurve, 44, 0.95, 8, false);

      const attr = this.gasStreamParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const tmp = new THREE.Vector3();
      for (let i = 0; i < this.particlePhases.length; i++) {
        this.particlePhases[i] = (this.particlePhases[i] + dt * 0.18) % 1;
        this.gasCurve.getPoint(this.particlePhases[i], tmp);
        attr.setXYZ(i, tmp.x, tmp.y, tmp.z);
      }
      attr.needsUpdate = true;
    }

    // Update all 15 Drakken unit transforms & internal animations
    const targetVec = new THREE.Vector3();
    for (const unit of campaign.units) {
      const handle = this.drakkenHandles.get(unit.id);
      if (!handle) continue;

      if (unit.activityState === 'deep_space_staging') {
        handle.group.visible = false;
      } else if (unit.id === '029_ringthroat') {
        handle.group.visible = unit.activityState === 'approaching_deep_space';
      } else {
        handle.group.visible = true;
      }
      handle.group.position.set(unit.position.x, unit.position.y, unit.position.z);
      targetVec.set(
        unit.position.x + unit.heading.x,
        unit.position.y + unit.heading.y,
        unit.position.z + unit.heading.z,
      );
      handle.group.lookAt(targetVec);
      // Working Drakken stand on the world they are changing (visual layer; sim untouched).
      const pose = this.landingPose;
      pose.position.copy(handle.group.position);
      pose.quaternion.copy(handle.group.quaternion);
      this.landing.apply(
        unit.id,
        unit.activityState,
        this.resolveLandingBody(campaign, unit.targetBodyId, planetRotationAngle),
        this.creatureSize(unit.id),
        simTime,
        simDt,
        pose,
      );
      handle.group.position.copy(pose.position);
      handle.group.quaternion.copy(pose.quaternion);
      handle.group.scale.setScalar(pose.scale);
      this.landingFx.updateShadow(unit.id, this.landing.getContact(unit.id), handle.group.visible);
      handle.update(unit, simTime, dt);
    }

    // Update strain-specific interaction effects & Starsilk fleet
    this.effects.update(campaign, this.drakkenHandles, simTime);
    this.spacecraft.update(campaign, simTime);

    // Weight on the ground: dust on touchdown / lift-off; touchdowns leave marks (OrbitalScene).
    for (const ev of this.landing.consumeEvents()) {
      const unit = campaign.units.find((u) => u.id === ev.strainId);
      const bodyId = unit?.targetBodyId;
      if (!bodyId) continue;
      this.landingFx.addEvent(ev, DUST_COLOR[bodyId] ?? '#b8a58a');
      if (ev.kind === 'touchdown') {
        this.touchdowns.push({ ...ev, bodyId });
        if (this.touchdowns.length > 32) this.touchdowns.shift();
      }
    }
    this.landingFx.update(simTime);

    // Procedural surfaces animate with sim time; the donor's envelope tears as it is stripped.
    this.surfaceMats.forEach((m) => {
      m.uniforms.uTime.value = simTime;
    });
    const donorSurf = this.surfaceMats.get('donor_gas_giant');
    if (donorSurf) donorSurf.uniforms.uDepletion.value = this.donorDepletionUniform.value;
    const rockySurf = this.surfaceMats.get('inner_rocky_world');
    if (rockySurf) rockySurf.uniforms.uScar.value = Math.min(1, campaign.bodies.inner_rocky_world.tectonicScarring * 5);
    if (this.settlements) {
      const nt = campaign.units.find((u) => u.id === '031_nullthorn');
      const ntHandle = this.drakkenHandles.get('031_nullthorn');
      const ntVisible = !!nt && nt.activityState !== 'deep_space_staging' && !!ntHandle?.group.visible;
      const cryo = campaign.bodies.outer_cryo_world;
      const rockyB = campaign.bodies.inner_rocky_world;
      this.settlements.update({
        simTime,
        cryoCenter: this.tmpCryo.set(cryo.position.x, cryo.position.y, cryo.position.z),
        rockyCenter: this.tmpRocky.set(rockyB.position.x, rockyB.position.y, rockyB.position.z),
        rockyRadius: rockyB.radius,
        nullthorn: ntVisible && ntHandle ? ntHandle.group.getWorldPosition(this.tmpNull) : null,
        starsilk: this.starsilk,
        starCenter: this.starsilkOrigin,
      });
    }
  }

  public dispose(): void {
    this.starsilk.dispose();
    this.atmospheres.forEach((a) => a.dispose());
    this.settlements?.dispose();
    this.landingFx.dispose();
    this.drakkenHandles.forEach((h) => h.dispose());
    this.drakkenHandles.clear();
    this.effects.dispose();
    this.spacecraft.dispose();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
