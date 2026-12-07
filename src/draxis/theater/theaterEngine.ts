/**
 * Comparative Anatomy Theater — scene engine.
 *
 * Owns two specimen slots, their scenes and overlays, ONE shared perspective camera and ONE
 * shared orthographic camera (both halves render through the same camera, so orbit and zoom
 * are synchronised by construction), synchronised playback, section planes and motion trails.
 *
 * No DOM, no renderer creation: the renderer and the GLB loader are injected, so the engine can
 * be exercised in Node tests. GPU resources it creates are released by `removeSpecimen` /
 * `dispose`.
 */
import * as THREE from 'three';
import { optimizeModelForRendering, stripContextNodes } from '../../visual/renderBudget';
import type { EmissiveChannel } from '../../visual/materialStandard';
import { DraxisAnimator } from '../draxisAnimator';
import type { DraxisModelEntry, DraxisSemanticAnimation } from '../draxisRegistry';
import {
  THEATER_BUDGET,
  authoredName,
  countMeshesUnder,
  SyncedPlayback,
  TrailBuffer,
  buildPlateDocument,
  buildSpecimenCard,
  computeSharedCameraPose,
  extractNamedComponents,
  measureGeometry,
  placeBox,
  resolveComparisonScale,
  resolveMeasurementEvidence,
  sectionPlaneFor,
  sharedSemantics,
  type AlignmentMode,
  type ComparisonScaleMode,
  type ComparisonScaleResult,
  type ComponentExtraction,
  type MeasuredGeometry,
  type MeasurementEvidence,
  type PlateDocument,
  type SectionAxis,
  type SpecimenCard,
  type TheaterView,
} from './theaterCore';

export interface LoadedGltf {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

export interface TheaterEngineDeps {
  loadGltf(url: string): Promise<LoadedGltf>;
  /** Shared visual systems (material standard + light-rig injection), supplied by DRAXIS. */
  prepareMaterials(root: THREE.Object3D, entry: DraxisModelEntry): EmissiveChannel[];
}

/** The renderer surface the engine uses (THREE.WebGLRenderer satisfies it). */
export interface TheaterRenderer {
  autoClear: boolean;
  clippingPlanes: THREE.Plane[];
  setViewport(x: number, y: number, w: number, h: number): void;
  setScissor(x: number, y: number, w: number, h: number): void;
  setScissorTest(on: boolean): void;
  setClearColor(color: THREE.ColorRepresentation, alpha?: number): void;
  clear(color?: boolean, depth?: boolean, stencil?: boolean): void;
  render(scene: THREE.Object3D, camera: THREE.Camera): void;
}

interface TrackedPoint {
  name: string;
  node: THREE.Object3D;
  buffer: TrailBuffer;
  line: THREE.Line;
  scratch: Float32Array;
}

export interface SpecimenSlot {
  index: 0 | 1;
  entry: DraxisModelEntry;
  scene: THREE.Scene;
  overlay: THREE.Scene;
  /** Comparison scale + alignment offset live here. */
  outer: THREE.Group;
  /** Animator target (kept at identity so the animator never fights the comparison transform). */
  animWrap: THREE.Group;
  animator: DraxisAnimator;
  /** Rest-pose bounds in specimen-local (centred) raw model units. */
  rawBox: THREE.Box3;
  placedBox: THREE.Box3;
  measured: MeasuredGeometry;
  evidence: MeasurementEvidence;
  components: ComponentExtraction;
  componentNodes: Map<string, THREE.Object3D>;
  trackable: THREE.Object3D[];
  tracked: TrackedPoint[];
  originalMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>;
  boundsHelper: THREE.Box3Helper;
  componentHelper: THREE.Box3Helper;
  componentBox: THREE.Box3;
  selectedComponent: string | null;
  sectionOutline: THREE.LineLoop;
  sectionPlane: THREE.Plane;
  ground: THREE.GridHelper;
  overBudget: boolean;
}

const TRAIL_COLORS = [0xfbbf24, 0x22d3ee, 0xf472b6];
const BG_DARK = 0x070a10;
const BG_PAPER = 0xe9e5da;
const TRAIL_SAMPLE_INTERVAL = 1 / 30;
const PREFERRED_TRACK = /head|jaw|maw|tail|wing|mandible|horn|crest|tip|claw|foot|grinder|eye/i;

function isAttachedTo(node: THREE.Object3D, root: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = node;
  while (p) {
    if (p === root) return true;
    p = p.parent;
  }
  return false;
}

function collectMaterials(root: THREE.Object3D, into: Set<THREE.Material>): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh && !(o as THREE.Line).isLine) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => m && into.add(m));
  });
}

function disposeMaterial(mat: THREE.Material): void {
  for (const value of Object.values(mat)) {
    if (value && (value as THREE.Texture).isTexture) (value as THREE.Texture).dispose();
  }
  mat.dispose();
}

function disposeGeometries(root: THREE.Object3D): void {
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    g?.dispose?.();
  });
}

export class TheaterEngine {
  readonly perspCam = new THREE.PerspectiveCamera(40, 1, 0.01, 5000);
  readonly orthoCam = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.01, 5000);
  readonly target = new THREE.Vector3();
  readonly playback = new SyncedPlayback();

  slots: [SpecimenSlot | null, SpecimenSlot | null] = [null, null];
  scaleMode: ComparisonScaleMode = 'normalized';
  alignment: AlignmentMode = 'baseline';
  view: TheaterView = 'perspective';
  silhouette = false;
  showBounds = true;
  trailsEnabled = true;
  section: { enabled: boolean; axis: SectionAxis; fraction: number } = { enabled: false, axis: 'x', fraction: 0.5 };
  loading: [string | null, string | null] = [null, null];
  errors: [string | null, string | null] = [null, null];

  private readonly silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x0b0d12 });
  private loadTokens = [0, 0];
  private trailClock = 0;
  private disposed = false;
  private scaleResult: ComparisonScaleResult = resolveComparisonScale('normalized', []);
  /** Notified after any state change the UI should reflect. */
  onChange: (() => void) | null = null;

  constructor(private readonly deps: TheaterEngineDeps) {
    this.perspCam.position.set(6, 4, 8);
    this.orthoCam.position.set(0, 1, 10);
  }

  get activeCamera(): THREE.Camera {
    return this.view === 'perspective' ? this.perspCam : this.orthoCam;
  }

  get scale(): ComparisonScaleResult {
    return this.scaleResult;
  }

  loadedSlots(): SpecimenSlot[] {
    return this.slots.filter((s): s is SpecimenSlot => s !== null);
  }

  // ---------------------------------------------------------------- loading / disposal

  async loadSpecimen(index: 0 | 1, entry: DraxisModelEntry): Promise<void> {
    if (this.disposed) return;
    const token = ++this.loadTokens[index];
    this.loading[index] = entry.id;
    this.errors[index] = null;
    this.emit();
    let gltf: LoadedGltf;
    try {
      gltf = await this.deps.loadGltf(entry.glbPath);
    } catch (err) {
      if (token === this.loadTokens[index] && !this.disposed) {
        this.loading[index] = null;
        this.errors[index] = `Model unavailable: ${entry.glbPath} could not be loaded (${err instanceof Error ? err.message : String(err)}).`;
        this.emit();
      }
      return;
    }
    if (token !== this.loadTokens[index] || this.disposed) {
      // A newer request (or teardown) superseded this one: release the stale model.
      disposeGeometries(gltf.scene);
      const mats = new Set<THREE.Material>();
      collectMaterials(gltf.scene, mats);
      mats.forEach(disposeMaterial);
      return;
    }
    this.removeSpecimen(index, false);
    this.slots[index] = this.buildSlot(index, entry, gltf);
    this.loading[index] = null;
    this.relayout(true);
    this.playback.apply(this.animators());
    this.emit();
  }

  private buildSlot(index: 0 | 1, entry: DraxisModelEntry, gltf: LoadedGltf): SpecimenSlot {
    const model = gltf.scene;
    const excluded: string[] = [];
    model.traverse((o) => {
      if (o.name.startsWith('CONTEXT_')) excluded.push(o.name);
    });
    stripContextNodes(model);
    const { measured, box } = measureGeometry(model, excluded);
    const centre = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
    // Named components must be read before render optimisation merges and renames meshes.
    const components = extractNamedComponents(model, centre);
    const componentNodes = new Map<string, THREE.Object3D>();
    model.traverse((o) => {
      if (o.name && !componentNodes.has(o.name)) componentNodes.set(o.name, o);
    });
    model.position.sub(centre);
    const rawBox = box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1)) : box.clone().translate(centre.clone().negate());

    const animWrap = new THREE.Group();
    animWrap.name = 'THEATER_ANIM_WRAP';
    animWrap.add(model);
    optimizeModelForRendering(animWrap, gltf.animations);
    const channels = this.deps.prepareMaterials(animWrap, entry);

    const outer = new THREE.Group();
    outer.name = `THEATER_SPECIMEN_${index}`;
    outer.add(animWrap);

    const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    animWrap.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) originalMaterials.set(o as THREE.Mesh, (o as THREE.Mesh).material);
    });

    const scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xfff4e6, 2.1);
    key.position.set(8, 12, 10);
    const fill = new THREE.DirectionalLight(0x60a5fa, 0.8);
    fill.position.set(-10, -4, -8);
    scene.add(new THREE.AmbientLight(0x334155, 0.85), key, fill, outer);

    const overlay = new THREE.Scene();
    const ground = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
    const boundsHelper = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(0x38bdf8));
    const componentBox = new THREE.Box3();
    const componentHelper = new THREE.Box3Helper(componentBox, new THREE.Color(0xf43f5e));
    componentHelper.visible = false;
    const outlineGeo = new THREE.BufferGeometry();
    outlineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    const sectionOutline = new THREE.LineLoop(outlineGeo, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
    sectionOutline.visible = false;
    overlay.add(ground, boundsHelper, componentHelper, sectionOutline);

    // Trackable points: nodes that carry an authored name and still exist in the live
    // (optimised) model. Whole-model wrappers are not points.
    const trackable: THREE.Object3D[] = [];
    const seen = new Set<string>();
    const liveMeshes = countMeshesUnder(animWrap);
    animWrap.traverse((o) => {
      if (o === animWrap || o === model || !o.name || seen.has(o.name) || !authoredName(o)) return;
      if (/^(MERGED_|LOD_|SCREEN_SIZE_LOD|CONTEXT_)/.test(o.name)) return;
      if (liveMeshes > 1 && countMeshesUnder(o) === liveMeshes) return;
      seen.add(o.name);
      if (trackable.length < THEATER_BUDGET.maxTrackableNodes) trackable.push(o);
    });

    const animator = new DraxisAnimator(entry.animationProfile);
    animator.bind(animWrap, gltf.animations);
    animator.setEmissiveChannels(channels);
    animator.setCanonicalScale(entry.visualContract?.canonicalScaleMeters);

    return {
      index,
      entry,
      scene,
      overlay,
      outer,
      animWrap,
      animator,
      rawBox,
      placedBox: rawBox.clone(),
      measured,
      evidence: resolveMeasurementEvidence(entry),
      components,
      componentNodes,
      trackable,
      tracked: [],
      originalMaterials,
      boundsHelper,
      componentHelper,
      componentBox,
      selectedComponent: null,
      sectionOutline,
      sectionPlane: new THREE.Plane(),
      ground,
      overBudget: measured.triangles > THEATER_BUDGET.maxTrianglesPerSpecimen,
    };
  }

  /** Releases a slot's model, animator, overlays and every GPU resource it owns. */
  removeSpecimen(index: 0 | 1, notify = true): void {
    const slot = this.slots[index];
    if (!slot) return;
    this.slots[index] = null;
    slot.animator.dispose();
    for (const [mesh, mat] of slot.originalMaterials) mesh.material = mat;
    // Skinned meshes own a bone DataTexture once rendered; release it with the skeleton.
    slot.scene.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton?.dispose());
    const mats = new Set<THREE.Material>();
    collectMaterials(slot.scene, mats);
    collectMaterials(slot.overlay, mats);
    mats.delete(this.silhouetteMat);
    disposeGeometries(slot.scene);
    disposeGeometries(slot.overlay);
    mats.forEach(disposeMaterial);
    slot.boundsHelper.dispose();
    slot.componentHelper.dispose();
    slot.ground.dispose();
    slot.scene.clear();
    slot.overlay.clear();
    slot.originalMaterials.clear();
    slot.tracked = [];
    if (notify) {
      this.relayout(true);
      this.emit();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.removeSpecimen(0, false);
    this.removeSpecimen(1, false);
    this.loadTokens = this.loadTokens.map((t) => t + 1);
    this.silhouetteMat.dispose();
    this.disposed = true;
    this.onChange = null;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  // ---------------------------------------------------------------- comparison layout

  setScaleMode(mode: ComparisonScaleMode): void {
    this.scaleMode = mode;
    this.relayout(true);
    this.emit();
  }

  setAlignment(mode: AlignmentMode): void {
    this.alignment = mode;
    this.relayout(true);
    this.emit();
  }

  /** Recomputes per-specimen scale and alignment from rest-pose bounds (never per frame). */
  relayout(reframe: boolean): void {
    const loaded = this.loadedSlots();
    this.scaleResult = resolveComparisonScale(
      this.scaleMode,
      loaded.map((s) => ({ rawMaxExtent: s.measured.maxExtent, evidence: s.evidence, name: `${s.entry.code} ${s.entry.name}` })),
    );
    loaded.forEach((slot, k) => {
      const s = this.scaleResult.scales[k];
      const { box, offset } = placeBox(slot.rawBox, s, this.alignment);
      slot.outer.scale.setScalar(s);
      slot.outer.position.copy(offset);
      slot.outer.updateMatrixWorld(true);
      slot.placedBox.copy(box);
      slot.boundsHelper.box.copy(box);
      const groundY = this.alignment === 'baseline' ? 0 : box.min.y;
      slot.ground.position.y = groundY;
      this.clearTrails(slot);
    });
    this.updateSection();
    if (reframe) this.frame();
  }

  /** Frames both halves with the shared camera for the current view. */
  frame(): void {
    const pose = computeSharedCameraPose(this.view, this.loadedSlots().map((s) => s.placedBox));
    this.target.copy(pose.target);
    const cam = this.view === 'perspective' ? this.perspCam : this.orthoCam;
    cam.position.copy(pose.position);
    cam.up.set(0, 1, 0);
    cam.lookAt(pose.target);
    this.orthoHalfHeight = pose.orthoHalfHeight;
    this.orthoCam.zoom = 1;
    this.updateOrthoFrustum();
    this.onFrame?.();
  }

  /** UI hook to re-sync camera controls after framing. */
  onFrame: (() => void) | null = null;
  private orthoHalfHeight = 3;
  private aspect = 1;

  setAspect(aspect: number): void {
    this.aspect = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
    this.perspCam.aspect = this.aspect;
    this.perspCam.updateProjectionMatrix();
    this.updateOrthoFrustum();
  }

  private updateOrthoFrustum(): void {
    const h = this.orthoHalfHeight;
    this.orthoCam.left = -h * this.aspect;
    this.orthoCam.right = h * this.aspect;
    this.orthoCam.top = h;
    this.orthoCam.bottom = -h;
    this.orthoCam.updateProjectionMatrix();
  }

  setView(view: TheaterView): void {
    this.view = view;
    this.frame();
    this.emit();
  }

  // ---------------------------------------------------------------- inspection overlays

  setSilhouette(on: boolean): void {
    this.silhouette = on;
    for (const slot of this.loadedSlots()) {
      for (const [mesh, mat] of slot.originalMaterials) mesh.material = on ? this.silhouetteMat : mat;
    }
    this.emit();
  }

  setShowBounds(on: boolean): void {
    this.showBounds = on;
    this.emit();
  }

  setSection(patch: Partial<{ enabled: boolean; axis: SectionAxis; fraction: number }>): void {
    this.section = { ...this.section, ...patch };
    this.section.fraction = THREE.MathUtils.clamp(Number.isFinite(this.section.fraction) ? this.section.fraction : 0.5, 0, 1);
    this.updateSection();
    this.emit();
  }

  /** Each specimen is cut at the same fraction of its own displayed bounds along the same axis. */
  private updateSection(): void {
    for (const slot of this.loadedSlots()) {
      sectionPlaneFor(this.section.axis, this.section.fraction, slot.placedBox, slot.sectionPlane);
      const b = slot.placedBox;
      const ax = this.section.axis;
      // Plane normal is -axis, so `constant` is the cut coordinate along the axis.
      const cut = slot.sectionPlane.constant;
      const corners: [number, number, number][] =
        ax === 'x'
          ? [[cut, b.min.y, b.min.z], [cut, b.max.y, b.min.z], [cut, b.max.y, b.max.z], [cut, b.min.y, b.max.z]]
          : ax === 'y'
          ? [[b.min.x, cut, b.min.z], [b.max.x, cut, b.min.z], [b.max.x, cut, b.max.z], [b.min.x, cut, b.max.z]]
          : [[b.min.x, b.min.y, cut], [b.max.x, b.min.y, cut], [b.max.x, b.max.y, cut], [b.min.x, b.max.y, cut]];
      const attr = slot.sectionOutline.geometry.getAttribute('position') as THREE.BufferAttribute;
      corners.forEach((c, i) => attr.setXYZ(i, c[0], c[1], c[2]));
      attr.needsUpdate = true;
      slot.sectionOutline.geometry.computeBoundingSphere();
      slot.sectionOutline.visible = this.section.enabled;
    }
  }

  selectComponent(index: 0 | 1, name: string | null): void {
    const slot = this.slots[index];
    if (!slot) return;
    slot.selectedComponent = name && slot.components.components.some((c) => c.nodeName === name) ? name : null;
    slot.componentHelper.visible = slot.selectedComponent !== null;
    this.updateComponentBox(slot);
    this.emit();
  }

  /** 'live' when the authored node still exists after optimisation (box follows motion). */
  componentBoxSource(slot: SpecimenSlot): 'live' | 'rest-pose' | null {
    if (!slot.selectedComponent) return null;
    const node = slot.componentNodes.get(slot.selectedComponent);
    return node && isAttachedTo(node, slot.animWrap) ? 'live' : 'rest-pose';
  }

  private updateComponentBox(slot: SpecimenSlot): void {
    if (!slot.selectedComponent) return;
    const node = slot.componentNodes.get(slot.selectedComponent);
    if (node && isAttachedTo(node, slot.animWrap)) {
      slot.componentBox.setFromObject(node);
      return;
    }
    const comp = slot.components.components.find((c) => c.nodeName === slot.selectedComponent);
    if (comp) slot.componentBox.copy(comp.box).applyMatrix4(slot.outer.matrixWorld);
  }

  // ---------------------------------------------------------------- motion trails

  setTracked(index: 0 | 1, names: string[]): void {
    const slot = this.slots[index];
    if (!slot) return;
    for (const t of slot.tracked) {
      slot.overlay.remove(t.line);
      t.line.geometry.dispose();
      (t.line.material as THREE.Material).dispose();
    }
    slot.tracked = [];
    const unique = [...new Set(names)].slice(0, THEATER_BUDGET.maxTrackedPointsPerSpecimen);
    unique.forEach((name, i) => {
      const node = slot.trackable.find((n) => n.name === name);
      if (!node) return;
      const cap = THEATER_BUDGET.trailSamples;
      const scratch = new Float32Array(cap * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(scratch, 3));
      geo.setDrawRange(0, 0);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: TRAIL_COLORS[i % TRAIL_COLORS.length] }));
      line.frustumCulled = false;
      slot.overlay.add(line);
      slot.tracked.push({ name, node, buffer: new TrailBuffer(cap), line, scratch });
    });
    this.emit();
  }

  /** Chooses up to the budgeted number of trackable authored nodes, preferring extremities. */
  autoTrack(index: 0 | 1): string[] {
    const slot = this.slots[index];
    if (!slot) return [];
    const names = slot.trackable.map((n) => n.name).filter((n) => !/^SOCKET_/.test(n));
    const preferred = names.filter((n) => PREFERRED_TRACK.test(n));
    const pick = [...preferred, ...names.filter((n) => !preferred.includes(n))].slice(0, THEATER_BUDGET.maxTrackedPointsPerSpecimen);
    this.setTracked(index, pick);
    return pick;
  }

  setTrailsEnabled(on: boolean): void {
    this.trailsEnabled = on;
    this.loadedSlots().forEach((s) => this.clearTrails(s));
    this.emit();
  }

  private clearTrails(slot: SpecimenSlot): void {
    for (const t of slot.tracked) {
      t.buffer.clear();
      t.line.geometry.setDrawRange(0, 0);
    }
  }

  // ---------------------------------------------------------------- synchronised playback

  animators(): DraxisAnimator[] {
    return this.loadedSlots().map((s) => s.animator);
  }

  sharedBehaviours(): DraxisSemanticAnimation[] {
    return sharedSemantics(this.loadedSlots().map((s) => s.entry));
  }

  selectBehaviour(semantic: DraxisSemanticAnimation): boolean {
    const ok = this.playback.select(semantic, this.animators(), this.sharedBehaviours());
    this.loadedSlots().forEach((s) => this.clearTrails(s));
    this.emit();
    return ok;
  }

  setPlaying(playing: boolean): void {
    this.playback.setPlaying(playing, this.animators());
    this.emit();
  }

  setSpeed(speed: number): void {
    this.playback.setSpeed(speed, this.animators());
    this.emit();
  }

  restart(): void {
    this.playback.restart(this.animators());
    this.loadedSlots().forEach((s) => this.clearTrails(s));
    this.emit();
  }

  scrub(normalized: number): void {
    this.playback.scrub(normalized, this.animators());
    this.loadedSlots().forEach((s) => this.clearTrails(s));
    this.emit();
  }

  // ---------------------------------------------------------------- frame loop

  update(dt: number): void {
    if (this.disposed) return;
    const step = Math.min(0.1, Math.max(0, dt));
    this.trailClock += step;
    const sample = this.trailsEnabled && this.playback.state.playing && this.trailClock >= TRAIL_SAMPLE_INTERVAL;
    if (sample) this.trailClock = 0;
    const p = new THREE.Vector3();
    for (const slot of this.loadedSlots()) {
      slot.animator.update(step);
      slot.outer.updateMatrixWorld(true);
      slot.boundsHelper.visible = this.showBounds;
      if (slot.selectedComponent) this.updateComponentBox(slot);
      if (sample) {
        for (const t of slot.tracked) {
          t.node.getWorldPosition(p);
          t.buffer.push(p.x, p.y, p.z);
          const n = t.buffer.writeOrdered(t.scratch);
          t.line.geometry.setDrawRange(0, n);
          (t.line.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        }
      }
      for (const t of slot.tracked) t.line.visible = this.trailsEnabled;
    }
  }

  /** Renders both halves of a `width × height` drawing buffer through the shared camera. */
  render(renderer: TheaterRenderer, width: number, height: number): void {
    if (this.disposed) return;
    const half = Math.floor(width / 2);
    const cam = this.activeCamera;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    for (let i = 0; i < 2; i++) {
      const x = i * half;
      const w = i === 0 ? half : width - half;
      renderer.setViewport(x, 0, w, height);
      renderer.setScissor(x, 0, w, height);
      renderer.setClearColor(this.silhouette ? BG_PAPER : BG_DARK, 1);
      renderer.clear(true, true, true);
      const slot = this.slots[i];
      if (!slot) continue;
      slot.ground.visible = !this.silhouette || this.view !== 'perspective';
      renderer.clippingPlanes = this.section.enabled ? [slot.sectionPlane] : [];
      renderer.render(slot.scene, cam);
      renderer.clippingPlanes = [];
      renderer.clear(false, true, false);
      renderer.render(slot.overlay, cam);
    }
    renderer.setScissorTest(false);
    renderer.autoClear = true;
  }

  // ---------------------------------------------------------------- cards / plate / debug

  cards(): SpecimenCard[] {
    return this.loadedSlots().map((s) => {
      const cap = s.animator.getRigCapabilityReport();
      return buildSpecimenCard({
        slot: s.index === 0 ? 'A' : 'B',
        entry: s.entry,
        evidence: s.evidence,
        measured: s.measured,
        components: s.components,
        playback: {
          source: cap.animationSource,
          clip: s.animator.state.activeClipName,
          articulatedNodes: cap.articulatedNodeCount,
          skinned: cap.hasSkinnedMesh,
          limitations: cap.knownLimitations,
        },
        trackableCount: s.trackable.length,
        overBudget: s.overBudget,
      });
    });
  }

  plateDocument(): PlateDocument {
    return buildPlateDocument({
      cards: this.cards(),
      scale: this.scaleResult,
      view: this.view,
      alignment: this.alignment,
      section: this.section,
      playback: this.playback.state,
    });
  }

  debugSnapshot(): Record<string, unknown> {
    return {
      disposed: this.disposed,
      scaleMode: this.scaleMode,
      scaleAvailable: this.scaleResult.available,
      view: this.view,
      alignment: this.alignment,
      section: this.section,
      playback: { ...this.playback.state },
      slots: this.slots.map((s) =>
        s
          ? {
              id: s.entry.id,
              scale: s.outer.scale.x,
              position: s.outer.position.toArray(),
              placedBox: [s.placedBox.min.toArray(), s.placedBox.max.toArray()],
              triangles: s.measured.triangles,
              components: s.components.total,
              tracked: s.tracked.map((t) => t.name),
              normalizedTime: s.animator.getNormalizedTime(),
              semantic: s.animator.state.semantic,
              playing: s.animator.state.playing,
            }
          : null,
      ),
    };
  }

  private emit(): void {
    this.onChange?.();
  }
}
