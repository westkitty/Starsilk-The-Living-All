/**
 * Comparative Anatomy Theater — pure logic (no WebGL, no DOM).
 *
 * Two kinds of information are kept apart everywhere in this module:
 *  - CANONICAL facts: what the authoritative strain record (DRAXIS registry, generated from the
 *    Drakken Lineage compendium) states. Only read, never altered or extended.
 *  - MEASURED geometry: what the loaded GLB model actually contains (bounding boxes, authored
 *    node names, triangle counts). These describe the model, not the biology of the strain.
 *
 * Nothing here invents organs, capabilities, anatomy or strain relationships: component names
 * come verbatim from GLB node names, and every unsupported feature resolves to an explicit
 * "unavailable" state with a reason.
 */
import * as THREE from 'three';
import type { DraxisModelEntry, DraxisSemanticAnimation } from '../draxisRegistry';

// ------------------------------------------------------------------ budgets

/** Hard rendering / bookkeeping budgets for the theater. */
export const THEATER_BUDGET = {
  maxSpecimens: 2,
  maxPixelRatio: 1.5,
  maxTrackedPointsPerSpecimen: 3,
  trailSamples: 90,
  maxListedComponents: 64,
  maxTrackableNodes: 48,
  /** Per-specimen triangle ceiling; above it the specimen is flagged over budget. */
  maxTrianglesPerSpecimen: 150_000,
  plateWidth: 2400,
  /** Display size (scene units) the larger specimen is fitted to. */
  displaySize: 4,
} as const;

// ------------------------------------------------------------------ canonical measurement evidence

export interface MeasurementEvidence {
  /** True only when the record both claims a non-estimated scale AND states it in its own text. */
  confirmed: boolean;
  /** The registry value (may be a placeholder estimate). */
  registryMeters: number;
  registryFlaggedEstimated: boolean;
  /** Verbatim fragment of source text supporting the value, when found. */
  evidenceText: string | null;
  reason: string;
}

const LENGTH_RE = /(~|≈|approx(?:imately)?\.?\s*)?(\d[\d,]*(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|m|met(?:er|re)s?)\b/gi;

function toMeters(value: number, unit: string): number {
  return /^k/i.test(unit) ? value * 1000 : value;
}

/**
 * Decides whether a strain's canonical scale is a confirmed measurement.
 *
 * The registry generator infers most scales from family names (scaleIsEstimated = true). A few
 * records are flagged non-estimated by that same inference, so the flag alone is not trusted:
 * the record's own body description (silhouette / anatomy / segmentation) must state a length
 * that matches the registry value.
 */
export function resolveMeasurementEvidence(entry: DraxisModelEntry): MeasurementEvidence {
  const vc = entry.visualContract;
  const registryMeters = vc.canonicalScaleMeters;
  const base = { registryMeters, registryFlaggedEstimated: vc.scaleIsEstimated };
  if (vc.scaleIsEstimated) {
    return { ...base, confirmed: false, evidenceText: null, reason: 'Registry marks this scale as an estimate; no confirmed measurement exists.' };
  }
  if (!Number.isFinite(registryMeters) || registryMeters <= 0) {
    return { ...base, confirmed: false, evidenceText: null, reason: 'Registry scale value is missing or invalid.' };
  }
  const texts = [vc.silhouette, vc.anatomy, vc.segmentation].filter((t): t is string => typeof t === 'string');
  for (const text of texts) {
    LENGTH_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LENGTH_RE.exec(text))) {
      const value = toMeters(Number(m[2].replace(/,/g, '')), m[3]);
      if (Number.isFinite(value) && Math.abs(value - registryMeters) <= registryMeters * 0.01) {
        return { ...base, confirmed: true, evidenceText: m[0].trim(), reason: 'Scale stated in the strain record and matches the registry value.' };
      }
    }
  }
  return {
    ...base,
    confirmed: false,
    evidenceText: null,
    reason: 'Registry flags this scale as not estimated, but the strain record states no matching measurement; treated as unconfirmed.',
  };
}

// ------------------------------------------------------------------ comparison scale

export type ComparisonScaleMode = 'canonical' | 'normalized';

export interface ComparisonScaleResult {
  mode: ComparisonScaleMode;
  available: boolean;
  /** Why the requested mode cannot be shown (when unavailable). */
  reason: string | null;
  /** Scene scale applied to each specimen's raw model units. */
  scales: number[];
  /** Scene units per canonical metre (canonical mode only). */
  unitsPerMeter: number | null;
  label: string;
}

export interface ScaleInput {
  rawMaxExtent: number;
  evidence: MeasurementEvidence;
  name: string;
}

export const SCALE_MODE_LABEL: Record<ComparisonScaleMode, string> = {
  canonical: 'CANONICAL SCALE — sizes from confirmed strain-record measurements',
  normalized: 'NORMALIZED SIZE — each model fitted to the same size; NOT to scale',
};

/**
 * Computes per-specimen scene scales.
 *  - normalized: every model's largest measured dimension is fitted to `displaySize`.
 *  - canonical: the canonical length is mapped onto each model's largest measured dimension,
 *    and both share one units-per-metre factor (the larger fits `displaySize`). Requires a
 *    confirmed measurement for EVERY specimen; otherwise unavailable (never estimated).
 */
export function resolveComparisonScale(
  mode: ComparisonScaleMode,
  inputs: ScaleInput[],
  displaySize: number = THEATER_BUDGET.displaySize,
): ComparisonScaleResult {
  const safe = inputs.map((i) => Math.max(1e-6, Number.isFinite(i.rawMaxExtent) ? i.rawMaxExtent : 1));
  const normalized = safe.map((ext) => displaySize / ext);
  if (mode === 'normalized') {
    return { mode, available: true, reason: null, scales: normalized, unitsPerMeter: null, label: SCALE_MODE_LABEL.normalized };
  }
  const missing = inputs.filter((i) => !i.evidence.confirmed);
  if (inputs.length === 0 || missing.length > 0) {
    return {
      mode,
      available: false,
      reason: missing.length
        ? `Canonical scale unavailable: no confirmed measurement for ${missing.map((m) => m.name).join(', ')}.`
        : 'Canonical scale unavailable: no specimens loaded.',
      scales: normalized,
      unitsPerMeter: null,
      label: SCALE_MODE_LABEL.canonical,
    };
  }
  const maxMeters = Math.max(...inputs.map((i) => i.evidence.registryMeters));
  const unitsPerMeter = displaySize / maxMeters;
  const scales = inputs.map((i, k) => (i.evidence.registryMeters / safe[k]) * unitsPerMeter);
  return { mode, available: true, reason: null, scales, unitsPerMeter, label: SCALE_MODE_LABEL.canonical };
}

// ------------------------------------------------------------------ alignment

export type AlignmentMode = 'baseline' | 'center';

/**
 * Offset that places a (scaled) specimen box in its viewport: 'baseline' stands every specimen
 * on the same ground line (y = 0) centred in x/z; 'center' puts the box centre at the origin.
 */
export function computeAlignmentOffset(box: THREE.Box3, mode: AlignmentMode, out = new THREE.Vector3()): THREE.Vector3 {
  if (box.isEmpty()) return out.set(0, 0, 0);
  const c = box.getCenter(new THREE.Vector3());
  if (mode === 'center') return out.set(-c.x, -c.y, -c.z);
  return out.set(-c.x, -box.min.y, -c.z);
}

/** Scaled + aligned box of a raw (model-unit) box: what is actually shown in the viewport. */
export function placeBox(rawBox: THREE.Box3, scale: number, mode: AlignmentMode): { box: THREE.Box3; offset: THREE.Vector3 } {
  const scaled = rawBox.clone();
  scaled.min.multiplyScalar(scale);
  scaled.max.multiplyScalar(scale);
  const offset = computeAlignmentOffset(scaled, mode);
  scaled.translate(offset);
  return { box: scaled, offset };
}

// ------------------------------------------------------------------ measured geometry

export interface MeasuredGeometry {
  /** Rest-pose axis-aligned extents in raw model units (glTF axes, +Y up). */
  size: [number, number, number];
  maxExtent: number;
  /** Proportions relative to the largest extent (x : y : z). */
  proportions: [number, number, number];
  triangles: number;
  meshes: number;
  /** Authoring-context nodes removed before measuring (e.g. CONTEXT_LANDSCAPE ground planes). */
  excludedContextNodes: string[];
}

export function countTriangles(root: THREE.Object3D): { triangles: number; meshes: number } {
  let triangles = 0;
  let meshes = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    meshes++;
    const g = mesh.geometry;
    const count = g.index ? g.index.count : g.getAttribute('position')?.count ?? 0;
    triangles += Math.floor(count / 3);
  });
  return { triangles, meshes };
}

export function measureGeometry(root: THREE.Object3D, excludedContextNodes: string[] = []): { measured: MeasuredGeometry; box: THREE.Box3 } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const sizeV = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
  const maxExtent = Math.max(sizeV.x, sizeV.y, sizeV.z);
  const div = maxExtent > 0 ? maxExtent : 1;
  const { triangles, meshes } = countTriangles(root);
  return {
    box,
    measured: {
      size: [sizeV.x, sizeV.y, sizeV.z],
      maxExtent,
      proportions: [sizeV.x / div, sizeV.y / div, sizeV.z / div],
      triangles,
      meshes,
      excludedContextNodes,
    },
  };
}

/**
 * Dimensions in metres derived from the canonical length (mapped onto the largest measured
 * extent) and the model's measured proportions. Null unless the measurement is confirmed.
 */
export function deriveMeters(measured: MeasuredGeometry, evidence: MeasurementEvidence): [number, number, number] | null {
  if (!evidence.confirmed || measured.maxExtent <= 0) return null;
  const k = evidence.registryMeters / measured.maxExtent;
  return [measured.size[0] * k, measured.size[1] * k, measured.size[2] * k];
}

// ------------------------------------------------------------------ named components

export interface NamedComponent {
  /** Verbatim authored GLB name (node name, or mesh name for single-mesh nodes). */
  name: string;
  /** Scene-graph name assigned by the loader (unique; used to find the node). */
  nodeName: string;
  /** Name with trailing index removed, used to group repeated parts (e.g. CRYSTAL_0..6). */
  group: string;
  meshCount: number;
  /** Rest-pose bounds in specimen-local space (after centring), raw model units. */
  box: THREE.Box3;
  /** String-valued glTF `extras` authored on the node (e.g. anim_hint), verbatim. */
  notes: Record<string, string>;
}

export interface ComponentExtraction {
  components: NamedComponent[];
  total: number;
  truncated: boolean;
  unavailableReason: string | null;
}

/** Authoring / rig plumbing that is never presented as anatomy. */
const NON_ANATOMICAL_NAME = /^(SOCKET_|PIVOT_|CONTEXT_|MERGED_|LOD_|SCREEN_SIZE_LOD|ROOT$|Scene$|Armature|AuxScene)|_Rig$|^Rig$/i;

export function componentGroupName(name: string): string {
  return name.replace(/[ _-]+-?\d+(?:[ _-]+-?\d+)*$/, '').replace(/[ _]+$/, '') || name;
}

/** Placeholder names GLTFLoader invents for unnamed meshes (`mesh_3`, `mesh_3_1`). */
const LOADER_PLACEHOLDER = /^mesh_\d+(_\d+)?$/;

/**
 * The name an object carries in the SOURCE file, or null when it has none.
 * GLTFLoader records an authored node name verbatim in `userData.name`; a mesh without a node
 * name keeps its authored mesh name, unless that is one of the loader's own placeholders.
 */
export function authoredName(obj: THREE.Object3D): string | null {
  const fromNode = obj.userData?.name;
  if (typeof fromNode === 'string' && fromNode.trim()) return fromNode;
  if ((obj as THREE.Mesh).isMesh && obj.name && !LOADER_PLACEHOLDER.test(obj.name)) return obj.name;
  return null;
}

function collectNotes(obj: THREE.Object3D): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj.userData ?? {})) {
    if (k === 'name') continue;
    if (typeof v === 'string' && v.length <= 240) out[k] = v;
  }
  return out;
}

/** Number of meshes under `obj` (inclusive). */
export function countMeshesUnder(obj: THREE.Object3D): number {
  let n = 0;
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) n++;
  });
  return n;
}

/**
 * Lists named anatomical components exactly as authored in the GLB (node names + extras).
 * Must run BEFORE render optimisation (which merges static meshes and drops their names).
 * `centre` is subtracted so boxes are expressed in the specimen's centred local space.
 * Nodes that contain every mesh of the model (whole-model wrappers) are skipped.
 */
export function extractNamedComponents(
  root: THREE.Object3D,
  centre: THREE.Vector3 = new THREE.Vector3(),
  limit: number = THEATER_BUDGET.maxListedComponents,
): ComponentExtraction {
  root.updateMatrixWorld(true);
  const totalMeshes = countMeshesUnder(root);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const found: NamedComponent[] = [];
  root.traverse((o) => {
    const name = o === root ? null : authoredName(o);
    if (!name || (o as THREE.Bone).isBone || NON_ANATOMICAL_NAME.test(name)) return;
    let meshCount = 0;
    const box = new THREE.Box3();
    o.traverse((d) => {
      const mesh = d as THREE.Mesh;
      if (!mesh.isMesh) return;
      meshCount++;
      const b = new THREE.Box3().setFromObject(mesh);
      if (!b.isEmpty()) box.union(b.applyMatrix4(rootInv));
    });
    if (meshCount === 0 || box.isEmpty()) return;
    if (totalMeshes > 1 && meshCount === totalMeshes) return; // whole-model wrapper
    box.translate(centre.clone().negate());
    found.push({ name, nodeName: o.name, group: componentGroupName(name), meshCount, box, notes: collectNotes(o) });
  });
  if (found.length === 0) {
    return {
      components: [],
      total: 0,
      truncated: false,
      unavailableReason: 'This model carries no named anatomical components in its source metadata (unnamed or single-body geometry).',
    };
  }
  return { components: found.slice(0, limit), total: found.length, truncated: found.length > limit, unavailableReason: null };
}

// ------------------------------------------------------------------ section planes

export type SectionAxis = 'x' | 'y' | 'z';

/**
 * Clipping plane through `box` at `fraction` (0..1) along `axis`. Geometry on the far side
 * (axis value greater than the cut) is clipped away; three.js keeps fragments with
 * `plane.distanceToPoint(p) >= 0`.
 */
export function sectionPlaneFor(axis: SectionAxis, fraction: number, box: THREE.Box3, out = new THREE.Plane()): THREE.Plane {
  const f = THREE.MathUtils.clamp(Number.isFinite(fraction) ? fraction : 0.5, 0, 1);
  const lo = box.min[axis];
  const hi = box.max[axis];
  const cut = lo + (hi - lo) * f;
  const normal = new THREE.Vector3(axis === 'x' ? -1 : 0, axis === 'y' ? -1 : 0, axis === 'z' ? -1 : 0);
  return out.set(normal, cut);
}

// ------------------------------------------------------------------ motion trails

/** Fixed-capacity ring buffer of 3D samples: no allocation after construction. */
export class TrailBuffer {
  private readonly data: Float32Array;
  private head = 0;
  private count = 0;

  constructor(public readonly capacity: number = THEATER_BUDGET.trailSamples) {
    this.data = new Float32Array(Math.max(2, capacity) * 3);
  }

  get length(): number {
    return this.count;
  }

  push(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    const i = this.head * 3;
    this.data[i] = x;
    this.data[i + 1] = y;
    this.data[i + 2] = z;
    this.head = (this.head + 1) % this.capacity;
    this.count = Math.min(this.capacity, this.count + 1);
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Writes samples oldest → newest into `out` (length ≥ capacity*3); returns sample count. */
  writeOrdered(out: Float32Array): number {
    const start = (this.head - this.count + this.capacity) % this.capacity;
    for (let k = 0; k < this.count; k++) {
      const src = ((start + k) % this.capacity) * 3;
      out[k * 3] = this.data[src];
      out[k * 3 + 1] = this.data[src + 1];
      out[k * 3 + 2] = this.data[src + 2];
    }
    return this.count;
  }
}

// ------------------------------------------------------------------ synchronized playback

/** The subset of DraxisAnimator the theater drives. */
export interface PlaybackTarget {
  selectSemantic(s: DraxisSemanticAnimation): void;
  setPlaying(p: boolean): void;
  setSpeed(s: number): void;
  restart(): void;
  scrub(n: number): void;
  getNormalizedTime(): number;
}

export interface SyncedPlaybackState {
  semantic: DraxisSemanticAnimation;
  playing: boolean;
  speed: number;
}

/** Behaviours both specimens' records list (registry `semanticAnimations`), in canonical order. */
export function sharedSemantics(entries: Pick<DraxisModelEntry, 'semanticAnimations'>[]): DraxisSemanticAnimation[] {
  if (entries.length === 0) return [];
  const [first, ...rest] = entries;
  return first.semanticAnimations.filter((s) => rest.every((e) => e.semanticAnimations.includes(s)));
}

/**
 * One playback state applied identically to every specimen: same behaviour, play state,
 * speed, restart instant and normalised scrub position.
 */
export class SyncedPlayback {
  state: SyncedPlaybackState = { semantic: 'idle', playing: true, speed: 1 };

  apply(targets: PlaybackTarget[]): void {
    for (const t of targets) {
      t.selectSemantic(this.state.semantic);
      t.setSpeed(this.state.speed);
      t.setPlaying(this.state.playing);
    }
  }

  select(semantic: DraxisSemanticAnimation, targets: PlaybackTarget[], allowed: DraxisSemanticAnimation[]): boolean {
    if (!allowed.includes(semantic)) return false;
    this.state.semantic = semantic;
    for (const t of targets) t.selectSemantic(semantic);
    this.restart(targets);
    return true;
  }

  setPlaying(playing: boolean, targets: PlaybackTarget[]): void {
    this.state.playing = playing;
    for (const t of targets) t.setPlaying(playing);
  }

  setSpeed(speed: number, targets: PlaybackTarget[]): void {
    this.state.speed = THREE.MathUtils.clamp(Number.isFinite(speed) ? speed : 1, 0.05, 4);
    for (const t of targets) t.setSpeed(this.state.speed);
  }

  restart(targets: PlaybackTarget[]): void {
    for (const t of targets) t.restart();
  }

  scrub(normalized: number, targets: PlaybackTarget[]): void {
    const n = THREE.MathUtils.clamp(Number.isFinite(normalized) ? normalized : 0, 0, 1);
    this.setPlaying(false, targets);
    for (const t of targets) t.scrub(n);
  }
}

// ------------------------------------------------------------------ views

export type TheaterView = 'perspective' | 'ortho_front' | 'ortho_side' | 'ortho_top';

export const ORTHO_VIEW_DIRECTIONS: Record<Exclude<TheaterView, 'perspective'>, [number, number, number]> = {
  ortho_front: [0, 0, 1],
  ortho_side: [1, 0, 0],
  ortho_top: [0, 1, 0],
};

/**
 * Camera pose shared by both viewports: the same object is rendered into both halves, so
 * orbit and zoom are synchronised by construction. Target is the mid-height of the taller
 * displayed specimen; distance frames the larger one.
 */
export function computeSharedCameraPose(
  view: TheaterView,
  placedBoxes: THREE.Box3[],
): { position: THREE.Vector3; target: THREE.Vector3; orthoHalfHeight: number } {
  const union = new THREE.Box3();
  placedBoxes.forEach((b) => {
    if (!b.isEmpty()) union.union(b);
  });
  if (union.isEmpty()) union.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2, 1));
  const size = union.getSize(new THREE.Vector3());
  const target = union.getCenter(new THREE.Vector3());
  const radius = Math.max(0.5, size.length() * 0.5);
  const dist = radius * 2.6;
  if (view === 'perspective') {
    return { position: target.clone().add(new THREE.Vector3(0.72, 0.42, 0.82).normalize().multiplyScalar(dist)), target, orthoHalfHeight: radius * 1.1 };
  }
  const d = ORTHO_VIEW_DIRECTIONS[view];
  const position = target.clone().add(new THREE.Vector3(...d).multiplyScalar(dist));
  // A top view looks straight down; nudge to keep OrbitControls' up-vector well defined.
  if (view === 'ortho_top') position.z += 1e-3;
  return { position, target, orthoHalfHeight: radius * 1.05 };
}

// ------------------------------------------------------------------ specimen cards

export interface SpecimenCard {
  slot: 'A' | 'B';
  id: string;
  title: string;
  canonical: { label: string; value: string }[];
  measured: { label: string; value: string }[];
  unavailable: string[];
}

const fmt = (n: number, d = 3) => (Number.isFinite(n) ? n.toFixed(d) : '—');
const fmtMeters = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(m < 10 ? 2 : 0)} m`);

export interface CardInput {
  slot: 'A' | 'B';
  entry: DraxisModelEntry;
  evidence: MeasurementEvidence;
  measured: MeasuredGeometry;
  components: ComponentExtraction;
  playback: { source: string; clip: string | null; articulatedNodes: number; skinned: boolean; limitations: string[] };
  trackableCount: number;
  overBudget: boolean;
}

export function buildSpecimenCard(input: CardInput): SpecimenCard {
  const { entry: e, evidence, measured: m } = input;
  const unavailable: string[] = [];
  const canonical = [
    { label: 'Code / name', value: `${e.code} ${e.name}` },
    { label: 'Family · subtype', value: `${e.family} · ${e.subtype}` },
    { label: 'Canon status', value: e.canonStatus },
    { label: 'Symmetry (record)', value: e.visualContract.symmetry },
    { label: 'Locomotion (record)', value: e.visualContract.locomotion },
    {
      label: 'Canonical scale',
      value: evidence.confirmed ? `${fmtMeters(evidence.registryMeters)} — confirmed ("${evidence.evidenceText}")` : 'No confirmed measurement',
    },
  ];
  if (!evidence.confirmed) {
    canonical.push({ label: 'Registry scale value', value: `${fmtMeters(evidence.registryMeters)} (unconfirmed — ${evidence.registryFlaggedEstimated ? 'estimate' : 'unsupported by record text'})` });
    unavailable.push(`Canonical measurement: ${evidence.reason}`);
  }
  const derived = deriveMeters(m, evidence);
  const measured = [
    { label: 'Bounds X · Y(up) · Z', value: `${fmt(m.size[0])} · ${fmt(m.size[1])} · ${fmt(m.size[2])} model units` },
    { label: 'Proportions X:Y:Z', value: `${fmt(m.proportions[0], 2)} : ${fmt(m.proportions[1], 2)} : ${fmt(m.proportions[2], 2)}` },
    { label: 'Triangles · meshes', value: `${m.triangles.toLocaleString('en-US')} · ${m.meshes}${input.overBudget ? ' (over theater budget)' : ''}` },
    {
      label: 'Named components',
      value: input.components.unavailableReason ? 'none in source metadata' : `${input.components.total}${input.components.truncated ? ` (first ${input.components.components.length} listed)` : ''}`,
    },
    { label: 'Motion source', value: `${input.playback.source}${input.playback.clip ? ` · clip "${input.playback.clip}"` : ''} · ${input.playback.articulatedNodes} articulated nodes${input.playback.skinned ? ' · skinned' : ''}` },
    { label: 'Trackable named points', value: String(input.trackableCount) },
  ];
  if (derived) {
    measured.push({
      label: 'Derived size (assumes canonical length = largest model dimension)',
      value: `${derived.map((v) => fmtMeters(v)).join(' · ')} — model-dependent, not a canonical fact`,
    });
  }
  if (m.excludedContextNodes.length) {
    measured.push({ label: 'Excluded authoring context', value: m.excludedContextNodes.join(', ') });
  }
  if (input.components.unavailableReason) unavailable.push(`Component inspection: ${input.components.unavailableReason}`);
  if (input.trackableCount === 0) unavailable.push('Motion trails: no named nodes survive in the live model to track.');
  input.playback.limitations.forEach((l) => unavailable.push(`Motion: ${l}`));
  return { slot: input.slot, id: e.id, title: `${input.slot} · ${e.code} ${e.name}`, canonical, measured, unavailable };
}

// ------------------------------------------------------------------ research plate document

export interface PlateDocument {
  schema: 'draxis-research-plate/1';
  title: string;
  createdAt: string;
  scaleMode: { mode: ComparisonScaleMode; label: string; available: boolean; reason: string | null };
  view: TheaterView;
  alignment: AlignmentMode;
  section: { enabled: boolean; axis: SectionAxis; fraction: number } | null;
  playback: SyncedPlaybackState;
  cards: SpecimenCard[];
  disclaimers: string[];
}

export const PLATE_DISCLAIMERS = [
  'MEASURED values describe the loaded 3D model geometry (rest pose, model units), not the biology of the strain.',
  'CANONICAL values are quoted from the DRAXIS strain registry; scales without a confirmed measurement are not used for comparison.',
  'Canonical-scale views and derived metres map each confirmed canonical length onto the model\'s largest measured dimension; they inherit the model\'s proportions.',
  'Component names are verbatim GLB node names from the source models; no internal organs or structures are implied.',
  'Section planes cut authored surface geometry only; cut faces are not capped and reveal no interior anatomy.',
];

export function buildPlateDocument(args: {
  cards: SpecimenCard[];
  scale: ComparisonScaleResult;
  view: TheaterView;
  alignment: AlignmentMode;
  section: { enabled: boolean; axis: SectionAxis; fraction: number };
  playback: SyncedPlaybackState;
  createdAt?: string;
}): PlateDocument {
  return {
    schema: 'draxis-research-plate/1',
    title: `DRAXIS Comparative Anatomy Plate — ${args.cards.map((c) => c.title.replace(/^[AB] · /, '')).join(' vs ')}`,
    createdAt: args.createdAt ?? new Date().toISOString(),
    scaleMode: { mode: args.scale.mode, label: args.scale.available ? args.scale.label : SCALE_MODE_LABEL.normalized, available: args.scale.available, reason: args.scale.reason },
    view: args.view,
    alignment: args.alignment,
    section: args.section.enabled ? { ...args.section } : null,
    playback: { ...args.playback },
    cards: args.cards,
    disclaimers: [...PLATE_DISCLAIMERS],
  };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
