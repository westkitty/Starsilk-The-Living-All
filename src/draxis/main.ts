import { registerOfflineSupport } from '../livingAll/offlineSupport';
import './draxis.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { optimizeModelForRendering } from '../visual/renderBudget';
import { StellarLightRig } from '../visual/lightRig';
import { LINER_LENGTH_METERS, createLinerGeometry } from '../visual/scaleAndDepth';
import { applyMaterialStandard, materialFamilyFor, type EmissiveChannel } from '../visual/materialStandard';
import {
  DRAXIS_ARCHETYPES,
  DRAXIS_CATALOG_CONFLICT,
  DRAXIS_REGISTRY,
  getDraxisEntry,
  getVariantsForCode,
  type DraxisEnvironmentId,
  type DraxisModelEntry,
  type DraxisSemanticAnimation,
} from './draxisRegistry';
import { DraxisAnimator } from './draxisAnimator';
import type { AnimationLodTier } from '../cartographer/entityArticulation';
import {
  DRAXIS_SCALE_PRESETS,
  computeEffectiveCreatureScale,
  loadSavedModelScale,
  saveModelScale,
  scaleToSlider,
  sliderToScale,
  validateScaleValue,
  type DraxisScaleMode,
  type DraxisScaleState,
} from './draxisScale';
import { DraxisEffectController } from './draxisEffects';
import { DRAXIS_ENVIRONMENTS, DraxisEnvironmentSystem } from './draxisEnvironments';
import {
  DraxisDiagnosticsController,
  getCameraOffsetForPreset,
  type DraxisCameraPreset,
  type DraxisDiagnosticMode,
  type DraxisIsolationMode,
  type DraxisLightingPreset,
} from './draxisDiagnostics';
import {
  loadReviewMap,
  loadSavedPresets,
  saveReviewRecord,
  saveScenePresetLocal,
  validateScenePreset,
  type DraxisReviewRecord,
  type DraxisReviewStatus,
  type DraxisScenePreset,
} from './draxisPresetsAndReview';
import { AnatomyTheaterUi } from './theater/anatomyTheaterUi';

type LabMode = 'inspect' | 'environment' | 'compare' | 'theater' | 'sandbox';

interface SandboxItem {
  uid: string;
  modelId: string;
  position: [number, number, number];
  rotationY: number;
  scale: number;
  animation: DraxisSemanticAnimation;
  effectsEnabled: boolean;
  root: THREE.Object3D | null;
  rawExtent: number;
  animator: DraxisAnimator;
  effects: DraxisEffectController;
}

const loader = new GLTFLoader();

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mat) => mat?.dispose());
    }
  });
}

function measureExtent(root: THREE.Object3D): { maxExtent: number; size: THREE.Vector3; center: THREE.Vector3 } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (box.isEmpty()) {
    return { maxExtent: 2, size: new THREE.Vector3(2, 2, 2), center: new THREE.Vector3() };
  }
  box.getSize(size);
  box.getCenter(center);
  return { maxExtent: Math.max(0.05, size.x, size.y, size.z), size, center };
}

function downloadBlob(filename: string, content: BlobPart, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class DraxisLabApp {
  private rootEl: HTMLElement;
  private mode: LabMode = 'inspect';
  private selectedEntry: DraxisModelEntry = DRAXIS_REGISTRY.find((e) => e.code === '029') || DRAXIS_REGISTRY[0];
  private compareEntry: DraxisModelEntry = DRAXIS_REGISTRY.find((e) => e.code === '044') || DRAXIS_REGISTRY[1];

  // Primary 3D viewport
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private perspCam: THREE.PerspectiveCamera;
  private orthoCam: THREE.OrthographicCamera;
  private activeCam: THREE.Camera;
  private useOrtho = false;
  private controls: OrbitControls;

  // Secondary Compare viewport
  private compareRenderer: THREE.WebGLRenderer | null = null;
  private compareScene = new THREE.Scene();
  private compareCam: THREE.PerspectiveCamera;
  private compareControls: OrbitControls | null = null;
  private compareSynced = true;
  private compareModelRoot: THREE.Object3D | null = null;
  private compareAnimator: DraxisAnimator | null = null;

  // Lighting & helpers
  private keyLight = new THREE.DirectionalLight(0xfff4e6, 2.1);
  private fillLight = new THREE.DirectionalLight(0x60a5fa, 0.85);
  private ambientLight = new THREE.AmbientLight(0x334155, 0.75);
  private gridHelper = new THREE.GridHelper(24, 24, 0x334155, 0x1e293b);
  private axesHelper = new THREE.AxesHelper(4);
  private showGrid = true;
  private showAxes = false;
  private turntable = false;
  private turntableSpeed = 0.45;

  // Primary specimen state
  private primaryContainer = new THREE.Group();
  private primaryModelRoot: THREE.Object3D | null = null;
  private primaryRawExtent = 2;
  private primaryAnimator = new DraxisAnimator('orbital_titan');
  private primaryEffects = new DraxisEffectController();
  private diagnostics = new DraxisDiagnosticsController();
  private envSystem = new DraxisEnvironmentSystem();

  private diagnosticMode: DraxisDiagnosticMode = 'textured';
  private isolationMode: DraxisIsolationMode = 'full';
  private lightingPreset: DraxisLightingPreset = 'in_situ';
  private readonly lightRig = new StellarLightRig();
  /** Scale witness: a 400 m liner at true relative size beside the creature (environment lab). */
  private readonly scaleWitness = new THREE.Mesh(
    createLinerGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xd6dee9, roughness: 0.4, metalness: 0.6, emissive: 0x9fe8ff, emissiveIntensity: 0.25 }),
  );
  private inSituEnv: THREE.WebGLRenderTarget | null = null;

  private scaleState: DraxisScaleState = {
    mode: 'normalized',
    instanceMultiplier: 1.0,
    environmentScale: 1.0,
    planetRadiusUnits: 12,
    locked: false,
  };

  // Multi-Drakken Sandbox
  private sandboxGroup = new THREE.Group();
  private sandboxItems: SandboxItem[] = [];
  private selectedSandboxUid: string | null = null;

  // Filters & Reviews
  private searchQuery = '';
  private filterFamily = 'ALL';
  private filterCanon = 'ALL';
  private filterEnv = 'ALL';
  private reviewMap: Record<string, DraxisReviewRecord> = loadReviewMap();

  private lastTime = performance.now();
  private simClock = 0;
  private fps = 60;
  private loadToken = 0;

  // Comparative Anatomy Theater (owns its own renderer only while active)
  private theater: AnatomyTheaterUi | null = null;

  constructor(rootEl: HTMLElement) {
    this.rootEl = rootEl;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.perspCam = new THREE.PerspectiveCamera(45, 1, 0.05, 50000);
    this.perspCam.position.set(6, 4, 8);
    this.orthoCam = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.05, 50000);
    this.orthoCam.position.copy(this.perspCam.position);
    this.activeCam = this.perspCam;

    this.controls = new OrbitControls(this.perspCam, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    this.compareCam = new THREE.PerspectiveCamera(45, 1, 0.05, 50000);
    this.compareCam.position.set(6, 4, 8);

    this.setupScenes();
    this.renderShell();
    this.mountPrimaryViewport();
    this.bindEvents();
    this.selectEntry(this.selectedEntry.id);
    this.animate();
  }

  private setupScenes(): void {
    this.scene.background = new THREE.Color(0x070a10);
    this.keyLight.position.set(8, 12, 10);
    this.fillLight.position.set(-10, -4, -8);
    this.gridHelper.position.y = -1.94;
    this.scene.add(
      this.ambientLight,
      this.keyLight,
      this.fillLight,
      this.gridHelper,
      this.axesHelper,
      this.envSystem.group,
      this.primaryContainer,
      this.primaryEffects.creatureLocalGroup,
      this.primaryEffects.worldSpaceGroup,
      this.primaryEffects.orbitalSpaceGroup,
      this.diagnostics.overlayGroup,
      this.sandboxGroup,
    );
    this.axesHelper.visible = this.showAxes;
    this.sandboxGroup.visible = false;
    this.applyLighting(this.lightingPreset);

    this.compareScene.background = new THREE.Color(0x070a10);
    this.compareScene.add(
      new THREE.AmbientLight(0x334155, 0.85),
      new THREE.DirectionalLight(0xfff4e6, 2.0).translateX(8).translateY(10).translateZ(8),
      new THREE.DirectionalLight(0x60a5fa, 0.8).translateX(-8).translateY(-4).translateZ(-8),
      new THREE.GridHelper(20, 20, 0x334155, 0x1e293b).translateY(-2),
    );
  }

  private renderShell(): void {
    this.rootEl.innerHTML = `
      <div class="draxis-shell">
        <header class="draxis-topbar">
          <div class="draxis-brand">
            <span>DRAXIS</span>
            <small>DRAKKEN ANATOMICAL ARCHIVE · ${DRAXIS_REGISTRY.length} MODELS (58 STRAINS + EGG + MOTHER + 5 VARIANTS)</small>
          </div>
          <div class="draxis-modes">
            <button class="mode-btn active" data-mode="inspect" type="button">Inspect</button>
            <button class="mode-btn" data-mode="environment" type="button">Environment Lab</button>
            <button class="mode-btn" data-mode="compare" type="button">Compare</button>
            <button class="mode-btn" data-mode="theater" type="button">Anatomy Theater</button>
            <button class="mode-btn" data-mode="sandbox" type="button">Multi-Drakken Sandbox</button>
            <a class="dx-btn" href="./index.html" style="text-decoration:none;">&larr; Fallenstar Simulator</a>
          </div>
        </header>
        <div class="draxis-body">
          <aside class="dx-sidebar">
            <div class="dx-filters">
              <input id="dx-search" class="dx-input" type="search" placeholder="Search code or strain name..." />
              <div class="dx-filter-row">
                <select id="dx-filter-family" class="dx-select">
                  <option value="ALL">All Families (8+Origin)</option>
                  ${DRAXIS_ARCHETYPES.map((a) => `<option value="${a.code}">${a.name}</option>`).join('')}
                  <option value="ORIGIN">Origin (Egg/Mother)</option>
                </select>
                <select id="dx-filter-canon" class="dx-select">
                  <option value="ALL">All Canon Status</option>
                  <option value="canon-core-35">Canon Core-35</option>
                  <option value="canon-locked-expansion">Canon Locked Exp</option>
                  <option value="provisional-expansion">Provisional Exp</option>
                  <option value="origin-companion">Origin Companion</option>
                  <option value="experimental-variant">Experimental Variant</option>
                </select>
              </div>
              <div class="dx-filter-row">
                <select id="dx-filter-env" class="dx-select">
                  <option value="ALL">All Environments</option>
                  ${DRAXIS_ENVIRONMENTS.map((e) => `<option value="${e.id}">${e.label}</option>`).join('')}
                </select>
                <div id="dx-count-badge" class="dx-mono" style="align-self:center;text-align:right;color:#7dd3fc;">65 / 65</div>
              </div>
              <div style="font-size:10px;color:#fbbf24;line-height:1.3;">
                Note (${DRAXIS_CATALOG_CONFLICT.id}): Integrated Compendium lists 60 entries (58 strains) vs 37/35 in later meta-canon. All preserved transparently.
              </div>
            </div>
            <div id="dx-archive-list" class="dx-list"></div>
          </aside>

          <main class="dx-viewport">
            <div id="dx-single-wrap" class="dx-canvas-wrap">
              <div class="dx-hud-overlay">
                <div id="dx-hud-left" class="dx-hud-card">Loading...</div>
                <div id="dx-hud-right" class="dx-hud-card">Scale: 1.00x · Mode: normalized</div>
              </div>
              <div id="dx-bottom-bar" class="dx-bottom-bar"></div>
            </div>
            <div id="dx-compare-wrap" class="dx-compare-split" style="display:none;">
              <div id="dx-cmp-left" class="dx-canvas-wrap"></div>
              <div id="dx-cmp-right" class="dx-canvas-wrap"></div>
            </div>
            <div id="dx-theater-wrap" class="dx-theater" style="display:none;"></div>
          </main>

          <aside id="dx-inspector" class="dx-inspector"></aside>
        </div>
      </div>
    `;
  }

  private mountPrimaryViewport(): void {
    const wrap = this.rootEl.querySelector('#dx-single-wrap') as HTMLElement;
    wrap.insertBefore(this.renderer.domElement, wrap.firstChild);
    this.resizeViewports();
  }

  private mountCompareViewport(): void {
    const left = this.rootEl.querySelector('#dx-cmp-left') as HTMLElement;
    const right = this.rootEl.querySelector('#dx-cmp-right') as HTMLElement;
    if (!this.compareRenderer) {
      this.compareRenderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
      this.compareRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.compareControls = new OrbitControls(this.compareCam, this.compareRenderer.domElement);
      this.compareControls.enableDamping = true;
    }
    if (this.renderer.domElement.parentElement !== left) {
      left.appendChild(this.renderer.domElement);
    }
    if (this.compareRenderer.domElement.parentElement !== right) {
      right.appendChild(this.compareRenderer.domElement);
    }
    this.resizeViewports();
  }

  private resizeViewports(): void {
    const target = this.renderer.domElement.parentElement;
    if (target) {
      const w = Math.max(100, target.clientWidth);
      const h = Math.max(100, target.clientHeight);
      this.renderer.setSize(w, h, false);
      this.perspCam.aspect = w / h;
      this.perspCam.updateProjectionMatrix();
      const halfH = 6;
      const halfW = halfH * (w / h);
      this.orthoCam.left = -halfW;
      this.orthoCam.right = halfW;
      this.orthoCam.top = halfH;
      this.orthoCam.bottom = -halfH;
      this.orthoCam.updateProjectionMatrix();
    }
    if (this.compareRenderer && this.compareRenderer.domElement.parentElement) {
      const cw = Math.max(100, this.compareRenderer.domElement.parentElement.clientWidth);
      const ch = Math.max(100, this.compareRenderer.domElement.parentElement.clientHeight);
      this.compareRenderer.setSize(cw, ch, false);
      this.compareCam.aspect = cw / ch;
      this.compareCam.updateProjectionMatrix();
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      this.resizeViewports();
      this.theater?.resize();
    });

    this.rootEl.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = (btn as HTMLElement).dataset.mode as LabMode;
        this.switchMode(m);
      });
    });

    (this.rootEl.querySelector('#dx-search') as HTMLInputElement).addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value.trim().toLowerCase();
      this.renderArchiveList();
    });
    (this.rootEl.querySelector('#dx-filter-family') as HTMLSelectElement).addEventListener('change', (e) => {
      this.filterFamily = (e.target as HTMLSelectElement).value;
      this.renderArchiveList();
    });
    (this.rootEl.querySelector('#dx-filter-canon') as HTMLSelectElement).addEventListener('change', (e) => {
      this.filterCanon = (e.target as HTMLSelectElement).value;
      this.renderArchiveList();
    });
    (this.rootEl.querySelector('#dx-filter-env') as HTMLSelectElement).addEventListener('change', (e) => {
      this.filterEnv = (e.target as HTMLSelectElement).value;
      this.renderArchiveList();
    });

    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (this.mode === 'theater' && this.theater?.handleKey(e.key)) {
        e.preventDefault();
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        this.primaryAnimator.setPlaying(!this.primaryAnimator.state.playing);
        this.renderBottomBar();
      } else if (e.key.toLowerCase() === 'r') {
        this.applyCameraPreset('reset');
      } else if (e.key.toLowerCase() === 't') {
        this.turntable = !this.turntable;
        this.renderBottomBar();
      }
    });
  }

  private switchMode(mode: LabMode): void {
    this.mode = mode;
    this.rootEl.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.mode === mode);
    });

    const singleWrap = this.rootEl.querySelector('#dx-single-wrap') as HTMLElement;
    const cmpWrap = this.rootEl.querySelector('#dx-compare-wrap') as HTMLElement;
    const theaterWrap = this.rootEl.querySelector('#dx-theater-wrap') as HTMLElement;

    if (mode !== 'theater' && this.theater?.isActive) {
      // Leaving the theater releases its models, overlays, renderer and WebGL context.
      this.theater.deactivate();
      theaterWrap.style.display = 'none';
    }

    if (mode === 'theater') {
      singleWrap.style.display = 'none';
      cmpWrap.style.display = 'none';
      theaterWrap.style.display = 'grid';
      this.ensureTheater(theaterWrap).activate();
    } else if (mode === 'compare') {
      singleWrap.style.display = 'none';
      cmpWrap.style.display = 'grid';
      this.mountCompareViewport();
      this.loadCompareModel(this.compareEntry);
    } else {
      cmpWrap.style.display = 'none';
      singleWrap.style.display = 'block';
      this.mountPrimaryViewport();
    }

    const isSandbox = mode === 'sandbox';
    this.primaryContainer.visible = !isSandbox;
    this.primaryEffects.creatureLocalGroup.visible = !isSandbox && this.isolationMode !== 'creature_only' && this.isolationMode !== 'environment_only';
    this.sandboxGroup.visible = isSandbox;

    if (mode === 'environment' && !this.selectedEntry.compatibleEnvironments.includes(this.envSystem.state.envId)) {
      this.envSystem.buildEnvironment(this.selectedEntry.compatibleEnvironments[0] || 'rocky_terrain');
    } else if (mode === 'inspect') {
      this.envSystem.buildEnvironment('neutral_chamber');
    }

    this.renderBottomBar();
    this.renderInspector();
  }

  private getFilteredEntries(): DraxisModelEntry[] {
    return DRAXIS_REGISTRY.filter((e) => {
      if (this.searchQuery) {
        const hay = `${e.code} ${e.name} ${e.family} ${e.subtype} ${e.affinity}`.toLowerCase();
        if (!hay.includes(this.searchQuery)) return false;
      }
      if (this.filterFamily !== 'ALL' && e.family !== this.filterFamily) return false;
      if (this.filterCanon !== 'ALL' && e.canonStatus !== this.filterCanon) return false;
      if (this.filterEnv !== 'ALL' && !e.compatibleEnvironments.includes(this.filterEnv as DraxisEnvironmentId)) return false;
      return true;
    });
  }

  private renderArchiveList(): void {
    const listEl = this.rootEl.querySelector('#dx-archive-list') as HTMLElement;
    const countEl = this.rootEl.querySelector('#dx-count-badge') as HTMLElement;
    const filtered = this.getFilteredEntries();
    countEl.textContent = `${filtered.length} / ${DRAXIS_REGISTRY.length}`;

    listEl.innerHTML = filtered
      .map((e) => {
        const active = e.id === this.selectedEntry.id ? 'active' : '';
        const badgeCls =
          e.canonStatus === 'experimental-variant'
            ? 'var'
            : e.canonStatus === 'provisional-expansion'
            ? 'prov'
            : 'canon';
        const rev = this.reviewMap[e.id]?.status;
        return `
          <button class="dx-item ${active}" data-id="${e.id}" type="button">
            <div class="dx-item-top">
              <span>${e.code} ${e.name}</span>
              <span class="badge ${badgeCls}">${e.canonStatus === 'experimental-variant' ? 'VAR' : e.canonStatus === 'provisional-expansion' ? 'PROV' : 'CANON'}</span>
            </div>
            <div class="dx-item-sub">
              <span>${e.family} · ${e.animationProfile}</span>
              <span>${rev && rev !== 'unreviewed' ? rev : e.inFallenstarCampaign ? 'Fallenstar' : ''}</span>
            </div>
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.dx-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.id!;
        if (this.mode === 'theater') {
          const entry = getDraxisEntry(id);
          if (entry) this.theater?.loadIntoActiveSlot(entry);
        } else if (this.mode === 'compare') {
          const entry = getDraxisEntry(id);
          if (entry) {
            this.compareEntry = entry;
            this.loadCompareModel(entry);
            this.renderInspector();
          }
        } else {
          this.selectEntry(id);
        }
      });
    });
  }

  public async selectEntry(id: string): Promise<void> {
    const entry = getDraxisEntry(id);
    if (!entry) return;
    this.selectedEntry = entry;

    if (!this.scaleState.locked) {
      const saved = loadSavedModelScale(entry.id);
      this.scaleState.instanceMultiplier = saved ?? 1.0;
    }

    this.renderArchiveList();
    this.renderBottomBar();
    this.renderInspector();

    const token = ++this.loadToken;
    try {
      const gltf: GLTF = await loader.loadAsync(entry.glbPath);
      if (token !== this.loadToken) {
        disposeObject3D(gltf.scene);
        return;
      }
      if (this.primaryModelRoot) {
        this.primaryContainer.remove(this.primaryModelRoot);
        disposeObject3D(this.primaryModelRoot);
      }
      this.primaryModelRoot = gltf.scene;
      const { maxExtent, center } = measureExtent(this.primaryModelRoot);
      this.primaryRawExtent = maxExtent;
      this.primaryModelRoot.position.sub(center);

      const wrapper = new THREE.Group();
      wrapper.add(this.primaryModelRoot);
      optimizeModelForRendering(wrapper, gltf.animations);
      this.primaryAnimatorChannels = this.prepareMaterials(wrapper, entry);
      this.primaryModelRoot = wrapper;
      this.primaryContainer.add(wrapper);

      this.diagnostics.captureOriginals(wrapper);
      this.applyPrimaryScale();
      this.primaryAnimator.setProfile(entry.animationProfile);
      this.primaryAnimator.bind(wrapper, gltf.animations);
      this.primaryAnimator.setEmissiveChannels(this.primaryAnimatorChannels);
      this.primaryAnimator.setCanonicalScale(entry.visualContract?.canonicalScaleMeters);
      this.primaryEffects.setField(this.envSystem.field);
      this.primaryEffects.configure(entry);
      this.diagnostics.applyMode(this.diagnosticMode, wrapper, entry);
      this.applyCameraPreset('three_quarter');
    } catch (err) {
      console.error('Failed to load GLB', entry.glbPath, err);
    }
  }

  private async loadCompareModel(entry: DraxisModelEntry): Promise<void> {
    try {
      const gltf = await loader.loadAsync(entry.glbPath);
      if (this.compareModelRoot) {
        this.compareScene.remove(this.compareModelRoot);
        disposeObject3D(this.compareModelRoot);
      }
      const { maxExtent, center } = measureExtent(gltf.scene);
      gltf.scene.position.sub(center);
      const wrap = new THREE.Group();
      wrap.add(gltf.scene);
      optimizeModelForRendering(wrap, gltf.animations);
      const compareChannels = this.prepareMaterials(wrap, entry);
      this.compareModelRoot = wrap;
      const s = computeEffectiveCreatureScale(maxExtent, entry.defaultInspectionSize, entry.visualContract.canonicalScaleMeters, this.scaleState);
      wrap.scale.setScalar(s);
      this.compareScene.add(wrap);

      this.compareAnimator?.dispose();
      this.compareAnimator = new DraxisAnimator(entry.animationProfile);
      this.compareAnimator.bind(wrap, gltf.animations);
      this.compareAnimator.setEmissiveChannels(compareChannels);
      this.compareAnimator.setCanonicalScale(entry.visualContract?.canonicalScaleMeters);
    } catch (err) {
      console.error('Failed to load compare GLB', entry.glbPath, err);
    }
  }

  private applyPrimaryScale(): void {
    if (!this.primaryModelRoot) return;
    const s = computeEffectiveCreatureScale(
      this.primaryRawExtent,
      this.selectedEntry.defaultInspectionSize,
      this.selectedEntry.visualContract.canonicalScaleMeters,
      this.scaleState,
    );
    this.primaryModelRoot.scale.setScalar(s);
    if (this.diagnosticMode === 'bbox' || this.diagnosticMode === 'sockets') {
      this.diagnostics.applyMode(this.diagnosticMode, this.primaryModelRoot, this.selectedEntry);
    }
  }

  private applyCameraPreset(preset: DraxisCameraPreset): void {
    const effScale = this.primaryModelRoot ? this.primaryModelRoot.scale.x : 1;
    const radius = Math.max(1.5, this.primaryRawExtent * effScale * 0.55);
    const offset = getCameraOffsetForPreset(preset, radius);
    this.perspCam.position.copy(offset);
    this.orthoCam.position.copy(offset);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  private primaryAnimatorChannels: EmissiveChannel[] = [];

  /**
   * Places the scale witness beside the creature: a liner whose length is the creature's
   * displayed size × (400 m / canonical metres). An 18 km titan dwarfs it; a 950 m strain
   * is barely two liners long.
   */
  private updateScaleWitness(): void {
    const show = this.mode === 'environment' && Boolean(this.primaryModelRoot);
    this.scaleWitness.visible = show;
    if (!show || !this.primaryModelRoot) return;
    const meters = this.selectedEntry.visualContract?.canonicalScaleMeters || 1000;
    const box = new THREE.Box3().setFromObject(this.primaryModelRoot);
    const size = box.getSize(new THREE.Vector3());
    const creatureSize = Math.max(size.x, size.y, size.z) || 1;
    const linerLen = Math.max(0.02, creatureSize * (LINER_LENGTH_METERS / meters));
    this.scaleWitness.scale.setScalar(linerLen);
    this.scaleWitness.position.set(box.min.x - Math.max(0.3, linerLen * 0.6), box.max.y + linerLen * 0.25, box.min.z + size.z * 0.25);
    this.scaleWitness.rotation.y = Math.PI / 2;
    if (!this.scaleWitness.parent) this.scene.add(this.scaleWitness);
  }

  /** Material standard + shared rig injection for every model DRAXIS shows. */
  private prepareMaterials(root: THREE.Object3D, entry: DraxisModelEntry): EmissiveChannel[] {
    const channels = applyMaterialStandard(root, materialFamilyFor(entry.family, entry.visualContract?.materials));
    this.lightRig.injectIntoTree(root);
    return channels;
  }

  private applyLighting(preset: DraxisLightingPreset): void {
    this.lightingPreset = preset;
    this.ambientLight.intensity = 0.75;
    this.scene.environment = null;
    if (preset === 'in_situ') {
      // Shared Light and Matter: the creature as it appears in space — one star, dark sky,
      // reflections from that star, faint cool bounce. Same rig as canon and Worldbuilder.
      this.keyLight.color.setHex(0xfff1dc);
      this.keyLight.intensity = 2.5;
      this.fillLight.color.setHex(0x1e3a5f);
      this.fillLight.intensity = 0.18;
      this.ambientLight.intensity = 0.08;
      this.lightRig.setStars([
        { position: this.keyLight.position.clone().multiplyScalar(40), color: new THREE.Color(0xfff1dc), radius: 30, intensity: 1 },
      ]);
      if (!this.inSituEnv) this.inSituEnv = this.lightRig.buildEnvironment(this.renderer);
      this.scene.environment = this.inSituEnv ? this.inSituEnv.texture : null;
    } else if (preset === 'studio') {
      this.keyLight.color.setHex(0xfff4e6);
      this.keyLight.intensity = 2.1;
      this.fillLight.color.setHex(0x60a5fa);
      this.fillLight.intensity = 0.85;
    } else if (preset === 'unfallen_star') {
      this.keyLight.color.setHex(0xffd29d);
      this.keyLight.intensity = 2.8;
      this.fillLight.color.setHex(0x1e3a5f);
      this.fillLight.intensity = 0.45;
    } else if (preset === 'eclipse_crimson') {
      this.keyLight.color.setHex(0xff5263);
      this.keyLight.intensity = 2.4;
      this.fillLight.color.setHex(0x38bdf8);
      this.fillLight.intensity = 0.65;
    } else {
      this.keyLight.color.setHex(0xffffff);
      this.keyLight.intensity = 1.4;
      this.fillLight.color.setHex(0xffffff);
      this.fillLight.intensity = 1.1;
    }
  }

  private renderBottomBar(): void {
    const bar = this.rootEl.querySelector('#dx-bottom-bar') as HTMLElement;
    const anim = this.primaryAnimator.state;
    const cap = this.primaryAnimator.getRigCapabilityReport();
    const sems: DraxisSemanticAnimation[] = ['idle', 'transit', 'turn', 'approach', 'prepare', 'action', 'recovery', 'disengage'];

    bar.innerHTML = `
      <button id="dx-play" class="dx-btn">${anim.playing ? 'Pause' : 'Play'}</button>
      <button id="dx-restart" class="dx-btn">Restart</button>
      <button id="dx-rest" class="dx-btn" title="${cap.knownLimitations[0] || cap.animationSource}">Rest Pose</button>
      <select id="dx-semantic" class="dx-select" style="width:auto;">
        ${sems.map((s) => `<option value="${s}" ${anim.semantic === s ? 'selected' : ''}>Anim: ${s}</option>`).join('')}
      </select>
      <input id="dx-scrub" type="range" min="0" max="100" value="${Math.round((anim.time / anim.duration) * 100)}" style="width:90px;" title="Timeline Scrub"/>
      <select id="dx-speed" class="dx-select" style="width:auto;">
        ${[0.25, 0.5, 1, 2].map((sp) => `<option value="${sp}" ${anim.speed === sp ? 'selected' : ''}>${sp}x</option>`).join('')}
      </select>
      <select id="dx-lod" class="dx-select" style="width:auto;" title="Rig: ${cap.animationSource} · ${cap.articulatedNodeCount} nodes">
        <option value="high_fidelity" ${cap.lodTier === 'high_fidelity' ? 'selected' : ''}>LOD: High</option>
        <option value="balanced" ${cap.lodTier === 'balanced' ? 'selected' : ''}>LOD: Balanced</option>
        <option value="low_resource" ${cap.lodTier === 'low_resource' ? 'selected' : ''}>LOD: Low</option>
      </select>
      <button id="dx-turn" class="dx-btn ${this.turntable ? 'active' : ''}">Turntable</button>
      <button id="dx-ortho" class="dx-btn ${this.useOrtho ? 'active' : ''}">${this.useOrtho ? 'Ortho' : 'Persp'}</button>
      <button id="dx-grid" class="dx-btn ${this.showGrid ? 'active' : ''}">Grid</button>
      <button id="dx-axes" class="dx-btn ${this.showAxes ? 'active' : ''}">Axes</button>
      <button id="dx-full" class="dx-btn">Fullscreen</button>
    `;

    bar.querySelector('#dx-play')?.addEventListener('click', () => {
      this.primaryAnimator.setPlaying(!this.primaryAnimator.state.playing);
      this.renderBottomBar();
    });
    bar.querySelector('#dx-restart')?.addEventListener('click', () => this.primaryAnimator.restart());
    bar.querySelector('#dx-rest')?.addEventListener('click', () => {
      this.primaryAnimator.setPlaying(false);
      this.primaryAnimator.resetToRestPose();
      this.renderBottomBar();
    });
    bar.querySelector('#dx-semantic')?.addEventListener('change', (e) => {
      this.primaryAnimator.selectSemantic((e.target as HTMLSelectElement).value as DraxisSemanticAnimation);
    });
    bar.querySelector('#dx-scrub')?.addEventListener('input', (e) => {
      this.primaryAnimator.setPlaying(false);
      this.primaryAnimator.scrub(Number((e.target as HTMLInputElement).value) / 100);
    });
    bar.querySelector('#dx-speed')?.addEventListener('change', (e) => {
      this.primaryAnimator.setSpeed(Number((e.target as HTMLSelectElement).value));
    });
    bar.querySelector('#dx-lod')?.addEventListener('change', (e) => {
      this.primaryAnimator.setAnimationLod((e.target as HTMLSelectElement).value as AnimationLodTier);
    });
    bar.querySelector('#dx-turn')?.addEventListener('click', () => {
      this.turntable = !this.turntable;
      this.renderBottomBar();
    });
    bar.querySelector('#dx-ortho')?.addEventListener('click', () => {
      this.useOrtho = !this.useOrtho;
      this.activeCam = this.useOrtho ? this.orthoCam : this.perspCam;
      this.controls.object = this.activeCam;
      this.controls.update();
      this.renderBottomBar();
    });
    bar.querySelector('#dx-grid')?.addEventListener('click', () => {
      this.showGrid = !this.showGrid;
      this.gridHelper.visible = this.showGrid;
      this.renderBottomBar();
    });
    bar.querySelector('#dx-axes')?.addEventListener('click', () => {
      this.showAxes = !this.showAxes;
      this.axesHelper.visible = this.showAxes;
      this.renderBottomBar();
    });
    bar.querySelector('#dx-full')?.addEventListener('click', () => {
      if (!document.fullscreenElement) this.rootEl.requestFullscreen?.();
      else document.exitFullscreen?.();
    });
  }

  private ensureTheater(container: HTMLElement): AnatomyTheaterUi {
    if (!this.theater) {
      this.theater = new AnatomyTheaterUi(
        container,
        {
          loadGltf: (url) => loader.loadAsync(url),
          prepareMaterials: (root, entry) => this.prepareMaterials(root, entry),
        },
        [this.selectedEntry.id, this.compareEntry.id],
      );
      this.theater.onInspectorInvalidated = () => {
        if (this.mode === 'theater') this.renderInspector();
      };
    }
    return this.theater;
  }

  private renderInspector(): void {
    const el = this.rootEl.querySelector('#dx-inspector') as HTMLElement;
    if (this.mode === 'theater' && this.theater?.isActive) {
      this.theater.renderInspector(el);
      return;
    }
    const e = this.selectedEntry;
    const variants = getVariantsForCode(e.code);
    const rev = this.reviewMap[e.id] || { modelId: e.id, status: 'unreviewed' as DraxisReviewStatus, note: '', updatedAt: '' };
    const envState = this.envSystem.state;

    el.innerHTML = `
      <div class="dx-section">
        <h3>${e.code} ${e.name}</h3>
        <div class="dx-kv"><span>Family / Subtype</span><span>${e.family} · ${e.subtype}</span></div>
        <div class="dx-kv"><span>Canon Status</span><span>${e.canonStatus}</span></div>
        <div class="dx-kv"><span>Rig / Profile</span><span>${e.rigType}</span></div>
        <div class="dx-kv"><span>Canonical Scale</span><span>${e.visualContract.canonicalScaleMeters} m ${e.visualContract.scaleIsEstimated ? '(est.)' : '(canon)'}</span></div>
        ${variants.length > 1 ? `
          <select id="dx-variant-select" class="dx-select">
            ${variants.map((v) => `<option value="${v.id}" ${v.id === e.id ? 'selected' : ''}>${v.name}</option>`).join('')}
          </select>
        ` : ''}
        <img class="dx-preview-img" src="./draxis/previews/${e.slug}.svg" alt="${e.name} turnaround" />
      </div>

      ${this.mode === 'environment' ? `
      <div class="dx-section">
        <h3>Environmental Interaction Lab</h3>
        <select id="dx-env-select" class="dx-select">
          ${DRAXIS_ENVIRONMENTS.map((env) => `<option value="${env.id}" ${env.id === envState.envId ? 'selected' : ''}>${env.label} ${e.compatibleEnvironments.includes(env.id) ? '(Compat)' : '(Exp)'}</option>`).join('')}
        </select>
        <div class="dx-kv"><span>Phase / Scar / Ring</span><span>${envState.phase} · ${(envState.scarLevel * 100).toFixed(0)}% · ${(envState.ringCompletion * 100).toFixed(0)}%</span></div>
        <div class="dx-btn-grid">
          <button id="dx-env-start" class="dx-btn">Start</button>
          <button id="dx-env-pause" class="dx-btn">${envState.paused ? 'Resume' : 'Pause'}</button>
          <button id="dx-env-restart" class="dx-btn">Restart</button>
          <button id="dx-env-reset" class="dx-btn">Reset Env</button>
        </div>
        <label class="dx-kv"><span>Progress (${Math.round(envState.progress * 100)}%)</span>
          <input id="dx-env-scrub" type="range" min="0" max="100" value="${Math.round(envState.progress * 100)}" />
        </label>
        <label class="dx-kv"><span>Env Scale (${envState.envScale.toFixed(1)}x)</span>
          <input id="dx-env-scale" type="range" min="0.2" max="4" step="0.1" value="${envState.envScale}" />
        </label>
        <label style="font-size:11px;display:flex;align-items:center;gap:6px;">
          <input id="dx-feedstock-toggle" type="checkbox" ${envState.gorevaultFeedstockReady ? 'checked' : ''} />
          Gorevault Prepared Feedstock Ready (for 029 Ringthroat)
        </label>
      </div>
      ` : ''}

      ${this.mode === 'compare' ? `
      <div class="dx-section">
        <h3>Comparative Examination</h3>
        <div class="dx-kv"><span>Left Viewport</span><span>${this.selectedEntry.code} ${this.selectedEntry.name}</span></div>
        <div class="dx-kv"><span>Right Viewport</span><span>${this.compareEntry.code} ${this.compareEntry.name}</span></div>
        <button id="dx-cmp-sync" class="dx-btn ${this.compareSynced ? 'active' : ''}">Sync Cameras: ${this.compareSynced ? 'ON' : 'OFF'}</button>
      </div>
      ` : ''}

      ${this.mode === 'sandbox' ? `
      <div class="dx-section">
        <h3>Multi-Drakken Sandbox (Experimental)</h3>
        <div class="dx-btn-grid">
          <button id="dx-sb-add" class="dx-btn">+ Add ${e.code}</button>
          <button id="dx-sb-gore-ring" class="dx-btn crimson">Load Gorevault -> Ringthroat</button>
          <button id="dx-sb-clear" class="dx-btn">Clear</button>
        </div>
        <div id="dx-sb-list" style="display:flex;flex-direction:column;gap:4px;">
          ${this.sandboxItems.map((it) => `
            <div class="dx-kv" style="padding:4px;border:1px solid ${it.uid === this.selectedSandboxUid ? '#38bdf8' : '#1e293b'};border-radius:4px;">
              <span>${it.modelId} (${it.scale.toFixed(2)}x)</span>
              <button class="dx-btn dx-sb-del" data-uid="${it.uid}" type="button">x</button>
            </div>
          `).join('')}
        </div>
        <div class="dx-btn-grid">
          <button id="dx-preset-save" class="dx-btn">Save Preset</button>
          <button id="dx-preset-export" class="dx-btn">Export JSON</button>
          <label class="dx-btn" style="cursor:pointer;">Import JSON<input id="dx-preset-import" type="file" accept=".json" style="display:none;"/></label>
        </div>
      </div>
      ` : ''}

      <div class="dx-section">
        <h3>Scale Control Architecture</h3>
        <select id="dx-scale-mode" class="dx-select">
          <option value="normalized" ${this.scaleState.mode === 'normalized' ? 'selected' : ''}>Mode: Normalized Inspection</option>
          <option value="relative" ${this.scaleState.mode === 'relative' ? 'selected' : ''}>Mode: Relative Canonical</option>
          <option value="planetary" ${this.scaleState.mode === 'planetary' ? 'selected' : ''}>Mode: Planetary Demonstration</option>
          <option value="sandbox" ${this.scaleState.mode === 'sandbox' ? 'selected' : ''}>Mode: Experimental Sandbox</option>
          <option value="cinematic" ${this.scaleState.mode === 'cinematic' ? 'selected' : ''}>Mode: Cinematic Framing</option>
        </select>
        <div class="dx-kv">
          <span>Multiplier</span>
          <input id="dx-scale-num" class="dx-input" type="number" step="any" value="${this.scaleState.instanceMultiplier}" style="width:90px;" />
        </div>
        <input id="dx-scale-slider" type="range" min="0" max="100" value="${Math.round(scaleToSlider(this.scaleState.instanceMultiplier))}" />
        <div class="dx-btn-grid">
          ${DRAXIS_SCALE_PRESETS.map((p) => `<button class="dx-btn dx-scale-pre" data-scale="${p}" type="button">${p}x</button>`).join('')}
          <button id="dx-scale-reset" class="dx-btn">Reset 1x</button>
          <button id="dx-scale-lock" class="dx-btn ${this.scaleState.locked ? 'active' : ''}">${this.scaleState.locked ? 'Locked' : 'Lock'}</button>
        </div>
      </div>

      <div class="dx-section">
        <h3>Diagnostics, Camera &amp; Effects</h3>
        <div class="dx-filter-row">
          <select id="dx-diag-mode" class="dx-select">
            ${(['textured', 'clay', 'silhouette', 'wireframe', 'normals', 'bbox', 'sockets', 'skeleton'] as DraxisDiagnosticMode[]).map((m) => `<option value="${m}" ${m === this.diagnosticMode ? 'selected' : ''}>Diag: ${m}</option>`).join('')}
          </select>
          <select id="dx-iso-mode" class="dx-select">
            ${(['full', 'creature_and_effects', 'creature_only', 'effects_only', 'environment_only'] as DraxisIsolationMode[]).map((m) => `<option value="${m}" ${m === this.isolationMode ? 'selected' : ''}>Show: ${m}</option>`).join('')}
          </select>
        </div>
        <div class="dx-btn-grid">
          ${(['front', 'rear', 'left', 'right', 'top', 'bottom', 'three_quarter', 'reset'] as DraxisCameraPreset[]).map((c) => `<button class="dx-btn dx-cam-pre" data-cam="${c}" type="button">${c}</button>`).join('')}
        </div>
        <select id="dx-light-mode" class="dx-select">
          <option value="in_situ" ${this.lightingPreset === 'in_situ' ? 'selected' : ''}>Lighting: In-situ (shared rig)</option>
          <option value="studio" ${this.lightingPreset === 'studio' ? 'selected' : ''}>Lighting: Studio</option>
          <option value="unfallen_star" ${this.lightingPreset === 'unfallen_star' ? 'selected' : ''}>Lighting: Unfallen Star</option>
          <option value="eclipse_crimson" ${this.lightingPreset === 'eclipse_crimson' ? 'selected' : ''}>Lighting: Blood Eclipse</option>
          <option value="neutral_flat" ${this.lightingPreset === 'neutral_flat' ? 'selected' : ''}>Lighting: Neutral Flat</option>
        </select>
      </div>

      <div class="dx-section">
        <h3>Visual Contract &amp; Sockets</h3>
        <div style="font-size:11px;color:#cbd5e1;line-height:1.4;">
          <strong>Anatomy:</strong> ${e.visualContract.anatomy}<br/>
          <strong>Function:</strong> ${e.visualContract.functionalAnatomy}<br/>
          <strong>Forbidden:</strong> ${e.visualContract.forbiddenInterpretations.join(', ')}<br/>
          <strong>Sockets:</strong> ${Object.keys(e.sockets).join(', ')}
        </div>
      </div>

      <div class="dx-section">
        <h3>Portable Asset Retrieval</h3>
        <div class="dx-btn-grid">
          <a class="dx-btn" href="${e.glbPath}" download="${e.slug}.glb" style="text-decoration:none;">Download GLB</a>
          <button id="dx-dl-meta" class="dx-btn">Metadata JSON</button>
          <button id="dx-dl-fx" class="dx-btn">Effect Config</button>
          <button id="dx-dl-png" class="dx-btn">Snapshot PNG</button>
        </div>
      </div>

      <div class="dx-section">
        <h3>Local Review &amp; Notes</h3>
        <select id="dx-rev-status" class="dx-select">
          ${(['unreviewed', 'preferred', 'needs_refinement', 'anatomy_incorrect', 'animation_incorrect', 'effects_incorrect', 'scale_adjustment', 'material_refinement', 'canon_uncertainty', 'rejected', 'approved_for_project'] as DraxisReviewStatus[]).map((s) => `<option value="${s}" ${s === rev.status ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <textarea id="dx-rev-note" class="dx-textarea" rows="2" placeholder="Local review notes...">${rev.note}</textarea>
        <div class="dx-btn-grid">
          <button id="dx-rev-save" class="dx-btn">Save Review</button>
          <button id="dx-rev-export" class="dx-btn">Export Reviews</button>
        </div>
      </div>
    `;

    this.bindInspectorEvents(el);
  }

  private bindInspectorEvents(el: HTMLElement): void {
    el.querySelector('#dx-variant-select')?.addEventListener('change', (ev) => {
      this.selectEntry((ev.target as HTMLSelectElement).value);
    });

    el.querySelector('#dx-scale-mode')?.addEventListener('change', (ev) => {
      this.scaleState.mode = (ev.target as HTMLSelectElement).value as DraxisScaleMode;
      this.applyPrimaryScale();
    });

    const applyNumScale = (val: number) => {
      const check = validateScaleValue(val);
      if (!check.valid) return;
      this.scaleState.instanceMultiplier = check.clamped;
      saveModelScale(this.selectedEntry.id, check.clamped);
      this.applyPrimaryScale();
      this.renderInspector();
    };

    el.querySelector('#dx-scale-num')?.addEventListener('change', (ev) => {
      applyNumScale(Number((ev.target as HTMLInputElement).value));
    });
    el.querySelector('#dx-scale-slider')?.addEventListener('input', (ev) => {
      const val = sliderToScale(Number((ev.target as HTMLInputElement).value));
      this.scaleState.instanceMultiplier = val;
      saveModelScale(this.selectedEntry.id, val);
      this.applyPrimaryScale();
      const numEl = el.querySelector('#dx-scale-num') as HTMLInputElement | null;
      if (numEl) numEl.value = String(val);
    });
    el.querySelectorAll('.dx-scale-pre').forEach((b) => {
      b.addEventListener('click', () => applyNumScale(Number((b as HTMLElement).dataset.scale)));
    });
    el.querySelector('#dx-scale-reset')?.addEventListener('click', () => applyNumScale(1));
    el.querySelector('#dx-scale-lock')?.addEventListener('click', () => {
      this.scaleState.locked = !this.scaleState.locked;
      this.renderInspector();
    });

    el.querySelector('#dx-diag-mode')?.addEventListener('change', (ev) => {
      this.diagnosticMode = (ev.target as HTMLSelectElement).value as DraxisDiagnosticMode;
      this.diagnostics.applyMode(this.diagnosticMode, this.primaryModelRoot, this.selectedEntry);
    });
    el.querySelector('#dx-iso-mode')?.addEventListener('change', (ev) => {
      this.isolationMode = (ev.target as HTMLSelectElement).value as DraxisIsolationMode;
      const showCreature = this.isolationMode !== 'effects_only' && this.isolationMode !== 'environment_only';
      const showFx = this.isolationMode !== 'creature_only' && this.isolationMode !== 'environment_only';
      const showEnv = this.isolationMode !== 'creature_only' && this.isolationMode !== 'creature_and_effects' && this.isolationMode !== 'effects_only';
      this.primaryContainer.visible = showCreature;
      this.primaryEffects.setEnabled(showFx);
      this.envSystem.group.visible = showEnv;
    });
    el.querySelectorAll('.dx-cam-pre').forEach((b) => {
      b.addEventListener('click', () => this.applyCameraPreset((b as HTMLElement).dataset.cam as DraxisCameraPreset));
    });
    el.querySelector('#dx-light-mode')?.addEventListener('change', (ev) => {
      this.applyLighting((ev.target as HTMLSelectElement).value as DraxisLightingPreset);
    });

    // Environment Lab bindings
    el.querySelector('#dx-env-select')?.addEventListener('change', (ev) => {
      this.envSystem.buildEnvironment((ev.target as HTMLSelectElement).value as DraxisEnvironmentId);
      this.renderInspector();
    });
    el.querySelector('#dx-env-start')?.addEventListener('click', () => {
      this.envSystem.start(this.selectedEntry);
      this.primaryAnimator.selectSemantic('action');
      this.renderBottomBar();
      this.renderInspector();
    });
    el.querySelector('#dx-env-pause')?.addEventListener('click', () => {
      if (this.envSystem.state.paused) this.envSystem.resume();
      else this.envSystem.pause();
      this.renderInspector();
    });
    el.querySelector('#dx-env-restart')?.addEventListener('click', () => {
      this.envSystem.restart();
      this.renderInspector();
    });
    el.querySelector('#dx-env-reset')?.addEventListener('click', () => {
      this.envSystem.resetEnvironment();
      this.primaryAnimator.selectSemantic('idle');
      this.renderBottomBar();
      this.renderInspector();
    });
    el.querySelector('#dx-env-scrub')?.addEventListener('input', (ev) => {
      this.envSystem.scrub(Number((ev.target as HTMLInputElement).value) / 100);
    });
    el.querySelector('#dx-env-scale')?.addEventListener('input', (ev) => {
      this.envSystem.setEnvScale(Number((ev.target as HTMLInputElement).value));
    });
    el.querySelector('#dx-feedstock-toggle')?.addEventListener('change', (ev) => {
      this.envSystem.setFeedstockReady((ev.target as HTMLInputElement).checked);
    });

    // Compare bindings
    el.querySelector('#dx-cmp-sync')?.addEventListener('click', () => {
      this.compareSynced = !this.compareSynced;
      this.renderInspector();
    });

    // Sandbox bindings
    el.querySelector('#dx-sb-add')?.addEventListener('click', () => {
      const idx = this.sandboxItems.length;
      const x = ((idx % 4) - 1.5) * 3.5;
      const z = (Math.floor(idx / 4) - 0.5) * 3.5;
      this.addSandboxInstance(this.selectedEntry.id, [x, 0, z], 0, 1.0, 'action', true);
    });
    el.querySelector('#dx-sb-gore-ring')?.addEventListener('click', () => {
      this.clearSandbox();
      this.envSystem.buildEnvironment('blood_ring_orbit');
      this.envSystem.setFeedstockReady(true);
      this.envSystem.start();
      this.addSandboxInstance('044_gorevault', [-3.5, -0.5, 0], 0.4, 1.0, 'action', true);
      this.addSandboxInstance('029_ringthroat', [3.2, 0.2, 0], -0.4, 1.1, 'action', true);
    });
    el.querySelector('#dx-sb-clear')?.addEventListener('click', () => this.clearSandbox());
    el.querySelectorAll('.dx-sb-del').forEach((b) => {
      b.addEventListener('click', () => this.removeSandboxInstance((b as HTMLElement).dataset.uid!));
    });
    el.querySelector('#dx-preset-save')?.addEventListener('click', () => {
      saveScenePresetLocal(this.exportCurrentPreset('DRAXIS Sandbox Preset'));
    });
    el.querySelector('#dx-preset-export')?.addEventListener('click', () => {
      const preset = this.exportCurrentPreset('DRAXIS Sandbox Preset');
      downloadBlob('draxis-scene-preset.json', JSON.stringify(preset, null, 2));
    });
    el.querySelector('#dx-preset-import')?.addEventListener('change', async (ev) => {
      const file = (ev.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const check = validateScenePreset(parsed);
        if (check.valid && check.preset) await this.importPreset(check.preset);
      } catch (err) {
        console.error('Invalid preset JSON', err);
      }
    });

    // Downloads & Review
    el.querySelector('#dx-dl-meta')?.addEventListener('click', () => {
      downloadBlob(`${this.selectedEntry.slug}.metadata.json`, JSON.stringify(this.selectedEntry, null, 2));
    });
    el.querySelector('#dx-dl-fx')?.addEventListener('click', () => {
      downloadBlob(
        `${this.selectedEntry.slug}.effects.json`,
        JSON.stringify({ sockets: this.selectedEntry.sockets, effectProfile: this.selectedEntry.effectProfile }, null, 2),
      );
    });
    el.querySelector('#dx-dl-png')?.addEventListener('click', () => {
      this.renderer.render(this.scene, this.activeCam);
      this.renderer.domElement.toBlob((blob) => {
        if (blob) downloadBlob(`${this.selectedEntry.slug}.png`, blob, 'image/png');
      });
    });

    el.querySelector('#dx-rev-save')?.addEventListener('click', () => {
      const status = (el.querySelector('#dx-rev-status') as HTMLSelectElement).value as DraxisReviewStatus;
      const note = (el.querySelector('#dx-rev-note') as HTMLTextAreaElement).value;
      this.reviewMap = saveReviewRecord({
        modelId: this.selectedEntry.id,
        status,
        note,
        updatedAt: new Date().toISOString(),
      });
      this.renderArchiveList();
    });
    el.querySelector('#dx-rev-export')?.addEventListener('click', () => {
      downloadBlob('draxis-reviews.json', JSON.stringify(this.reviewMap, null, 2));
    });
  }

  private async addSandboxInstance(
    modelId: string,
    position: [number, number, number],
    rotationY: number,
    scale: number,
    animation: DraxisSemanticAnimation,
    effectsEnabled: boolean,
  ): Promise<void> {
    const entry = getDraxisEntry(modelId);
    if (!entry) return;
    const uid = `${modelId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const item: SandboxItem = {
      uid,
      modelId,
      position,
      rotationY,
      scale,
      animation,
      effectsEnabled,
      root: null,
      rawExtent: 2,
      animator: new DraxisAnimator(entry.animationProfile),
      effects: new DraxisEffectController(),
    };
    this.sandboxItems.push(item);
    this.selectedSandboxUid = uid;
    this.renderInspector();

    const gltf = await loader.loadAsync(entry.glbPath);
    const { maxExtent, center } = measureExtent(gltf.scene);
    gltf.scene.position.sub(center);
    const wrap = new THREE.Group();
    wrap.add(gltf.scene);
    optimizeModelForRendering(wrap, gltf.animations);
    const sandboxChannels = this.prepareMaterials(wrap, entry);
    wrap.position.set(...position);
    wrap.rotation.y = rotationY;
    const effScale = computeEffectiveCreatureScale(maxExtent, entry.defaultInspectionSize, entry.visualContract.canonicalScaleMeters, {
      ...this.scaleState,
      instanceMultiplier: scale,
    });
    wrap.scale.setScalar(effScale);
    item.root = wrap;
    item.rawExtent = maxExtent;
    item.animator.bind(wrap, gltf.animations);
    item.animator.setEmissiveChannels(sandboxChannels);
    item.animator.setCanonicalScale(entry.visualContract?.canonicalScaleMeters);
    item.animator.selectSemantic(animation);
    item.effects.configure(entry);
    item.effects.setEnabled(effectsEnabled);
    this.sandboxGroup.add(wrap, item.effects.creatureLocalGroup, item.effects.worldSpaceGroup);
  }

  private removeSandboxInstance(uid: string): void {
    const idx = this.sandboxItems.findIndex((i) => i.uid === uid);
    if (idx === -1) return;
    const [it] = this.sandboxItems.splice(idx, 1);
    it.animator.dispose();
    it.effects.clearEffects();
    if (it.root) {
      this.sandboxGroup.remove(it.root, it.effects.creatureLocalGroup, it.effects.worldSpaceGroup);
      disposeObject3D(it.root);
    }
    this.renderInspector();
  }

  private clearSandbox(): void {
    [...this.sandboxItems].forEach((i) => this.removeSandboxInstance(i.uid));
  }

  private exportCurrentPreset(name: string): DraxisScenePreset {
    return {
      schema: 'draxis-scene-preset/1',
      name,
      createdAt: new Date().toISOString(),
      experimental: true,
      environmentId: this.envSystem.state.envId,
      environmentScale: this.envSystem.state.envScale,
      scaleMode: this.scaleState.mode,
      lighting: this.lightingPreset,
      seed: 1337,
      instances: this.sandboxItems.map((i) => ({
        modelId: i.modelId,
        position: i.position,
        rotationY: i.rotationY,
        scale: i.scale,
        animation: i.animation,
        effectsEnabled: i.effectsEnabled,
      })),
    };
  }

  private async importPreset(preset: DraxisScenePreset): Promise<void> {
    this.clearSandbox();
    this.envSystem.buildEnvironment(preset.environmentId);
    this.envSystem.setEnvScale(preset.environmentScale);
    for (const inst of preset.instances) {
      await this.addSandboxInstance(inst.modelId, inst.position, inst.rotationY, inst.scale, inst.animation, inst.effectsEnabled);
    }
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.simClock += dt;
    if (dt > 0) this.fps = this.fps * 0.9 + (1 / dt) * 0.1;

    this.controls.update();

    if (this.mode === 'theater') {
      // The theater renders through its own renderer; the primary viewport is hidden and idle.
      this.theater?.update(dt);
      this.theater?.render();
    }

    if (this.mode !== 'sandbox' && this.mode !== 'theater' && this.primaryModelRoot) {
      if (this.turntable) {
        this.primaryContainer.rotation.y += dt * this.turntableSpeed;
      }
      this.primaryAnimator.update(dt);
      this.envSystem.field.setTime(this.simClock);
      this.updateScaleWitness();
      const contact = this.selectedEntry.sockets.contact;
      const contactWorld = contact ? this.primaryModelRoot.localToWorld(new THREE.Vector3(...contact.position)) : null;
      this.envSystem.setContactPoint(contactWorld);
      // Contact IK: during environment interactions the body reaches down to the surface.
      const sem = this.primaryAnimator.state.semantic;
      const reach = this.mode === 'environment' && contactWorld ? (sem === 'action' ? 1 : sem === 'prepare' ? 0.5 : 0) : 0;
      this.primaryAnimator.setContactTarget(reach > 0 && contactWorld ? contactWorld.clone().add(new THREE.Vector3(0, -0.6, 0)) : null, reach);
      this.primaryEffects.update(dt, this.simClock, this.primaryAnimator.state.semantic, this.primaryModelRoot, this.primaryModelRoot.scale.x);
      if (this.mode === 'environment') {
        this.envSystem.update(dt, this.selectedEntry);
      }
    }

    if (this.mode === 'sandbox') {
      for (const it of this.sandboxItems) {
        if (it.root) {
          it.animator.update(dt);
          it.effects.update(dt, this.simClock, it.animation, it.root, it.root.scale.x);
        }
      }
      this.envSystem.update(dt);
    }

    if (this.mode !== 'theater') this.renderer.render(this.scene, this.activeCam);

    if (this.mode === 'compare' && this.compareRenderer) {
      if (this.compareSynced && this.compareControls) {
        this.compareCam.position.copy(this.perspCam.position);
        this.compareCam.quaternion.copy(this.perspCam.quaternion);
        this.compareControls.target.copy(this.controls.target);
      } else {
        this.compareControls?.update();
      }
      if (this.turntable && this.compareModelRoot) {
        this.compareModelRoot.rotation.y += dt * this.turntableSpeed;
      }
      this.compareAnimator?.update(dt);
      this.compareRenderer.render(this.compareScene, this.compareCam);
    }

    const hudLeft = this.rootEl.querySelector('#dx-hud-left');
    const hudRight = this.rootEl.querySelector('#dx-hud-right');
    if (hudLeft && hudRight) {
      hudLeft.textContent = `${this.selectedEntry.code} ${this.selectedEntry.name} · ${this.selectedEntry.family} · ${this.renderer.info.render.triangles} tris · ${this.renderer.info.render.calls} draws`;
      hudRight.textContent = `Scale: ${this.scaleState.instanceMultiplier.toFixed(2)}x (${this.scaleState.mode}) · ${Math.round(this.fps)} FPS`;
    }

    (window as unknown as Record<string, unknown>).__DRAXIS_DEBUG__ = {
      totalModels: DRAXIS_REGISTRY.length,
      selectedId: this.selectedEntry.id,
      mode: this.mode,
      scale: this.scaleState,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      savedPresetsCount: loadSavedPresets().length,
      theater: this.theater ? this.theater.debugSnapshot() : { active: false, renderer: false },
    };
    (window as unknown as Record<string, unknown>).__DRAXIS_THEATER__ = this.theater?.engineForAutomation ?? null;
  };
}

const root = document.getElementById('draxis-app');
if (root) {
  new DraxisLabApp(root);
}

// Offline expeditions (R34): DRAXIS shares the app-wide service worker.
void registerOfflineSupport();
