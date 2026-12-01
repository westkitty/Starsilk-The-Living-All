import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createCinematicGradePass } from '../scene/cinematicGradePass';
import { createNebulaBackdropTexture } from '../scene/textures';
import { prefersReducedMotion } from '../livingAll/soundAndLedger';
import type {
  CelestialBodyConfig,
  SceneEntityConfig,
  StarConfig,
  StarSystemDefinition,
} from './types';
import { createPlanetVisual, createStarVisual, type PlanetVisualRig, type StarVisualRig } from './astronomicalMaterials';
import { loadWorldbuilderEntity, type LoadedEntityVisual } from './entityFactory';
import { WorldbuilderCausalEffect } from './causalEffects';
import { CameraDirector } from './cameraDirector';
import { ScenarioDirector } from './scenarioDirector';
import { createStarsilkRibbon, type StarsilkRibbonRig } from '../livingAll/starsilkRibbon';
import { createZipGateRig, traverseHookshotGate, type ZipGateRig } from '../livingAll/zipGateSystem';
import { createBlackHoleRig, type BlackHoleRig } from '../livingAll/starKnifeSystem';
import { applyRenderProfile, type LivingAllRenderProfileId } from '../livingAll/renderProfiles';
import { decodeBase64GlbToBlobUrl } from '../livingAll/assetPersistence';
import type { LivingAllExtendedSystem, ZipGateConfig } from '../livingAll/locationTypes';
import { LocationLoadCoordinator, type LocationLoadToken } from '../cartographer/locationTransaction';
import { evaluateEllipticalOrbitPoint, sampleOrbitTrajectory } from '../cartographer/orbitalTruth';
import type { AnimationLodTier, EntityAnimatorHandle } from '../cartographer/entityArticulation';

interface BodyRuntime {
  cfg: CelestialBodyConfig;
  rig: PlanetVisualRig;
  orbitLine: THREE.Line;
}

interface EntityRuntime {
  cfg: SceneEntityConfig;
  visual: LoadedEntityVisual;
  effect: WorldbuilderCausalEffect;
}

interface InfallTrack {
  r: number;
  angle: number;
  y: number;
  angularVel: number;
  radialVel: number;
  consumed: boolean;
  colorHex: number;
}

export class WorldbuilderScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  public readonly transformControls: TransformControls;
  public readonly cameraDirector = new CameraDirector();
  public readonly scenarioDirector = new ScenarioDirector();

  private system: LivingAllExtendedSystem | null = null;
  private stars = new Map<string, { cfg: StarConfig; rig: StarVisualRig }>();
  private ribbons = new Map<string, StarsilkRibbonRig>();
  private blackHoles = new Map<string, BlackHoleRig>();
  private zipGates = new Map<string, ZipGateRig>();
  private bodies = new Map<string, BodyRuntime>();
  private entities = new Map<string, EntityRuntime>();
  private externalUrls = new Map<string, string>();
  private preCollapseSnapshot: string | null = null;
  private infallTracks = new Map<string, InfallTrack>();
  private collapseElapsed = 0;
  private destructionStats = { bodiesConsumed: 0, entitiesConsumed: 0, gatesConsumed: 0 };

  private ambientLight = new THREE.AmbientLight(0x334155, 0.55);
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private cinematicGradePass: ShaderPass;
  private envRenderTarget: THREE.WebGLRenderTarget;
  private nebulaDome: THREE.Mesh;
  private authoringGroup = new THREE.Group();
  private gridHelper = new THREE.GridHelper(180, 36, 0x334155, 0x1e293b);
  private starfield: THREE.Points;

  private simTime = 0;
  private isPlaying = true;
  private simSpeed = 1.0;
  private editMode = false;
  private selectedId: string | null = null;
  private renderProfile: LivingAllRenderProfileId = 'astronomical_realism';
  private animationLod: AnimationLodTier = 'high_fidelity';
  private readonly loadCoordinator = new LocationLoadCoordinator();

  private onTransformCommitted?: (id: string, pos: [number, number, number], rotDeg: [number, number, number], scale: number) => void;
  private onStarLongPress?: (starId: string) => void;
  private onEntitySpawned?: (entityId: string) => void;
  private onClearSelection?: () => void;

  // Long-press detection state
  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private pressStartXY: [number, number] = [0, 0];

  constructor(private readonly hostEl: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setSize(hostEl.clientWidth || window.innerWidth, hostEl.clientHeight || window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(
      45,
      (hostEl.clientWidth || window.innerWidth) / Math.max(1, hostEl.clientHeight || window.innerHeight),
      0.05,
      80000,
    );
    this.camera.position.set(0, 75, 130);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.addEventListener('start', () => {
      this.cameraDirector.state.aimId = null;
      this.cameraDirector.state.anchorId = null;
    });

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.addEventListener('dragging-changed', (ev) => {
      this.controls.enabled = !ev.value;
      if (!ev.value && this.selectedId) {
        const obj = this.transformControls.object;
        if (obj) {
          this.onTransformCommitted?.(
            this.selectedId,
            [Number(obj.position.x.toFixed(2)), Number(obj.position.y.toFixed(2)), Number(obj.position.z.toFixed(2))],
            [
              Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(1)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(1)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(1)),
            ],
            Number(obj.scale.x.toFixed(3)),
          );
        }
      }
    });

    this.scene.background = new THREE.Color(0x03050a);
    this.envRenderTarget = this.createSpaceEnvironmentMap();
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.add(this.ambientLight);

    const nebTex = createNebulaBackdropTexture();
    this.nebulaDome = new THREE.Mesh(
      new THREE.SphereGeometry(24000, 32, 20),
      new THREE.MeshBasicMaterial({ map: nebTex, side: THREE.BackSide, depthWrite: false, transparent: true, opacity: 0.72 }),
    );
    this.scene.add(this.nebulaDome);

    this.starfield = this.buildStarfield();
    this.scene.add(this.starfield);

    const initW = hostEl.clientWidth || window.innerWidth;
    const initH = Math.max(1, hostEl.clientHeight || window.innerHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.36, 0.54, 0.85);
    this.composer.addPass(this.bloomPass);
    this.cinematicGradePass = createCinematicGradePass();
    this.composer.addPass(this.cinematicGradePass);
    this.composer.addPass(new OutputPass());

    this.authoringGroup.add(this.gridHelper);
    this.authoringGroup.visible = false;
    this.scene.add(this.authoringGroup);
    this.scene.add(this.transformControls.getHelper());
    this.transformControls.getHelper().visible = false;

    this.bindLongPress();
  }

  private bindLongPress(): void {
    const dom = this.renderer.domElement;
    const cancel = () => {
      if (this.pressTimer) {
        clearTimeout(this.pressTimer);
        this.pressTimer = null;
      }
    };
    dom.addEventListener('pointerdown', (e) => {
      this.pressStartXY = [e.clientX, e.clientY];
      cancel();
      this.pressTimer = setTimeout(() => {
        const rect = dom.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        const ray = new THREE.Raycaster();
        ray.setFromCamera(ndc, this.camera);
        for (const [starId, s] of this.stars.entries()) {
          const hits = ray.intersectObject(s.rig.group, true);
          if (hits.length > 0) {
            this.onStarLongPress?.(starId);
            break;
          }
        }
      }, 650);
    });
    dom.addEventListener('pointermove', (e) => {
      if (Math.hypot(e.clientX - this.pressStartXY[0], e.clientY - this.pressStartXY[1]) > 8) cancel();
    });
    dom.addEventListener('pointerup', (e) => {
      cancel();
      if (this.transformControls.dragging) return;
      const dist = Math.hypot(e.clientX - this.pressStartXY[0], e.clientY - this.pressStartXY[1]);
      if (dist > 5) return;

      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const targets: THREE.Object3D[] = [
        ...Array.from(this.stars.values(), (s) => s.rig.group),
        ...Array.from(this.bodies.values(), (b) => b.rig.group),
        ...Array.from(this.entities.values(), (ent) => ent.visual.group),
        ...Array.from(this.zipGates.values(), (g) => g.group),
      ];
      if (ray.intersectObjects(targets, true).length === 0) {
        this.releaseFocus();
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          document.activeElement.blur();
        }
        this.onClearSelection?.();
      }
    });
    dom.addEventListener('pointercancel', cancel);
  }

  private createSpaceEnvironmentMap(): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x03060d);
    const warm = new THREE.Mesh(new THREE.SphereGeometry(6, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffd28e }));
    warm.position.set(24, 6, -12);
    const azure = new THREE.Mesh(new THREE.SphereGeometry(8, 12, 12), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    azure.position.set(-22, -10, 18);
    envScene.add(warm, azure);
    const rt = pmrem.fromScene(envScene, 0.04);
    warm.geometry.dispose();
    (warm.material as THREE.Material).dispose();
    azure.geometry.dispose();
    (azure.material as THREE.Material).dispose();
    pmrem.dispose();
    return rt;
  }

  private buildStarfield(): THREE.Points {
    const count = 4200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const palette = [
      new THREE.Color(0xf1f5f9),
      new THREE.Color(0x93c5fd),
      new THREE.Color(0xfde68a),
      new THREE.Color(0xfdba74),
    ];
    for (let i = 0; i < count; i++) {
      const r = 1400 + Math.random() * 2600;
      const theta = Math.random() * Math.PI * 2;
      const bandBias = i < count * 0.38 ? (Math.random() - 0.5) * 0.45 : Math.acos(2 * Math.random() - 1) - Math.PI / 2;
      const phi = Math.PI / 2 + bandBias;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const mag = Math.pow(Math.random(), 1.9);
      const lum = 0.62 + mag * 0.88;
      sizes[i] = 1.6 + mag * 3.4;
      const c = palette[i % palette.length];
      col[i * 3] = c.r * lum;
      col[i * 3 + 1] = c.g * lum;
      col[i * 3 + 2] = c.b * lum;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const pixelRatio = this.renderer.getPixelRatio();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: pixelRatio } },
      vertexShader: `
        uniform float uPixelRatio;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio, 1.6 * uPixelRatio, 7.0 * uPixelRatio);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 3.6);
          float halo = (1.0 - d) * 0.5;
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

  public mount(): void {
    if (!this.renderer.domElement.parentElement) {
      this.hostEl.appendChild(this.renderer.domElement);
    }
    this.resize();
  }

  public unmount(): void {
    this.renderer.domElement.remove();
  }

  public resize(): void {
    const w = this.hostEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.hostEl.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  public setOnTransformCommitted(
    cb: (id: string, pos: [number, number, number], rotDeg: [number, number, number], scale: number) => void,
  ): void {
    this.onTransformCommitted = cb;
  }

  public setOnStarLongPress(cb: (starId: string) => void): void {
    this.onStarLongPress = cb;
  }

  public setOnEntitySpawned(cb: (entityId: string) => void): void {
    this.onEntitySpawned = cb;
  }

  public setOnClearSelection(cb: () => void): void {
    this.onClearSelection = cb;
  }

  public releaseFocus(): void {
    this.cameraDirector.state.aimId = null;
    this.cameraDirector.state.anchorId = null;
    this.selectObject(null);
    this.controls.enabled = true;
  }

  public setRenderProfile(profileId: LivingAllRenderProfileId): void {
    this.renderProfile = profileId;
    applyRenderProfile(profileId, this.renderer, this.scene, this.ambientLight);
    const autoLod: AnimationLodTier =
      profileId === 'low_resource'
        ? 'low_resource'
        : profileId === 'asset_inspection'
        ? 'balanced'
        : 'high_fidelity';
    this.setAnimationLod(autoLod);
  }

  public getRenderProfile(): LivingAllRenderProfileId {
    return this.renderProfile;
  }

  public setAnimationLod(lod: AnimationLodTier): void {
    this.animationLod = lod;
    this.entities.forEach((ent) => {
      ent.visual.animator?.setAnimationLod(lod);
    });
  }

  public getAnimationLod(): AnimationLodTier {
    return this.animationLod;
  }

  public getEntityAnimator(entityId: string): EntityAnimatorHandle | null {
    return this.entities.get(entityId)?.visual.animator ?? null;
  }

  public setEditMode(enabled: boolean): void {
    this.editMode = enabled;
    this.authoringGroup.visible = enabled;
    this.bodies.forEach((b) => { b.orbitLine.visible = enabled; });
    if (!enabled) {
      this.transformControls.detach();
      this.transformControls.getHelper().visible = false;
    } else if (this.selectedId) {
      this.selectObject(this.selectedId);
    }
  }

  public setGizmoMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.transformControls.setMode(mode);
  }

  public setPlayback(playing: boolean, speed?: number): void {
    this.isPlaying = playing;
    if (typeof speed === 'number') this.simSpeed = speed;
  }

  public getPlayback(): { playing: boolean; speed: number; simTime: number } {
    return { playing: this.isPlaying, speed: this.simSpeed, simTime: this.simTime };
  }

  public registerExternalGlb(assetKey: string, blobUrl: string): void {
    this.externalUrls.set(assetKey, blobUrl);
  }

  public async loadSystem(sys: StarSystemDefinition): Promise<void> {
    const token = this.loadCoordinator.beginLoad(sys.id);
    this.clearSystem();
    const extSys = sys as LivingAllExtendedSystem;
    this.system = extSys;
    this.simTime = 0;
    this.scenarioDirector.reset();

    // Restore embedded Base64 GLB assets if present
    for (const emb of extSys.locationMeta?.embeddedAssets || []) {
      if (!this.externalUrls.has(emb.assetKey)) {
        this.externalUrls.set(emb.assetKey, decodeBase64GlbToBlobUrl(emb));
      }
    }

    const collapsed = Boolean(extSys.locationMeta?.starCollapsed);
    const starsilkOn = extSys.locationMeta?.starsilkEnabled !== false && !collapsed;

    for (const s of sys.stars) {
      if (collapsed) {
        const bh = createBlackHoleRig(s.radius, s.position);
        this.scene.add(bh.group);
        this.blackHoles.set(s.id, bh);
      } else {
        const rig = createStarVisual(s);
        this.scene.add(rig.group);
        this.stars.set(s.id, { cfg: s, rig });
        if (starsilkOn) {
          const ribbon = createStarsilkRibbon(s.radius, sys.seed);
          this.scene.add(ribbon.group);
          this.ribbons.set(s.id, ribbon);
        }
      }
    }

    for (const b of sys.bodies) {
      const rig = createPlanetVisual(b);
      const pts = sampleOrbitTrajectory(b.orbit, 96).map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const orbitLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.3 }),
      );
      orbitLine.visible = this.editMode;
      this.scene.add(rig.group, orbitLine);
      this.bodies.set(b.id, { cfg: b, rig, orbitLine });
    }

    for (const g of extSys.locationMeta?.zipGates || []) {
      const gateRig = createZipGateRig(g);
      if (collapsed) gateRig.setState('unavailable');
      this.scene.add(gateRig.group);
      this.zipGates.set(g.id, gateRig);
    }

    for (const e of sys.entities) {
      if (!this.loadCoordinator.isCurrent(token)) return;
      await this.spawnEntity(e, token);
    }

    if (!this.loadCoordinator.isCurrent(token)) return;
    this.updateOrbitsAndAttachments(0);
    if (sys.bookmarks[0]) {
      this.cameraDirector.applyBookmark(sys.bookmarks[0], this.camera, this.controls.target);
    }
  }

  public async spawnEntity(e: SceneEntityConfig, token?: LocationLoadToken): Promise<void> {
    const extUrl = e.externalGlbName ? this.externalUrls.get(e.externalGlbName) : undefined;
    const visual = await loadWorldbuilderEntity(e, extUrl);
    if (token && !this.loadCoordinator.isCurrent(token)) {
      visual.dispose();
      return;
    }
    visual.group.scale.setScalar(e.scale);
    visual.group.visible = e.visible;
    visual.animator?.setAnimationLod(this.animationLod);
    const effect = new WorldbuilderCausalEffect(e.effectColor || '#38bdf8');
    this.scene.add(visual.group, effect.worldGroup);
    this.entities.set(e.id, { cfg: e, visual, effect });
    this.onEntitySpawned?.(e.id);
  }

  /**
   * Star Knife: Immediately collapses the star into a persistent Black Hole,
   * withdraws Starsilk, invalidates local Zip Gates, and halts civilization lights/traffic.
   */
  public triggerStarKnifeCollapse(): boolean {
    if (!this.system || this.system.isCanon) return false;
    if (!this.system.locationMeta) {
      this.system.locationMeta = {
        schema: 'starsilk-location/1',
        locationScale: 'star_system',
        starsilkEnabled: true,
        starCollapsed: false,
        zipGates: [],
        embeddedAssets: [],
      };
    }
    if (this.system.locationMeta.starCollapsed) return false;
    this.preCollapseSnapshot = JSON.stringify(this.system);

    // Capture current world positions before reload so every object spirals in from where it was
    const prevWorldPos = new Map<string, THREE.Vector3>();
    const tmp = new THREE.Vector3();
    this.bodies.forEach((b, id) => { b.rig.group.getWorldPosition(tmp); prevWorldPos.set(id, tmp.clone()); });
    this.entities.forEach((e, id) => { e.visual.group.getWorldPosition(tmp); prevWorldPos.set(id, tmp.clone()); });
    this.zipGates.forEach((g, id) => { g.group.getWorldPosition(tmp); prevWorldPos.set(id, tmp.clone()); });

    this.system.locationMeta.starCollapsed = true;
    this.system.locationMeta.starsilkEnabled = false;
    this.collapseElapsed = 0;
    this.destructionStats = { bodiesConsumed: 0, entitiesConsumed: 0, gatesConsumed: 0 };

    for (const b of this.system.bodies) {
      b.inhabitedLights = false;
      b.scarLevel = 1.0;
    }
    for (const g of this.system.locationMeta.zipGates) {
      g.state = 'unavailable';
    }
    void this.loadSystem(this.system).then(() => {
      this.initInfallTracks(prevWorldPos);
    });
    return true;
  }

  private initInfallTracks(prevWorldPos: Map<string, THREE.Vector3>): void {
    this.infallTracks.clear();
    const starCenter = this.system?.stars[0]?.position ? new THREE.Vector3(...this.system.stars[0].position) : new THREE.Vector3();
    const addTrack = (id: string, fallbackPos: THREE.Vector3, colorHex: number) => {
      const p = (prevWorldPos.get(id) || fallbackPos).clone().sub(starCenter);
      const r = Math.max(8, Math.hypot(p.x, p.z));
      const angle = Math.atan2(p.z, p.x);
      this.infallTracks.set(id, {
        r,
        angle,
        y: p.y,
        angularVel: 0.75 + Math.random() * 0.45,
        radialVel: Math.max(3.5, r / 9.5),
        consumed: false,
        colorHex,
      });
    };

    this.bodies.forEach((b, id) => {
      addTrack(id, b.rig.group.position, new THREE.Color(b.cfg.primaryColor).getHex());
    });
    this.zipGates.forEach((g, id) => {
      addTrack(id, g.group.position, 0x38bdf8);
    });
    this.entities.forEach((e, id) => {
      addTrack(id, e.visual.group.position, 0xff5a36);
    });
  }

  public restorePreCollapseCheckpoint(): LivingAllExtendedSystem | null {
    if (!this.preCollapseSnapshot) return null;
    const restored = JSON.parse(this.preCollapseSnapshot) as LivingAllExtendedSystem;
    this.preCollapseSnapshot = null;
    this.infallTracks.clear();
    this.collapseElapsed = 0;
    this.destructionStats = { bodiesConsumed: 0, entitiesConsumed: 0, gatesConsumed: 0 };
    void this.loadSystem(restored);
    return restored;
  }

  public hasPreCollapseCheckpoint(): boolean {
    return this.preCollapseSnapshot !== null;
  }

  public traverseEntityThroughGate(entityId: string, gateId: string): { ok: boolean; reason?: string } {
    const ent = this.entities.get(entityId);
    const gate = this.zipGates.get(gateId);
    if (!ent || !gate || !this.system?.locationMeta) {
      return { ok: false, reason: 'Entity or gate not found.' };
    }
    const res = traverseHookshotGate(gate.cfg, this.system.locationMeta.zipGates);
    if (!res.ok || !res.destinationGate) return { ok: false, reason: res.reason };

    gate.setState('traversal');
    const destRig = this.zipGates.get(res.destinationGate.id);
    destRig?.setState('traversal');

    const destPos = new THREE.Vector3();
    destRig?.group.getWorldPosition(destPos);
    ent.cfg.coordFrame = 'world';
    ent.cfg.parentId = undefined;
    ent.cfg.position = [destPos.x + 3.5, destPos.y, destPos.z + 3.5];
    ent.visual.group.position.set(...ent.cfg.position);
    return { ok: true };
  }

  public syncSystemConfigs(sys: StarSystemDefinition): void {
    this.system = sys as LivingAllExtendedSystem;
    for (const b of sys.bodies) {
      const runtime = this.bodies.get(b.id);
      if (runtime) {
        runtime.cfg = b;
        runtime.rig.applyConfig(b);
      }
    }
    for (const e of sys.entities) {
      const runtime = this.entities.get(e.id);
      if (runtime) {
        runtime.cfg = e;
        runtime.visual.group.visible = e.visible;
        runtime.visual.group.scale.setScalar(e.scale);
        if (e.coordFrame === 'world' || e.coordFrame === 'parent-local') {
          runtime.visual.group.position.set(...e.position);
          runtime.visual.group.rotation.set(
            THREE.MathUtils.degToRad(e.rotationDeg[0]),
            THREE.MathUtils.degToRad(e.rotationDeg[1]),
            THREE.MathUtils.degToRad(e.rotationDeg[2]),
          );
        }
      }
    }
  }

  public selectObject(id: string | null): void {
    this.selectedId = id;
    if (!this.editMode || !id) {
      this.transformControls.detach();
      this.transformControls.getHelper().visible = false;
      return;
    }
    const obj =
      this.stars.get(id)?.rig.group ||
      this.bodies.get(id)?.rig.group ||
      this.entities.get(id)?.visual.group ||
      this.zipGates.get(id)?.group;
    if (obj) {
      this.transformControls.attach(obj);
      this.transformControls.getHelper().visible = true;
    }
  }

  public resolveWorldPosition = (id: string, out: THREE.Vector3): boolean => {
    const obj =
      this.stars.get(id)?.rig.group ||
      this.blackHoles.get(id)?.group ||
      this.bodies.get(id)?.rig.group ||
      this.entities.get(id)?.visual.group ||
      this.zipGates.get(id)?.group;
    if (!obj) return false;
    obj.getWorldPosition(out);
    return true;
  };

  public update(dt: number): void {
    const stepDt = this.isPlaying ? dt * this.simSpeed : 0;
    this.simTime += stepDt;

    if (this.system) {
      this.scenarioDirector.step(this.simTime, this.system, {
        onTriggerEffect: (targetId, enabled, intensity) => {
          const ent = this.entities.get(targetId);
          if (ent) {
            ent.cfg.effectEnabled = enabled;
            ent.cfg.effectIntensity = intensity;
          }
        },
        onMutatePlanet: (targetId, delta) => {
          const b = this.bodies.get(targetId);
          if (b) {
            b.cfg.scarLevel = Math.min(1, b.cfg.scarLevel + delta);
            b.rig.applyConfig(b.cfg);
          }
        },
        onPlayCameraSequence: (seqId) => {
          const seq = this.system?.sequences.find((s) => s.id === seqId);
          if (seq) this.cameraDirector.playSequence(seq);
        },
      });
    }

    this.updateOrbitsAndAttachments(stepDt);

    const primaryStarPos = new THREE.Vector3();
    const firstStar = this.stars.values().next().value;
    if (firstStar) primaryStarPos.copy(firstStar.rig.group.position);

    this.stars.forEach((s, id) => {
      s.rig.update(this.simTime);
      this.ribbons.get(id)?.update(this.simTime, s.rig.group.position);
    });
    this.blackHoles.forEach((bh) => bh.update(this.simTime, dt));
    this.zipGates.forEach((g) => g.update(this.simTime));
    this.bodies.forEach((b) => b.rig.update(stepDt, this.simTime, primaryStarPos));

    const collapsed = Boolean(this.system?.locationMeta?.starCollapsed);
    if (collapsed) {
      this.collapseElapsed += dt;
      this.stepGravitationalDestruction(dt);
    }
    const tmpOrigin = new THREE.Vector3();
    this.entities.forEach((ent) => {
      if (!collapsed) ent.visual.animator?.update(stepDt);
      ent.visual.group.getWorldPosition(tmpOrigin);
      ent.effect.update(
        dt,
        this.simTime,
        tmpOrigin,
        !collapsed && ent.cfg.effectEnabled && ent.cfg.visible,
        ent.cfg.effectIntensity,
        ent.cfg.effectReach,
        ent.cfg.effectColor,
      );
    });

    this.cameraDirector.update(dt, this.camera, this.controls.target, this.resolveWorldPosition);
    this.controls.update();

    if (collapsed && this.collapseElapsed < 2.0 && !prefersReducedMotion()) {
      const shake = (1 - this.collapseElapsed / 2.0) * 0.45;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
    }

    if (this.renderProfile === 'low_resource') {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.cinematicGradePass.uniforms.uTime.value = this.simTime;
      this.composer.render();
    }

    (window as unknown as Record<string, unknown>).__WORLDBUILDER_DEBUG__ = {
      systemId: this.system?.id ?? null,
      editMode: this.editMode,
      starCollapsed: collapsed,
      collapseElapsed: Number(this.collapseElapsed.toFixed(2)),
      destructionStats: {
        ...this.destructionStats,
        totalDestroyed:
          this.destructionStats.bodiesConsumed +
          this.destructionStats.entitiesConsumed +
          this.destructionStats.gatesConsumed,
      },
      zipGates: this.zipGates.size,
      renderProfile: this.renderProfile,
      animationLod: this.animationLod,
      animatedEntityCount: Array.from(this.entities.values()).filter((e) => Boolean(e.visual.animator)).length,
      simTime: Number(this.simTime.toFixed(2)),
      stars: this.stars.size,
      bodies: this.bodies.size,
      entities: this.entities.size,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
    };
  }

  private stepGravitationalDestruction(dt: number): void {
    const bh = this.blackHoles.values().next().value as BlackHoleRig | undefined;
    const starRadius = this.system?.stars[0]?.radius ?? 10;
    const horizonR = starRadius * 1.05;
    const bhCenter = bh ? bh.group.position : new THREE.Vector3();

    const advanceTrack = (
      id: string,
      obj: THREE.Object3D,
      baseScale: number,
      onConsume: () => void,
    ) => {
      const tr = this.infallTracks.get(id);
      if (!tr || tr.consumed) return;
      // Accelerating spiral infall
      tr.radialVel += dt * (4.5 + (starRadius * 3.5) / Math.max(2, tr.r));
      tr.angularVel += dt * (1.2 + (starRadius * 1.8) / Math.max(2, tr.r));
      tr.r = Math.max(0, tr.r - tr.radialVel * dt);
      tr.angle += tr.angularVel * dt;
      tr.y *= Math.max(0, 1 - dt * 1.2);

      obj.position.set(
        bhCenter.x + Math.cos(tr.angle) * tr.r,
        bhCenter.y + tr.y,
        bhCenter.z + Math.sin(tr.angle) * tr.r,
      );
      obj.lookAt(bhCenter);

      // Tidal spaghettification stretch near the horizon
      if (tr.r < horizonR * 3.4) {
        const stretch = 1 + (1 - tr.r / (horizonR * 3.4)) * 2.6;
        const squash = Math.max(0.25, 1 / Math.sqrt(stretch));
        obj.scale.set(baseScale * squash, baseScale * squash, baseScale * stretch);
      }

      if (tr.r <= horizonR) {
        tr.consumed = true;
        obj.visible = false;
        bh?.absorbDebrisBurst(obj.position, tr.colorHex);
        onConsume();
      }
    };

    this.bodies.forEach((b, id) => {
      b.orbitLine.visible = false;
      advanceTrack(id, b.rig.group, 1, () => {
        this.destructionStats.bodiesConsumed++;
      });
    });
    this.zipGates.forEach((g, id) => {
      advanceTrack(id, g.group, g.cfg.scale, () => {
        this.destructionStats.gatesConsumed++;
      });
    });
    this.entities.forEach((e, id) => {
      advanceTrack(id, e.visual.group, e.cfg.scale, () => {
        this.destructionStats.entitiesConsumed++;
      });
    });
  }

  private updateOrbitsAndAttachments(_stepDt: number): void {
    const parentPos = new THREE.Vector3();
    const collapsed = Boolean(this.system?.locationMeta?.starCollapsed);
    if (collapsed) return; // Gravitational infall takes over all orbital transforms

    for (const kind of ['planet', 'moon'] as const) {
      this.bodies.forEach((b) => {
        if (b.cfg.kind !== kind) return;
        if (!this.resolveWorldPosition(b.cfg.orbit.parentId, parentPos)) parentPos.set(0, 0, 0);
        const pt = evaluateEllipticalOrbitPoint(b.cfg.orbit, this.simTime);
        b.rig.group.position.set(parentPos.x + pt.x, parentPos.y + pt.y, parentPos.z + pt.z);
        b.orbitLine.position.copy(parentPos);
      });
    }

    this.zipGates.forEach((g) => {
      if (g.cfg.parentId && this.resolveWorldPosition(g.cfg.parentId, parentPos)) {
        g.group.position.set(
          parentPos.x + g.cfg.position[0],
          parentPos.y + g.cfg.position[1],
          parentPos.z + g.cfg.position[2],
        );
      }
    });

    if (collapsed) return; // Halted civilization/orbital activity on collapse

    this.entities.forEach((ent) => {
      const c = ent.cfg;
      if (c.coordFrame === 'orbital' && c.parentId && this.resolveWorldPosition(c.parentId, parentPos)) {
        const r = c.orbitalRadius ?? 10;
        const angle = (c.orbitalPhase ?? 0) + this.simTime * (c.orbitalSpeed ?? 0.25);
        ent.visual.group.position.set(
          parentPos.x + Math.cos(angle) * r,
          parentPos.y + (c.position[1] || 0),
          parentPos.z + Math.sin(angle) * r,
        );
        ent.visual.group.lookAt(parentPos);
      } else if (c.coordFrame === 'surface-latlon' && c.parentId) {
        const body = this.bodies.get(c.parentId);
        if (body) {
          const lat = THREE.MathUtils.degToRad(c.position[0]);
          const lon = THREE.MathUtils.degToRad(c.position[1]) + body.rig.surfaceMesh.rotation.y;
          const alt = body.cfg.radius + (c.position[2] || 0.6);
          body.rig.group.getWorldPosition(parentPos);
          ent.visual.group.position.set(
            parentPos.x + alt * Math.cos(lat) * Math.cos(lon),
            parentPos.y + alt * Math.sin(lat),
            parentPos.z + alt * Math.cos(lat) * Math.sin(lon),
          );
          ent.visual.group.lookAt(parentPos);
        }
      } else if (c.coordFrame === 'parent-local' && c.parentId && this.resolveWorldPosition(c.parentId, parentPos)) {
        ent.visual.group.position.set(
          parentPos.x + c.position[0],
          parentPos.y + c.position[1],
          parentPos.z + c.position[2],
        );
      }
    });
  }

  public capturePng(): void {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.system?.id || 'starsilk-scene'}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  public addZipGate(gate: ZipGateConfig): void {
    if (!this.system) return;
    if (!this.system.locationMeta) {
      this.system.locationMeta = {
        schema: 'starsilk-location/1',
        locationScale: 'orbital_region',
        starsilkEnabled: true,
        starCollapsed: false,
        zipGates: [],
        embeddedAssets: [],
      };
    }
    this.system.locationMeta.zipGates.push(gate);
    const rig = createZipGateRig(gate);
    this.scene.add(rig.group);
    this.zipGates.set(gate.id, rig);
  }

  public clearSystem(): void {
    this.transformControls.detach();
    this.infallTracks.clear();
    this.collapseElapsed = 0;
    this.stars.forEach((s) => { this.scene.remove(s.rig.group); s.rig.dispose(); });
    this.stars.clear();
    this.ribbons.forEach((r) => { this.scene.remove(r.group); r.dispose(); });
    this.ribbons.clear();
    this.blackHoles.forEach((b) => { this.scene.remove(b.group); b.dispose(); });
    this.blackHoles.clear();
    this.zipGates.forEach((g) => { this.scene.remove(g.group); g.dispose(); });
    this.zipGates.clear();
    this.bodies.forEach((b) => {
      this.scene.remove(b.rig.group, b.orbitLine);
      b.rig.dispose();
      b.orbitLine.geometry.dispose();
      (b.orbitLine.material as THREE.Material).dispose();
    });
    this.bodies.clear();
    this.entities.forEach((e) => {
      this.scene.remove(e.visual.group, e.effect.worldGroup);
      e.visual.dispose();
      e.effect.dispose();
    });
    this.entities.clear();
  }

  public dispose(): void {
    this.clearSystem();
    this.envRenderTarget.dispose();
    this.nebulaDome.geometry.dispose();
    (this.nebulaDome.material as THREE.Material).dispose();
    this.composer.dispose();
    this.gridHelper.geometry.dispose();
    (this.gridHelper.material as THREE.Material).dispose();
    this.starfield.geometry.dispose();
    (this.starfield.material as THREE.Material).dispose();
    this.transformControls.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
