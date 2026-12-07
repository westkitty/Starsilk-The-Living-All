import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DRAXIS_REGISTRY, getDraxisEntry, type DraxisModelEntry } from '../src/draxis/draxisRegistry';
import {
  THEATER_BUDGET,
  SyncedPlayback,
  TrailBuffer,
  buildPlateDocument,
  authoredName,
  componentGroupName,
  computeAlignmentOffset,
  computeSharedCameraPose,
  extractNamedComponents,
  placeBox,
  resolveComparisonScale,
  resolveMeasurementEvidence,
  sectionPlaneFor,
  sharedSemantics,
  type PlaybackTarget,
} from '../src/draxis/theater/theaterCore';
import { TheaterEngine, type LoadedGltf, type TheaterRenderer } from '../src/draxis/theater/theaterEngine';

const egg = getDraxisEntry('000_the_egg')!;
const ringthroat = getDraxisEntry('029_ringthroat')!;
const gorevault = getDraxisEntry('044_gorevault')!;

// ---------------------------------------------------------------- fixtures

/** A small named model: body + two named limbs + a socket + a nested unnamed mesh. */
function syntheticModel(sx: number, sy: number, sz: number, prefix = 'T'): THREE.Group {
  const scene = new THREE.Group();
  scene.name = 'Scene';
  const top = new THREE.Group();
  top.name = `${prefix}_MODEL_ROOT`;
  const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
  body.name = `${prefix}_Body`;
  body.position.set(5, 7, -3); // deliberately off-origin: the theater must centre it
  const limbL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial());
  limbL.name = 'Limb_L_0';
  limbL.position.set(5 + sx / 2, 7, -3);
  limbL.userData = { anim_hint: 'sway', numeric: 3 };
  const limbR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial());
  limbR.name = 'Limb_R_0';
  limbR.position.set(5 - sx / 2, 7, -3);
  const socket = new THREE.Object3D();
  socket.name = 'SOCKET_intake';
  top.add(body, limbL, limbR, socket);
  scene.add(top);
  // GLTFLoader records authored node names verbatim in userData.name.
  for (const o of [top, body, limbL, limbR, socket]) o.userData.name = o.name;
  return scene;
}

/** Same model plus a skinned mesh whose skeleton owns a bone texture once rendered. */
function skinnedModel(): THREE.Group {
  const scene = syntheticModel(2, 1, 1);
  const bone = new THREE.Bone();
  bone.name = 'SPINE_00';
  bone.userData.name = 'SPINE_00';
  const geo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const count = geo.getAttribute('position').count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const skinned = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  skinned.name = 'BODY';
  skinned.userData.name = 'BODY';
  skinned.add(bone);
  skinned.bind(new THREE.Skeleton([bone]));
  scene.children[0].add(skinned);
  return scene;
}

function fakeLoader(models: Record<string, () => THREE.Object3D>) {
  const calls: string[] = [];
  const pending: { url: string; resolve: (g: LoadedGltf) => void }[] = [];
  return {
    calls,
    pending,
    manual: false,
    loadGltf(url: string): Promise<LoadedGltf> {
      calls.push(url);
      const make = models[url];
      if (!make) return Promise.reject(new Error('404'));
      if (this.manual) return new Promise((resolve) => pending.push({ url, resolve: (g) => resolve(g) }));
      return Promise.resolve({ scene: make(), animations: [] });
    },
  };
}

function trackDisposals(root: THREE.Object3D): { geometries: Set<THREE.BufferGeometry>; materials: Set<THREE.Material>; disposed: Set<object> } {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const disposed = new Set<object>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    geometries.add(m.geometry);
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => materials.add(mat));
  });
  geometries.forEach((g) => g.addEventListener('dispose', () => disposed.add(g)));
  materials.forEach((mt) => mt.addEventListener('dispose', () => disposed.add(mt)));
  return { geometries, materials, disposed };
}

class FakeRenderer implements TheaterRenderer {
  autoClear = true;
  clippingPlanes: THREE.Plane[] = [];
  viewport: number[] = [];
  calls: { scene: THREE.Object3D; camera: THREE.Camera; viewport: number[]; planes: number }[] = [];
  setViewport(x: number, y: number, w: number, h: number) {
    this.viewport = [x, y, w, h];
  }
  setScissor() {}
  setScissorTest() {}
  setClearColor() {}
  clear() {}
  render(scene: THREE.Object3D, camera: THREE.Camera) {
    this.calls.push({ scene, camera, viewport: [...this.viewport], planes: this.clippingPlanes.length });
  }
}

function makeEngine(models: Record<string, () => THREE.Object3D>) {
  const loader = fakeLoader(models);
  const engine = new TheaterEngine({ loadGltf: (u) => loader.loadGltf(u), prepareMaterials: () => [] });
  return { engine, loader };
}

// ---------------------------------------------------------------- canonical vs measured

describe('Anatomy Theater — canonical measurement evidence', () => {
  it('confirms only scales stated in the strain record itself', () => {
    const e = resolveMeasurementEvidence(egg);
    expect(e.confirmed).toBe(true);
    expect(e.registryMeters).toBe(3);
    expect(e.evidenceText).toMatch(/3\s*m/);
  });

  it('does not trust a non-estimated flag that the record text does not support', () => {
    for (const id of ['051_shrinehunger', '054_cradle_exe']) {
      const entry = getDraxisEntry(id)!;
      expect(entry.visualContract.scaleIsEstimated).toBe(false); // registry flag as generated
      const ev = resolveMeasurementEvidence(entry);
      expect(ev.confirmed).toBe(false);
      expect(ev.reason).toMatch(/treated as unconfirmed/);
    }
  });

  it('treats every estimated registry scale as unconfirmed, and never mutates the registry', () => {
    const before = JSON.stringify(DRAXIS_REGISTRY);
    const confirmed = DRAXIS_REGISTRY.filter((e) => resolveMeasurementEvidence(e).confirmed).map((e) => e.id);
    expect(confirmed).toEqual(['000_the_egg']);
    expect(JSON.stringify(DRAXIS_REGISTRY)).toBe(before);
  });
});

describe('Anatomy Theater — comparison scale modes', () => {
  const ev = (entry: DraxisModelEntry) => resolveMeasurementEvidence(entry);

  it('normalized mode fits every specimen to the same displayed size', () => {
    const r = resolveComparisonScale('normalized', [
      { rawMaxExtent: 2, evidence: ev(egg), name: 'a' },
      { rawMaxExtent: 50, evidence: ev(ringthroat), name: 'b' },
    ]);
    expect(r.available).toBe(true);
    expect(r.unitsPerMeter).toBeNull();
    expect(2 * r.scales[0]).toBeCloseTo(THEATER_BUDGET.displaySize, 9);
    expect(50 * r.scales[1]).toBeCloseTo(THEATER_BUDGET.displaySize, 9);
    expect(r.label).toMatch(/NOT to scale/);
  });

  it('canonical mode is unavailable (with a named reason) when any specimen lacks a confirmed measurement', () => {
    const r = resolveComparisonScale('canonical', [
      { rawMaxExtent: 2, evidence: ev(egg), name: '000 THE EGG' },
      { rawMaxExtent: 5, evidence: ev(ringthroat), name: '029 RINGTHROAT' },
    ]);
    expect(r.available).toBe(false);
    expect(r.reason).toContain('029 RINGTHROAT');
    expect(r.reason).not.toContain('THE EGG');
    // Falls back to normalized geometry rather than estimated sizes.
    expect(5 * r.scales[1]).toBeCloseTo(THEATER_BUDGET.displaySize, 9);
  });

  it('canonical mode preserves the true ratio of confirmed lengths, independent of model units', () => {
    const big = { ...ev(egg), registryMeters: 12 };
    const r = resolveComparisonScale('canonical', [
      { rawMaxExtent: 0.7, evidence: ev(egg), name: 'egg' },
      { rawMaxExtent: 31, evidence: big, name: 'synthetic 12 m' },
    ]);
    expect(r.available).toBe(true);
    const shownA = 0.7 * r.scales[0];
    const shownB = 31 * r.scales[1];
    expect(shownB / shownA).toBeCloseTo(12 / 3, 9);
    expect(shownB).toBeCloseTo(THEATER_BUDGET.displaySize, 9);
    expect(r.unitsPerMeter! * 12).toBeCloseTo(shownB, 9);
  });
});

// ---------------------------------------------------------------- alignment + transforms

describe('Anatomy Theater — alignment and transforms', () => {
  it('baseline alignment stands both specimens on y = 0, centred in x/z', () => {
    const a = new THREE.Box3(new THREE.Vector3(-1, -3, -2), new THREE.Vector3(3, 1, 0));
    const b = new THREE.Box3(new THREE.Vector3(-0.2, -0.1, -0.2), new THREE.Vector3(0.2, 0.5, 0.2));
    const pa = placeBox(a, 2, 'baseline').box;
    const pb = placeBox(b, 7, 'baseline').box;
    for (const p of [pa, pb]) {
      expect(p.min.y).toBeCloseTo(0, 9);
      const c = p.getCenter(new THREE.Vector3());
      expect(c.x).toBeCloseTo(0, 9);
      expect(c.z).toBeCloseTo(0, 9);
    }
    expect(pa.getSize(new THREE.Vector3()).y).toBeCloseTo(8, 9);
  });

  it('centre alignment puts the box centre at the origin; empty boxes get no offset', () => {
    const box = new THREE.Box3(new THREE.Vector3(2, 2, 2), new THREE.Vector3(4, 6, 8));
    const off = computeAlignmentOffset(box, 'center');
    expect(off.toArray()).toEqual([-3, -4, -5]);
    expect(computeAlignmentOffset(new THREE.Box3(), 'baseline').toArray()).toEqual([0, 0, 0]);
  });

  it('the engine applies scale + alignment on an outer group and leaves the animator target at identity', async () => {
    const { engine } = makeEngine({
      [egg.glbPath]: () => syntheticModel(2, 1, 1),
      [ringthroat.glbPath]: () => syntheticModel(10, 4, 6),
    });
    await engine.loadSpecimen(0, egg);
    await engine.loadSpecimen(1, ringthroat);
    const [a, b] = engine.loadedSlots();
    for (const s of [a, b]) {
      expect(s.animWrap.position.length()).toBeCloseTo(0, 9);
      expect(s.animWrap.scale.x).toBe(1);
      const world = new THREE.Box3().setFromObject(s.animWrap);
      expect(world.min.y).toBeCloseTo(0, 6); // common baseline
      const size = world.getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(THEATER_BUDGET.displaySize, 6); // normalized
    }
    // Measured geometry is in raw model units, independent of display scale.
    expect(a.measured.size[0]).toBeCloseTo(2.2, 6);
    expect(b.measured.size[0]).toBeCloseTo(10.2, 6);
    engine.setAlignment('center');
    const c = new THREE.Box3().setFromObject(a.animWrap).getCenter(new THREE.Vector3());
    expect(c.length()).toBeCloseTo(0, 6);
    engine.dispose();
  });
});

// ---------------------------------------------------------------- components

describe('Anatomy Theater — named components from source metadata', () => {
  it('lists authored node names verbatim and skips sockets, pivots and whole-model wrappers', () => {
    const model = syntheticModel(2, 1, 1);
    const pivot = new THREE.Group();
    pivot.name = 'PIVOT_HEAD';
    pivot.userData.name = 'PIVOT_HEAD';
    pivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1)));
    model.getObjectByName('T_MODEL_ROOT')!.add(pivot); // pivots live inside the model hierarchy
    const res = extractNamedComponents(model);
    const names = res.components.map((c) => c.name).sort();
    expect(names).toEqual(['Limb_L_0', 'Limb_R_0', 'T_Body']);
    expect(res.unavailableReason).toBeNull();
    const limb = res.components.find((c) => c.name === 'Limb_L_0')!;
    expect(limb.notes).toEqual({ anim_hint: 'sway' }); // only string extras, verbatim
    expect(limb.group).toBe('Limb_L');
  });

  it('reports an explicit unavailable state for unnamed geometry and honours the listing budget', () => {
    const unnamed = new THREE.Group();
    unnamed.add(new THREE.Mesh(new THREE.BoxGeometry()), new THREE.Mesh(new THREE.BoxGeometry()));
    const none = extractNamedComponents(unnamed);
    expect(none.components).toHaveLength(0);
    expect(none.unavailableReason).toMatch(/no named anatomical components/);

    const many = new THREE.Group();
    for (let i = 0; i < 80; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry());
      m.name = `Plate_${i}`;
      many.add(m);
    }
    const capped = extractNamedComponents(many);
    expect(capped.total).toBe(80);
    expect(capped.components).toHaveLength(THEATER_BUDGET.maxListedComponents);
    expect(capped.truncated).toBe(true);
  });

  it('never presents loader-invented placeholder names (mesh_N) as components', () => {
    const placeholders = new THREE.Group();
    ['mesh_0', 'mesh_1', 'mesh_1_1'].forEach((n) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry());
      m.name = n; // what GLTFLoader assigns to an unnamed mesh
      placeholders.add(m);
    });
    expect(authoredName(placeholders.children[0])).toBeNull();
    const res = extractNamedComponents(placeholders);
    expect(res.components).toHaveLength(0);
    expect(res.unavailableReason).not.toBeNull();
    const verbatim = new THREE.Group();
    verbatim.name = 'cyan_dorsal_stripe_00'; // loader-sanitised
    verbatim.userData.name = 'cyan dorsal stripe 00'; // authored original
    expect(authoredName(verbatim)).toBe('cyan dorsal stripe 00');
  });

  it('groups repeated parts by stripping trailing indices only', () => {
    expect(componentGroupName('CRYSTAL_3')).toBe('CRYSTAL');
    expect(componentGroupName('cyan dorsal mineral stripe 01 2')).toBe('cyan dorsal mineral stripe');
    expect(componentGroupName('TassetSide_-1')).toBe('TassetSide');
    expect(componentGroupName('Head_Assembly')).toBe('Head_Assembly');
  });
});

// ---------------------------------------------------------------- section planes + trails

describe('Anatomy Theater — section planes and motion trails', () => {
  it('cuts at the requested fraction of the box and keeps the near side', () => {
    const box = new THREE.Box3(new THREE.Vector3(-2, 0, -1), new THREE.Vector3(2, 4, 1));
    const p = sectionPlaneFor('y', 0.25, box);
    expect(p.distanceToPoint(new THREE.Vector3(0, 0.5, 0))).toBeGreaterThan(0); // kept
    expect(p.distanceToPoint(new THREE.Vector3(0, 1.5, 0))).toBeLessThan(0); // clipped
    expect(p.distanceToPoint(new THREE.Vector3(0, 1, 0))).toBeCloseTo(0, 9);
    expect(sectionPlaneFor('x', 7, box).constant).toBeCloseTo(2, 9); // clamped to 1
    expect(sectionPlaneFor('x', Number.NaN, box).constant).toBeCloseTo(0, 9); // NaN -> 0.5
  });

  it('trail buffers are bounded rings returned oldest -> newest, rejecting non-finite samples', () => {
    const t = new TrailBuffer(4);
    for (let i = 0; i < 6; i++) t.push(i, i * 10, 0);
    t.push(Number.NaN, 0, 0);
    expect(t.length).toBe(4);
    const out = new Float32Array(12);
    expect(t.writeOrdered(out)).toBe(4);
    expect([out[0], out[3], out[6], out[9]]).toEqual([2, 3, 4, 5]);
    t.clear();
    expect(t.length).toBe(0);
  });
});

// ---------------------------------------------------------------- synchronized controls

class FakeTarget implements PlaybackTarget {
  semantic = 'idle';
  playing = true;
  speed = 1;
  time = 0;
  restarts = 0;
  selectSemantic(s: string) {
    this.semantic = s;
  }
  setPlaying(p: boolean) {
    this.playing = p;
  }
  setSpeed(s: number) {
    this.speed = s;
  }
  restart() {
    this.restarts++;
    this.time = 0;
  }
  scrub(n: number) {
    this.time = n;
  }
  getNormalizedTime() {
    return this.time;
  }
}

describe('Anatomy Theater — synchronized controls', () => {
  it('one playback state drives every specimen identically', () => {
    const a = new FakeTarget();
    const b = new FakeTarget();
    const sync = new SyncedPlayback();
    expect(sync.select('action', [a, b], ['idle', 'action'])).toBe(true);
    expect(sync.select('turn', [a, b], ['idle', 'action'])).toBe(false); // unsupported by both records
    sync.setSpeed(2, [a, b]);
    sync.scrub(0.4, [a, b]);
    for (const t of [a, b]) {
      expect(t.semantic).toBe('action');
      expect(t.speed).toBe(2);
      expect(t.playing).toBe(false);
      expect(t.time).toBeCloseTo(0.4, 9);
      expect(t.restarts).toBe(1);
    }
    sync.setSpeed(Number.NaN, [a]);
    expect(a.speed).toBe(1);
  });

  it('shared behaviours are the intersection of both strain records', () => {
    expect(sharedSemantics([egg, ringthroat])).toEqual(egg.semanticAnimations.filter((s) => ringthroat.semanticAnimations.includes(s)));
    expect(sharedSemantics([{ semanticAnimations: ['idle', 'action'] }, { semanticAnimations: ['action'] }])).toEqual(['action']);
    expect(sharedSemantics([])).toEqual([]);
  });

  it('both viewports render through the same camera; orthographic views look down the requested axis', () => {
    const boxes = [new THREE.Box3(new THREE.Vector3(-2, 0, -1), new THREE.Vector3(2, 3, 1))];
    const front = computeSharedCameraPose('ortho_front', boxes);
    const dir = front.position.clone().sub(front.target).normalize();
    expect(dir.z).toBeCloseTo(1, 6);
    const side = computeSharedCameraPose('ortho_side', boxes);
    expect(side.position.clone().sub(side.target).normalize().x).toBeCloseTo(1, 6);
  });

  it('engine render splits the buffer, uses one camera for both halves, and clips only specimen geometry', async () => {
    const { engine } = makeEngine({
      [egg.glbPath]: () => syntheticModel(2, 1, 1),
      [gorevault.glbPath]: () => syntheticModel(6, 3, 2),
    });
    await engine.loadSpecimen(0, egg);
    await engine.loadSpecimen(1, gorevault);
    engine.setSection({ enabled: true, axis: 'x', fraction: 0.3 });
    const r = new FakeRenderer();
    engine.render(r, 1000, 500);
    expect(r.calls).toHaveLength(4); // specimen + overlay per half
    expect(new Set(r.calls.map((c) => c.camera)).size).toBe(1);
    expect(r.calls[0].viewport).toEqual([0, 0, 500, 500]);
    expect(r.calls[2].viewport).toEqual([500, 0, 500, 500]);
    expect(r.calls.map((c) => c.planes)).toEqual([1, 0, 1, 0]);

    // Zooming the shared ortho camera affects both halves at once.
    engine.setView('ortho_side');
    engine.orthoCam.zoom = 2.5;
    const r2 = new FakeRenderer();
    engine.render(r2, 1000, 500);
    expect(r2.calls.every((c) => c.camera === engine.orthoCam)).toBe(true);

    // Synchronized playback through the real animators.
    expect(engine.selectBehaviour('action')).toBe(true);
    engine.scrub(0.5);
    for (const s of engine.loadedSlots()) {
      expect(s.animator.state.semantic).toBe('action');
      expect(s.animator.state.playing).toBe(false);
      expect(s.animator.getNormalizedTime()).toBeCloseTo(0.5, 6);
    }
    engine.setPlaying(true);
    engine.setSpeed(2);
    engine.update(0.05);
    expect(engine.loadedSlots().every((s) => s.animator.state.playing && s.animator.state.speed === 2)).toBe(true);
    engine.dispose();
  });
});

// ---------------------------------------------------------------- engine behaviour + disposal

describe('Anatomy Theater — engine states, trails and model disposal', () => {
  it('canonical request on unconfirmed specimens stays normalized and says why', async () => {
    const { engine } = makeEngine({ [egg.glbPath]: () => syntheticModel(2, 1, 1), [ringthroat.glbPath]: () => syntheticModel(9, 2, 2) });
    await engine.loadSpecimen(0, egg);
    await engine.loadSpecimen(1, ringthroat);
    engine.setScaleMode('canonical');
    expect(engine.scale.available).toBe(false);
    expect(engine.scale.reason).toContain('RINGTHROAT');
    const cards = engine.cards();
    expect(cards[0].canonical.find((r) => r.label === 'Canonical scale')!.value).toMatch(/confirmed/);
    expect(cards[1].canonical.find((r) => r.label === 'Canonical scale')!.value).toBe('No confirmed measurement');
    expect(cards[1].unavailable.join(' ')).toMatch(/Canonical measurement/);
    const plate = engine.plateDocument();
    expect(plate.schema).toBe('draxis-research-plate/1');
    expect(plate.scaleMode.available).toBe(false);
    expect(plate.disclaimers.join(' ')).toMatch(/no internal organs/);
    engine.dispose();
  });

  it('egg vs egg supports canonical scale with derived dimensions marked as derived', async () => {
    const { engine } = makeEngine({ [egg.glbPath]: () => syntheticModel(2, 1, 1) });
    await engine.loadSpecimen(0, egg);
    await engine.loadSpecimen(1, egg);
    engine.setScaleMode('canonical');
    expect(engine.scale.available).toBe(true);
    const derived = engine.cards()[0].measured.find((r) => r.label.startsWith('Derived size'));
    expect(derived?.value).toMatch(/3\.00 m/);
    engine.dispose();
  });

  it('trails record tracked authored nodes within budget while playing, and clear on scrub', async () => {
    const { engine } = makeEngine({ [egg.glbPath]: () => syntheticModel(2, 1, 1) });
    await engine.loadSpecimen(0, egg);
    const slot = engine.slots[0]!;
    expect(slot.trackable.map((n) => n.name)).toContain('SOCKET_intake');
    expect(slot.trackable.map((n) => n.name)).not.toContain('T_MODEL_ROOT'); // whole-model wrapper is not a point
    engine.setTracked(0, ['SOCKET_intake', 'Limb_L_0', 'Limb_R_0', 'T_Body', 'does-not-exist']);
    expect(slot.tracked.length).toBeLessThanOrEqual(THEATER_BUDGET.maxTrackedPointsPerSpecimen);
    for (let i = 0; i < 10; i++) engine.update(1 / 20);
    expect(slot.tracked[0].buffer.length).toBeGreaterThan(0);
    engine.scrub(0.2);
    expect(slot.tracked[0].buffer.length).toBe(0);
    expect(engine.autoTrack(0).length).toBeGreaterThan(0);
    engine.dispose();
  });

  it('silhouette swaps to one shared material and restores the originals', async () => {
    const { engine } = makeEngine({ [egg.glbPath]: () => syntheticModel(2, 1, 1) });
    await engine.loadSpecimen(0, egg);
    const slot = engine.slots[0]!;
    const originals = [...slot.originalMaterials.entries()];
    engine.setSilhouette(true);
    const silMats = new Set(originals.map(([mesh]) => mesh.material));
    expect(silMats.size).toBe(1);
    engine.setSilhouette(false);
    originals.forEach(([mesh, mat]) => expect(mesh.material).toBe(mat));
    engine.dispose();
  });

  it('component inspection reports live or rest-pose bounds and rejects names not in source metadata', async () => {
    const { engine } = makeEngine({ [egg.glbPath]: () => syntheticModel(2, 1, 1) });
    await engine.loadSpecimen(0, egg);
    const slot = engine.slots[0]!;
    engine.selectComponent(0, 'Gizzard'); // never invented
    expect(slot.selectedComponent).toBeNull();
    engine.selectComponent(0, 'Limb_L_0');
    expect(slot.selectedComponent).toBe('Limb_L_0');
    expect(['live', 'rest-pose']).toContain(engine.componentBoxSource(slot));
    engine.update(0.016);
    expect(slot.componentBox.isEmpty()).toBe(false);
    expect(slot.placedBox.containsBox(slot.componentBox.clone().expandByScalar(-1e-6))).toBe(true);
    engine.dispose();
  });

  it('removing a specimen disposes every geometry and material it loaded', async () => {
    let model: THREE.Object3D | null = null;
    const { engine } = makeEngine({ [egg.glbPath]: () => (model = syntheticModel(2, 1, 1)) });
    await engine.loadSpecimen(0, egg);
    const tracked = trackDisposals(model!);
    engine.setTracked(0, ['Limb_L_0']);
    engine.removeSpecimen(0);
    tracked.geometries.forEach((g) => expect(tracked.disposed.has(g)).toBe(true));
    tracked.materials.forEach((m) => expect(tracked.disposed.has(m)).toBe(true));
    expect(engine.slots[0]).toBeNull();
    engine.dispose();
  });

  it('releases skeletons (bone textures) of skinned specimens', async () => {
    let model: THREE.Object3D | null = null;
    const { engine } = makeEngine({ [egg.glbPath]: () => (model = skinnedModel()) });
    await engine.loadSpecimen(0, egg);
    let skeleton: THREE.Skeleton | null = null;
    model!.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) skeleton = (o as THREE.SkinnedMesh).skeleton;
    });
    let released = 0;
    const original = skeleton!.dispose.bind(skeleton!);
    skeleton!.dispose = () => {
      released++;
      original();
    };
    expect(engine.slots[0]!.trackable.map((n) => n.name)).toContain('SPINE_00');
    engine.removeSpecimen(0);
    expect(released).toBe(1);
    engine.dispose();
  });

  it('replacing a specimen disposes the previous model; a superseded load is disposed on arrival', async () => {
    const made: THREE.Object3D[] = [];
    const { engine, loader } = makeEngine({
      [egg.glbPath]: () => {
        const m = syntheticModel(2, 1, 1);
        made.push(m);
        return m;
      },
      [gorevault.glbPath]: () => {
        const m = syntheticModel(5, 2, 2);
        made.push(m);
        return m;
      },
    });
    await engine.loadSpecimen(0, egg);
    const first = trackDisposals(made[0]);
    await engine.loadSpecimen(0, gorevault);
    first.geometries.forEach((g) => expect(first.disposed.has(g)).toBe(true));

    loader.manual = true;
    const slow = engine.loadSpecimen(1, egg);
    const fast = engine.loadSpecimen(1, gorevault);
    const [p1, p2] = loader.pending;
    const fastModel = syntheticModel(5, 2, 2);
    p2.resolve({ scene: fastModel, animations: [] });
    await fast;
    const staleModel = syntheticModel(2, 1, 1);
    const stale = trackDisposals(staleModel);
    p1.resolve({ scene: staleModel, animations: [] });
    await slow;
    expect(engine.slots[1]!.entry.id).toBe(gorevault.id);
    stale.geometries.forEach((g) => expect(stale.disposed.has(g)).toBe(true));
    engine.dispose();
  });

  it('load failures become an explicit unavailable state; dispose is idempotent and blocks late loads', async () => {
    const { engine } = makeEngine({});
    await engine.loadSpecimen(0, egg);
    expect(engine.slots[0]).toBeNull();
    expect(engine.errors[0]).toMatch(/Model unavailable/);
    engine.dispose();
    engine.dispose();
    await engine.loadSpecimen(1, egg);
    expect(engine.slots[1]).toBeNull();
    expect(engine.isDisposed).toBe(true);
  });

  it('plate documents separate canonical and measured sections for every card', () => {
    const doc = buildPlateDocument({
      cards: [{ slot: 'A', id: 'x', title: 'A · 000 THE EGG', canonical: [{ label: 'c', value: '1' }], measured: [{ label: 'm', value: '2' }], unavailable: [] }],
      scale: resolveComparisonScale('normalized', []),
      view: 'ortho_front',
      alignment: 'baseline',
      section: { enabled: false, axis: 'x', fraction: 0.5 },
      playback: { semantic: 'idle', playing: true, speed: 1 },
      createdAt: '2026-12-07T00:00:00Z',
    });
    expect(doc.title).toBe('DRAXIS Comparative Anatomy Plate — 000 THE EGG');
    expect(doc.section).toBeNull();
    expect(doc.cards[0].canonical).toHaveLength(1);
    expect(doc.cards[0].measured).toHaveLength(1);
  });
});
