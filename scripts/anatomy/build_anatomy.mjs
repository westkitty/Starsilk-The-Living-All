#!/usr/bin/env node
/**
 * Anatomy From Lore (Visual Proposal #6).
 *
 * Rebuilds the 39 template-generated Drakken (which shared a handful of primitive shapes —
 * 15 strains were exact geometric duplicates) from their own registry descriptions using a
 * family/profile anatomy grammar:
 *   - a continuous SKINNED body tube along a spine of bones (smooth deformation, real rig)
 *   - parts chosen from the anatomy text (wings, vents, spires, rings/halos, crystals,
 *     tendrils, eyes, mandibles, plates, orbiting glyphs/shards, legs/rail-limbs, masks)
 *   - proportions and placement from a per-strain seed (deterministic)
 *   - registry colours and sockets; emissive channels for the material standard
 *
 * Canon rules enforced: no spider-like radial legs (legs only as ≤ 4 paired limbs along a
 * body axis), no generic dragon silhouette, unique silhouette per strain (voxel IoU < 0.85).
 *
 * The 15 Blender-authored models and the 11 concept-art procedural models are untouched.
 *
 * Usage:
 *   node scripts/anatomy/build_anatomy.mjs            # build all targets
 *   node scripts/anatomy/build_anatomy.mjs --check    # verify committed GLBs (CI)
 *   node scripts/anatomy/build_anatomy.mjs --only 013_fumericus
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      if (this.onloadend) this.onloadend({ target: this });
      if (this.onload) this.onload({ target: this });
    }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(ROOT, 'public/models/drakken');
const tsText = fs.readFileSync(path.join(ROOT, 'src/draxis/draxisRegistry.ts'), 'utf8');
const REGISTRY = JSON.parse(tsText.match(/export const DRAXIS_REGISTRY: DraxisModelEntry\[\] = (\[[\s\S]*?\n\]);/)[1]);

export const TARGETS = [
  '000_the_egg', '002_granithelion', '006_glassspine', '011_weathernode', '013_fumericus', '014_skymourn',
  '016_pollenvault', '017_mycethron', '018_raintaster', '020_petalnest', '021_feralseed', '022_abyssoriel',
  '025_shelfcarver', '026_glacierthroat', '027_veilcurrent', '028_coronaxis', '030_solnexus', '034_umbrakrael',
  '035_cinderverge', '036_singulararch', '038_gridsaint', '039_spiremolt', '040_roadthorn', '041_habitarch',
  '042_archivore', '046_calendarion', '047_dreamtaxon', '048_crownmute', '049_hymnlock', '050_memorialvein',
  '051_shrinehunger', '052_redacted_grin', '053_spinal_loop', '054_cradle_exe', '055_foldhowl',
  '056_manifest_discord', '057_gloryfail', '058_viral_bastion', '059_mother',
];

// ---------------------------------------------------------------- deterministic random
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- feature extraction
const KEYWORDS = {
  wings: /\bwing|sail|fin|membrane|petal/i,
  vents: /\bvent|pipe|chimney|smog|steam|exhaust/i,
  spires: /spire|spike|thorn|spear|antler|ridge|vertebra|spine/i,
  rings: /\bring|halo|coil|wheel|loop|orbit/i,
  crystals: /crystal|prism|glass|mirror|ice|cartilage/i,
  tendrils: /tendril|root|vine|moss|cable|chain|filament|veil|ribbon/i,
  eyes: /\beyes?\b|gaze|watch/i,
  maw: /mouth|maw|jaw|teeth|throat|grin/i,
  plates: /plate|armou?r|shell|scale|carapace|ledger|reef/i,
  swarm: /swarm|symbol|glyph|insulator|seal|crown|relic|screen|shard/i,
  bloated: /bloat|sac|immense|broad|swollen|bulb/i,
  legs: /\blegs?\b|limb|walk|crawl|footstep/i,
  mask: /mask|face/i,
};

function features(entry) {
  const text = `${entry.visualContract.anatomy} ${entry.visualContract.silhouette} ${entry.visualContract.materials}`;
  const f = {};
  for (const [k, re] of Object.entries(KEYWORDS)) f[k] = re.test(text);
  return f;
}

// ---------------------------------------------------------------- materials
function materialsFor(entry) {
  const c = entry.visualContract.colors;
  const fam = entry.family;
  const rough = fam === 'CIVIFORMER' || fam === 'GLITCH-TOUCHED' ? 0.42 : fam === 'FLUXBORNE' || fam === 'ORBITAL-WYRM' || fam === 'NOOSPHERE-CANTOR' ? 0.24 : 0.62;
  const metal = fam === 'CIVIFORMER' || fam === 'GLITCH-TOUCHED' ? 0.65 : 0.12;
  const body = new THREE.MeshStandardMaterial({ name: 'BODY', color: c.primary, roughness: rough, metalness: metal });
  const accent = new THREE.MeshStandardMaterial({ name: 'ACCENT', color: c.secondary, roughness: Math.min(0.9, rough + 0.12), metalness: metal * 0.8 });
  const glow = new THREE.MeshStandardMaterial({ name: 'EMISSIVE', color: c.emissive, emissive: c.emissive, emissiveIntensity: 1.6, roughness: 0.4 });
  const membrane = new THREE.MeshStandardMaterial({
    name: 'MEMBRANE',
    color: new THREE.Color(c.secondary).lerp(new THREE.Color(c.emissive), 0.25),
    roughness: 0.65,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    emissive: c.emissive,
    emissiveIntensity: 0.12,
  });
  return { body, accent, glow, membrane };
}

// ---------------------------------------------------------------- skinned body tube
/**
 * Builds a continuous tube along `points` (spine) with radius profile `radiusAt(t)` and
 * elliptical cross-section, skinned to `boneCount` bones placed along the spine.
 */
function skinnedTube(points, radiusAt, boneCount, mat, opts = {}) {
  const curve = new THREE.CatmullRomCurve3(points, Boolean(opts.closed), 'centripetal');
  const lengthSegs = opts.lengthSegs ?? 72;
  const radial = opts.radial ?? 16;
  const squash = opts.squash ?? 0.85;
  const ribs = opts.ribs ?? 0;
  const ribDepth = opts.ribDepth ?? 0.08;
  const frames = curve.computeFrenetFrames(lengthSegs, Boolean(opts.closed));
  const positions = [];
  const normals = [];
  const uvs = [];
  const skinIndex = [];
  const skinWeight = [];
  const indices = [];
  const rows = opts.closed ? lengthSegs : lengthSegs + 1;
  for (let i = 0; i < rows; i++) {
    const t = i / lengthSegs;
    const p = curve.getPointAt(Math.min(t, 1));
    const N = frames.normals[i];
    const B = frames.binormals[i];
    let r = radiusAt(t);
    if (ribs > 0) r *= 1 + ribDepth * Math.max(0, Math.sin(t * ribs * Math.PI * 2));
    // Skin: blend between the two nearest bones along the spine.
    const bf = t * (boneCount - 1);
    const b0 = Math.min(boneCount - 1, Math.floor(bf));
    const b1 = Math.min(boneCount - 1, b0 + 1);
    const w1 = bf - b0;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a) * squash;
      const nrm = new THREE.Vector3().addScaledVector(N, cx).addScaledVector(B, cy).normalize();
      const pos = p.clone().addScaledVector(N, cx * r).addScaledVector(B, cy * r);
      positions.push(pos.x, pos.y, pos.z);
      normals.push(nrm.x, nrm.y, nrm.z);
      uvs.push(t, j / radial);
      skinIndex.push(b0, b1, 0, 0);
      skinWeight.push(1 - w1, w1, 0, 0);
    }
  }
  const stride = radial + 1;
  for (let i = 0; i < lengthSegs; i++) {
    const i1 = opts.closed ? (i + 1) % rows : i + 1;
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j;
      const b = i1 * stride + j;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  if (!opts.closed) {
    // Cap both ends with a fan so the body reads as a closed volume.
    for (const [row, flip] of [[0, true], [lengthSegs, false]]) {
      const t = row / lengthSegs;
      const c = curve.getPointAt(t);
      const ci = positions.length / 3;
      positions.push(c.x, c.y, c.z);
      const tan = curve.getTangentAt(t).multiplyScalar(flip ? -1 : 1);
      normals.push(tan.x, tan.y, tan.z);
      uvs.push(t, 0.5);
      const bf = t * (boneCount - 1);
      skinIndex.push(Math.min(boneCount - 1, Math.round(bf)), 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
      for (let j = 0; j < radial; j++) {
        const a = row * stride + j;
        indices.push(...(flip ? [ci, a + 1, a] : [ci, a, a + 1]));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Bones: a hierarchical chain along the spine.
  const bones = [];
  let prevWorld = new THREE.Vector3();
  for (let b = 0; b < boneCount; b++) {
    const t = boneCount === 1 ? 0 : b / (boneCount - 1);
    const w = curve.getPointAt(Math.min(t, 1));
    const bone = new THREE.Bone();
    bone.name = `SPINE_${String(b).padStart(2, '0')}`;
    if (b === 0) bone.position.copy(w);
    else bone.position.copy(w.clone().sub(prevWorld));
    if (b > 0) bones[b - 1].add(bone);
    bones.push(bone);
    prevWorld = w;
  }
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'BODY';
  return { mesh, bones, curve };
}

/** World position of the spine at t and the bone that should own an attachment there. */
function spineAnchor(body, t) {
  const p = body.curve.getPointAt(Math.min(1, Math.max(0, t)));
  const bi = Math.round(t * (body.bones.length - 1));
  return { point: p, bone: body.bones[bi], tangent: body.curve.getTangentAt(Math.min(1, Math.max(0, t))) };
}

/** Parent a mesh to a bone while keeping its intended model-space placement. */
function attach(root, bone, mesh, modelPos, lookDir = null, up = new THREE.Vector3(0, 1, 0)) {
  root.updateMatrixWorld(true);
  mesh.position.copy(modelPos);
  if (lookDir) mesh.quaternion.setFromUnitVectors(up, lookDir.clone().normalize());
  root.add(mesh);
  mesh.updateMatrixWorld(true);
  bone.attach(mesh);
  return mesh;
}

// ---------------------------------------------------------------- body plans
function spinePoints(profile, R, f) {
  const L = lerp(3.2, 4.0, R());
  const pts = [];
  if (profile === 'serpentine_wyrm') {
    const amp = lerp(0.3, 0.6, R());
    const waves = lerp(1.2, 2.2, R());
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3(Math.sin(t * Math.PI * waves) * amp, Math.sin(t * Math.PI * waves * 0.5 + 1) * amp * 0.35, (0.5 - t) * L));
    }
  } else if (profile === 'ring_serpent') {
    const rad = lerp(1.1, 1.45, R());
    const sweep = lerp(1.55, 1.85, R()) * Math.PI;
    for (let i = 0; i <= 10; i++) {
      const a = -sweep / 2 + (i / 10) * sweep + Math.PI / 2;
      pts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(i * 0.7) * 0.18, Math.sin(a) * rad));
    }
  } else if (profile === 'vortex_column') {
    const h = lerp(2.6, 3.4, R());
    const twist = lerp(0.2, 0.5, R());
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(new THREE.Vector3(Math.sin(t * 5) * twist * 0.5, -h / 2 + t * h, Math.cos(t * 4) * twist * 0.4));
    }
  } else if (profile === 'winged_chorister') {
    const l = lerp(1.6, 2.4, R());
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      pts.push(new THREE.Vector3(0, Math.sin(t * Math.PI) * 0.25 + (f.bloated ? -0.1 : 0), (0.5 - t) * l));
    }
  } else if (profile === 'orbital_titan' || profile === 'furnace_crucible') {
    const h = lerp(1.4, 2.0, R());
    for (let i = 0; i <= 3; i++) pts.push(new THREE.Vector3(0, -h / 2 + (i / 3) * h, 0));
  } else if (profile === 'gantry_leviathan') {
    const l = lerp(2.6, 3.4, R());
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      pts.push(new THREE.Vector3(0, Math.sin(t * Math.PI) * 0.35, (0.5 - t) * l));
    }
  } else {
    // mineral_quadruped
    const l = lerp(2.4, 3.0, R());
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      pts.push(new THREE.Vector3(0, 0.25 + Math.sin(t * Math.PI) * 0.15, (0.5 - t) * l));
    }
  }
  return pts;
}

function radiusProfile(profile, R, f) {
  const base = lerp(0.28, 0.42, R()) * (f.bloated ? 1.45 : 1);
  const headBulge = lerp(0.1, 0.35, R());
  if (profile === 'orbital_titan' || profile === 'furnace_crucible') {
    const fat = lerp(0.95, 1.35, R()) * (f.bloated ? 1.1 : 1);
    return (t) => Math.max(0.05, Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.6 * fat);
  }
  if (profile === 'vortex_column') {
    return (t) => base * (0.55 + 0.9 * t ** 1.4) + 0.02;
  }
  if (profile === 'winged_chorister') {
    return (t) => base * 1.35 * Math.sin(Math.PI * (0.08 + t * 0.84)) ** 0.7 + headBulge * Math.max(0, 1 - t * 6) * 0.4;
  }
  if (profile === 'gantry_leviathan' || profile === 'mineral_quadruped') {
    return (t) => base * 1.25 * (0.75 + 0.25 * Math.sin(Math.PI * t)) * (t > 0.92 ? 1 - (t - 0.92) * 8 : 1) + 0.02;
  }
  // serpents: bulging head, long taper
  return (t) => base * (1 - t * 0.78) + headBulge * Math.max(0, 1 - t * 5) * base + 0.015;
}

// ---------------------------------------------------------------- part builders
function addSpires(root, body, mats, R, count, scale) {
  for (let i = 0; i < count; i++) {
    const t = 0.12 + (i / Math.max(1, count - 1)) * 0.76;
    const { point, bone, tangent } = spineAnchor(body, t);
    const up = new THREE.Vector3(0, 1, 0).sub(tangent.clone().multiplyScalar(tangent.y)).normalize();
    const h = lerp(0.25, 0.6, R()) * scale * (1 - Math.abs(t - 0.45));
    const geo = new THREE.ConeGeometry(0.06 * scale + 0.03, h, 6);
    geo.translate(0, h / 2, 0);
    const m = new THREE.Mesh(geo, i % 3 === 0 ? mats.glow : mats.accent);
    m.name = `SPIRE_${i}`;
    attach(root, bone, m, point.clone().addScaledVector(up, 0.18), up.clone().addScaledVector(tangent, -0.35));
  }
}

function addPlates(root, body, mats, R, count) {
  for (let i = 0; i < count; i++) {
    const t = 0.08 + (i / count) * 0.84;
    const { point, bone, tangent } = spineAnchor(body, t);
    const w = lerp(0.35, 0.6, R());
    const geo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    geo.scale(w, 0.16, w * 0.75);
    const m = new THREE.Mesh(geo, mats.accent);
    m.name = `PLATE_${i}`;
    const up = new THREE.Vector3(0, 1, 0);
    attach(root, bone, m, point.clone().addScaledVector(up, 0.12), up.clone().addScaledVector(tangent, 0.25));
  }
}

function wingGeometry(span, chord, ribs, R) {
  // A ribbed membrane: fan of ribs from the root with a scalloped trailing edge.
  const positions = [];
  const indices = [];
  const uvs = [];
  const segs = ribs * 4;
  positions.push(0, 0, 0);
  uvs.push(0, 0);
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 0.62 - 0.12;
    const scallop = 1 - 0.18 * Math.abs(Math.sin((i / segs) * Math.PI * ribs));
    const r = span * scallop * (0.6 + 0.4 * Math.sin((i / segs) * Math.PI));
    positions.push(Math.cos(a) * r, Math.sin(a) * r * 0.35, -Math.sin(a) * chord * (i / segs));
    uvs.push(i / segs, 1);
    if (i > 0) indices.push(0, i, i + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addWings(root, body, mats, R, scale) {
  const { point, bone } = spineAnchor(body, 0.32);
  const span = lerp(1.3, 2.1, R()) * scale;
  const chord = lerp(0.6, 1.1, R());
  const ribs = 3 + Math.floor(R() * 3);
  for (const side of [1, -1]) {
    const geo = wingGeometry(span, chord, ribs, R);
    if (side < 0) geo.scale(-1, 1, 1);
    const m = new THREE.Mesh(geo, mats.membrane);
    m.name = side > 0 ? 'WING_R' : 'WING_L';
    const g = new THREE.Group();
    g.name = side > 0 ? 'WING_PIVOT_R' : 'WING_PIVOT_L';
    g.add(m);
    // Ribs
    for (let i = 0; i < ribs; i++) {
      const a = ((i + 0.5) / ribs) * Math.PI * 0.62 - 0.12;
      const len = span * (0.6 + 0.4 * Math.sin(((i + 0.5) / ribs) * Math.PI));
      const rg = new THREE.CylinderGeometry(0.018, 0.035, len, 5);
      rg.rotateZ(-Math.PI / 2);
      rg.translate(len / 2, 0, 0);
      const rib = new THREE.Mesh(rg, mats.accent);
      rib.rotation.y = side * a;
      rib.scale.x = side;
      g.add(rib);
    }
    attach(root, bone, g, point.clone().add(new THREE.Vector3(side * 0.25, 0.18, 0)));
  }
}

function addVents(root, body, mats, R, count) {
  for (let i = 0; i < count; i++) {
    const t = 0.25 + (i / Math.max(1, count)) * 0.5 + R() * 0.05;
    const { point, bone } = spineAnchor(body, t);
    const h = lerp(0.35, 0.7, R());
    const pipe = new THREE.CylinderGeometry(0.07, 0.1, h, 8, 1, true);
    pipe.translate(0, h / 2, 0);
    const g = new THREE.Group();
    g.name = `VENT_${i}`;
    g.add(new THREE.Mesh(pipe, mats.accent));
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.07, 8).rotateX(-Math.PI / 2).translate(0, h * 0.98, 0), mats.glow);
    g.add(mouth);
    const lean = new THREE.Vector3((i % 2 ? 1 : -1) * 0.35, 1, -0.25).normalize();
    attach(root, bone, g, point.clone().add(new THREE.Vector3((i % 2 ? 1 : -1) * 0.15, 0.25, 0)), lean);
  }
}

function addRings(root, body, mats, R, count, around = 0.5) {
  for (let i = 0; i < count; i++) {
    const t = Math.min(0.9, around + (i - (count - 1) / 2) * 0.18);
    const { point, bone, tangent } = spineAnchor(body, t);
    const rad = lerp(0.55, 0.95, R()) * (1 + i * 0.12);
    const geo = new THREE.TorusGeometry(rad, 0.03 + R() * 0.025, 6, 40);
    const m = new THREE.Mesh(geo, i % 2 ? mats.glow : mats.accent);
    m.name = `RING_${i}`;
    const tilt = tangent.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), R() * 0.6);
    attach(root, bone, m, point, tilt, new THREE.Vector3(0, 0, 1));
  }
}

function addCrystals(root, body, mats, R, count) {
  for (let i = 0; i < count; i++) {
    const t = R();
    const { point, bone } = spineAnchor(body, t);
    const dir = new THREE.Vector3(R() - 0.5, 0.6 + R() * 0.4, R() - 0.5).normalize();
    const h = lerp(0.2, 0.5, R());
    const geo = new THREE.OctahedronGeometry(0.1, 0);
    geo.scale(0.8, h / 0.1, 0.8);
    geo.translate(0, h * 0.8, 0);
    const m = new THREE.Mesh(geo, i % 2 ? mats.glow : mats.accent);
    m.name = `CRYSTAL_${i}`;
    attach(root, bone, m, point.clone().addScaledVector(dir, 0.2), dir);
  }
}

function addTendrils(root, body, mats, R, count) {
  for (let i = 0; i < count; i++) {
    const t = 0.15 + R() * 0.6;
    const { point, bone } = spineAnchor(body, t);
    const side = i % 2 ? 1 : -1;
    const pts = [];
    const len = lerp(0.8, 1.6, R());
    for (let k = 0; k <= 5; k++) {
      const s = k / 5;
      pts.push(new THREE.Vector3(side * (0.2 + s * len * 0.4), -s * len * 0.6 + Math.sin(s * 5 + i) * 0.12, Math.cos(s * 4 + i) * 0.15 - s * 0.3));
    }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.025, 5, false);
    const m = new THREE.Mesh(geo, i % 3 === 0 ? mats.glow : mats.membrane);
    m.name = `TENDRIL_${i}`;
    attach(root, bone, m, point.clone());
  }
}

function addEyes(root, body, mats, R) {
  const { point, bone, tangent } = spineAnchor(body, 0.04);
  const n = 2 + Math.floor(R() * 3) * 2;
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    const row = Math.floor(i / 2);
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.045 + R() * 0.02, 8, 6), mats.glow);
    e.name = `EYE_${i}`;
    attach(root, bone, e, point.clone().add(new THREE.Vector3(side * (0.14 + row * 0.06), 0.12 + row * 0.07, 0)).addScaledVector(tangent, -0.12));
  }
}

function addMaw(root, body, mats, R) {
  const { point, bone, tangent } = spineAnchor(body, 0.0);
  for (const side of [1, -1]) {
    const geo = new THREE.ConeGeometry(0.06, lerp(0.35, 0.6, R()), 6);
    geo.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(geo, mats.accent);
    m.name = side > 0 ? 'MANDIBLE_R' : 'MANDIBLE_L';
    attach(root, bone, m, point.clone().add(new THREE.Vector3(side * 0.16, -0.08, 0)).addScaledVector(tangent, -0.22), tangent.clone().multiplyScalar(-1).add(new THREE.Vector3(side * 0.3, 0, 0)), new THREE.Vector3(0, 0, 1));
  }
}

function addSwarm(root, mats, R, count, radius) {
  const g = new THREE.Group();
  g.name = 'ORBITING_GLYPHS';
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + R() * 0.3;
    const el = (R() - 0.5) * 1.2;
    const geo = i % 3 === 0 ? new THREE.TorusGeometry(0.09, 0.02, 4, 12) : i % 3 === 1 ? new THREE.BoxGeometry(0.16, 0.16, 0.02) : new THREE.OctahedronGeometry(0.08, 0);
    const m = new THREE.Mesh(geo, i % 2 ? mats.glow : mats.accent);
    m.position.set(Math.cos(a) * radius, el, Math.sin(a) * radius);
    m.rotation.set(R() * 3, R() * 3, R() * 3);
    g.add(m);
  }
  root.add(g);
}

function addLegs(root, body, mats, R, pairs) {
  // Paired limbs along the body axis only (never radial / spider-like).
  for (let p = 0; p < pairs; p++) {
    const t = 0.2 + (p / Math.max(1, pairs - 1)) * 0.6;
    const { point, bone } = spineAnchor(body, t);
    for (const side of [1, -1]) {
      const g = new THREE.Group();
      g.name = `LEG_${p}_${side > 0 ? 'R' : 'L'}`;
      const upperLen = lerp(0.45, 0.7, R());
      const lowerLen = upperLen * lerp(0.9, 1.25, R());
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, upperLen, 6).translate(0, -upperLen / 2, 0), mats.accent);
      upper.rotation.z = side * 0.7;
      const knee = new THREE.Group();
      knee.position.set(0, -upperLen, 0);
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, lowerLen, 6).translate(0, -lowerLen / 2, 0), mats.body);
      lower.rotation.z = -side * 0.95;
      knee.add(lower);
      upper.add(knee);
      g.add(upper);
      attach(root, bone, g, point.clone().add(new THREE.Vector3(side * 0.22, -0.05, 0)));
    }
  }
}

function addMask(root, body, mats, R) {
  const { point, bone, tangent } = spineAnchor(body, 0.02);
  const geo = new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI, 0, Math.PI);
  geo.scale(1, 1.2, 0.35);
  const m = new THREE.Mesh(geo, mats.accent);
  m.name = 'MASK';
  attach(root, bone, m, point.clone().addScaledVector(tangent, -0.15), tangent.clone().multiplyScalar(-1), new THREE.Vector3(0, 0, 1));
}

function addCore(root, body, mats) {
  const { point, bone } = spineAnchor(body, 0.5);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), mats.glow);
  core.name = 'CORE';
  attach(root, bone, core, point);
}

function addSockets(root, sockets) {
  for (const [slot, def] of Object.entries(sockets || {})) {
    const node = new THREE.Object3D();
    node.name = `SOCKET_${slot}`;
    node.position.set(...def.position);
    root.add(node);
  }
}

// ---------------------------------------------------------------- assembly
export function buildAnatomy(entry, seedBump = 0) {
  const R = rng(hashStr(entry.id) + seedBump * 7919);
  const f = features(entry);
  const profile = entry.animationProfile;
  const mats = materialsFor(entry);
  const root = new THREE.Group();
  root.name = entry.id.toUpperCase();

  const points = spinePoints(profile, R, f);
  const closed = profile === 'ring_serpent' && /devours|tail|loop|endless/i.test(entry.visualContract.anatomy);
  const boneCount = profile === 'ring_serpent' ? 10 : profile === 'serpentine_wyrm' ? 10 : profile === 'vortex_column' ? 8 : 8;
  const body = skinnedTube(points, radiusProfile(profile, R, f), boneCount, mats.body, {
    closed,
    lengthSegs: closed ? 80 : 72,
    radial: profile === 'gantry_leviathan' ? 6 : 18,
    squash: profile === 'gantry_leviathan' ? 0.7 : lerp(0.7, 1.0, R()),
    ribs: f.plates || entry.family === 'CRUST-BINDER' ? 10 + Math.floor(R() * 8) : profile === 'gantry_leviathan' ? 8 : 0,
    ribDepth: 0.1,
  });
  root.add(body.bones[0]);
  root.add(body.mesh);
  body.mesh.bind(new THREE.Skeleton(body.bones));

  const scale = profile === 'orbital_titan' || profile === 'furnace_crucible' ? 1.3 : 1;
  if (f.spires || entry.family === 'ORBITAL-WYRM') addSpires(root, body, mats, R, 4 + Math.floor(R() * 5), scale);
  if (f.plates && !f.spires) addPlates(root, body, mats, R, 4 + Math.floor(R() * 4));
  if (f.wings || profile === 'winged_chorister') addWings(root, body, mats, R, profile === 'winged_chorister' ? 1 : 0.6);
  if (f.vents) addVents(root, body, mats, R, 2 + Math.floor(R() * 3));
  if (f.rings || profile === 'orbital_titan' || profile === 'vortex_column') addRings(root, body, mats, R, profile === 'vortex_column' ? 3 : 1 + Math.floor(R() * 2), profile === 'vortex_column' ? 0.55 : 0.5);
  if (f.crystals || entry.family === 'FLUXBORNE') addCrystals(root, body, mats, R, 3 + Math.floor(R() * 5));
  if (f.tendrils || entry.family === 'SEEDCARRIER') addTendrils(root, body, mats, R, 3 + Math.floor(R() * 4));
  if (f.eyes) addEyes(root, body, mats, R);
  if (f.maw) addMaw(root, body, mats, R);
  if (f.mask) addMask(root, body, mats, R);
  if (f.swarm || entry.family === 'GLITCH-TOUCHED' || entry.family === 'NOOSPHERE-CANTOR') addSwarm(root, mats, R, 6 + Math.floor(R() * 8), lerp(1.2, 1.7, R()));
  if (profile === 'mineral_quadruped') addLegs(root, body, mats, R, 2);
  else if (f.legs && profile !== 'ring_serpent') addLegs(root, body, mats, R, profile === 'gantry_leviathan' || /many/i.test(entry.visualContract.anatomy) ? 4 : 2);
  if (profile === 'orbital_titan' || profile === 'furnace_crucible' || entry.family === 'ORIGIN') addCore(root, body, mats);
  addSockets(root, entry.sockets);
  return root;
}

// ---------------------------------------------------------------- validation
export function occupancy(root, n = 20) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const s = Math.max(size.x, size.y, size.z) || 1;
  const cells = new Set();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const x = Math.min(n - 1, Math.floor(((v.x - box.min.x) / s) * n));
      const y = Math.min(n - 1, Math.floor(((v.y - box.min.y) / s) * n));
      const z = Math.min(n - 1, Math.floor(((v.z - box.min.z) / s) * n));
      cells.add(x + y * n + z * n * n);
    }
  });
  return cells;
}

export function iou(a, b) {
  let inter = 0;
  for (const c of a) if (b.has(c)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

/** Canon lint: legs only in pairs along an axis, at most 4 pairs (no spider-like radial legs). */
export function lintAnatomy(root) {
  const legs = [];
  root.traverse((o) => {
    if (/^LEG_/.test(o.name)) legs.push(o.name);
  });
  const pairs = new Set(legs.map((n) => n.split('_')[1]));
  return { legCount: legs.length, legPairs: pairs.size, ok: legs.length % 2 === 0 && pairs.size <= 4 };
}

function exportGlb(root) {
  return new Promise((resolve, reject) => {
    new GLTFExporter().parse(root, (result) => resolve(Buffer.from(result)), reject, { binary: true });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
  const check = args.includes('--check');
  const targets = TARGETS.filter((id) => !only || only.includes(id));
  const built = new Map();
  let failures = 0;

  for (const id of targets) {
    const entry = REGISTRY.find((e) => e.id === id);
    if (!entry) throw new Error(`Unknown target ${id}`);
    let bump = 0;
    let root = buildAnatomy(entry, bump);
    // Uniqueness: regenerate with a seed bump if any sibling is too similar.
    for (; bump < 6; bump++) {
      const occ = occupancy(root);
      let worst = 0;
      for (const [, other] of built) worst = Math.max(worst, iou(occ, other.occ));
      if (worst < 0.85) {
        built.set(id, { root, occ, worst });
        break;
      }
      root = buildAnatomy(entry, bump + 1);
    }
    if (!built.has(id)) {
      console.log(`  FAIL ${id}: silhouette too similar to a sibling after ${bump} attempts`);
      failures++;
      continue;
    }
    const lint = lintAnatomy(root);
    if (!lint.ok) {
      console.log(`  FAIL ${id}: limb lint (${lint.legCount} legs, ${lint.legPairs} pairs)`);
      failures++;
    }
    let tris = 0;
    let joints = 0;
    root.traverse((o) => {
      if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.getAttribute('position').count) / 3;
      if (o.isBone) joints++;
    });
    if (joints < 8) {
      console.log(`  FAIL ${id}: only ${joints} joints`);
      failures++;
    }
    const out = path.join(OUT_DIR, path.basename(entry.glbPath));
    const buf = await exportGlb(root);
    if (check) {
      // The committed asset must be exactly what the grammar produces (deterministic build).
      const committed = fs.existsSync(out) ? fs.readFileSync(out) : null;
      if (!committed || !committed.equals(buf)) {
        console.log(`  FAIL ${id}: committed GLB differs from the anatomy grammar output (rebuild)`);
        failures++;
        continue;
      }
      console.log(`  ok   ${id}: ${Math.round(tris)} tris, ${joints} joints, max IoU ${built.get(id).worst.toFixed(2)}`);
      continue;
    }
    fs.writeFileSync(out, buf);
    console.log(`  built ${id}: ${Math.round(tris)} tris, ${joints} joints, ${(buf.length / 1024).toFixed(0)} KB, max IoU ${built.get(id).worst.toFixed(2)}`);
  }
  console.log(`[anatomy] ${targets.length - failures}/${targets.length} ok`);
  process.exit(failures ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(2);
  });
}
