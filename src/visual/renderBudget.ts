import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Frame Budget Contract (Visual Proposal #10).
 *
 * - `collectArticulationNodes` is the single rule every animator uses to pick the
 *   rigid sub-nodes it articulates (previously duplicated in two animators).
 * - `optimizeModelForRendering` merges static leaf meshes that share a material
 *   into one draw per articulation owner, while preserving every node that moves:
 *   articulation pivots, clip-targeted nodes, sockets, bones, skinned/morph meshes.
 * - `buildClusteredLod` produces a vertex-clustered far LOD in model space.
 * - `attachScreenSizeLod` wires full / clustered / impostor tiers into THREE.LOD,
 *   which the renderer updates automatically per camera.
 */

export const MAX_ARTICULATION_NODES = 24;
const PIVOT_FLAG = 'starsilkPivot';

export function collectArticulationNodes(root: THREE.Object3D, max = MAX_ARTICULATION_NODES): THREE.Object3D[] {
  const flagged: THREE.Object3D[] = [];
  const candidates: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj === root) return;
    if (obj.userData?.[PIVOT_FLAG]) flagged.push(obj);
    if ((obj as THREE.Mesh).isMesh || obj.children.length > 0) candidates.push(obj);
  });
  const source = flagged.length > 0 ? flagged : candidates;
  return source.slice(0, Math.min(max, source.length));
}

export interface RenderOptimizationReport {
  meshesBefore: number;
  meshesAfter: number;
  mergedGroups: number;
}

function clipTargetNames(clips: readonly THREE.AnimationClip[]): Set<string> {
  const names = new Set<string>();
  for (const clip of clips) {
    for (const track of clip.tracks) {
      try {
        const parsed = THREE.PropertyBinding.parseTrackName(track.name);
        if (parsed.nodeName) names.add(parsed.nodeName);
      } catch {
        /* malformed track names are ignored */
      }
    }
  }
  return names;
}

function countMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) n++;
  });
  return n;
}

function attributeSignature(geo: THREE.BufferGeometry): string {
  const names = Object.keys(geo.attributes).sort();
  return `${geo.index ? 'i' : 'n'}|${names.map((n) => `${n}:${geo.attributes[n].itemSize}`).join(',')}|${Object.keys(geo.morphAttributes).length}`;
}

/**
 * Merges static leaf meshes per (owner, material, attribute layout). Owners are the root,
 * articulation pivots and any preserved node, so animation and sockets keep working.
 * Call on the same root the animator will bind to, before binding.
 */
export function optimizeModelForRendering(
  root: THREE.Object3D,
  clips: readonly THREE.AnimationClip[] = [],
  maxPivots = MAX_ARTICULATION_NODES,
): RenderOptimizationReport {
  const meshesBefore = countMeshes(root);
  root.updateMatrixWorld(true);

  const pivots = collectArticulationNodes(root, maxPivots);
  pivots.forEach((p) => {
    p.userData[PIVOT_FLAG] = true;
  });
  const targets = clipTargetNames(clips);
  const owners = new Set<THREE.Object3D>([root, ...pivots]);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (
      targets.has(o.name) ||
      /^SOCKET_/.test(o.name) ||
      (o as THREE.Bone).isBone ||
      (o as THREE.SkinnedMesh).isSkinnedMesh ||
      (mesh.isMesh && mesh.morphTargetInfluences && mesh.morphTargetInfluences.length > 0)
    ) {
      owners.add(o);
    }
  });

  const groups = new Map<string, { owner: THREE.Object3D; material: THREE.Material; meshes: THREE.Mesh[] }>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || owners.has(mesh) || mesh.children.length > 0) return;
    if (Array.isArray(mesh.material)) return;
    let owner: THREE.Object3D | null = mesh.parent;
    while (owner && !owners.has(owner)) owner = owner.parent;
    if (!owner) return;
    const key = `${owner.uuid}|${mesh.material.uuid}|${attributeSignature(mesh.geometry)}|${mesh.renderOrder}|${mesh.visible}`;
    const g = groups.get(key) ?? { owner, material: mesh.material, meshes: [] };
    g.meshes.push(mesh);
    groups.set(key, g);
  });

  let mergedGroups = 0;
  const inv = new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  for (const g of groups.values()) {
    if (g.meshes.length < 2) continue;
    inv.copy(g.owner.matrixWorld).invert();
    const geos = g.meshes.map((m) => {
      rel.multiplyMatrices(inv, m.matrixWorld);
      return m.geometry.clone().applyMatrix4(rel);
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((geo) => geo.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, g.material);
    mesh.name = `MERGED_${g.material.name || 'mat'}_${mergedGroups}`;
    mesh.castShadow = g.meshes[0].castShadow;
    mesh.receiveShadow = g.meshes[0].receiveShadow;
    mesh.userData = { ...g.meshes[0].userData, merged: g.meshes.length };
    for (const m of g.meshes) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
    g.owner.add(mesh);
    mergedGroups++;
  }

  return { meshesBefore, meshesAfter: countMeshes(root), mergedGroups };
}

/**
 * Vertex-clustering simplification (Rossignac–Borrel): snaps vertices to a uniform grid,
 * averages each cell and drops degenerate triangles. O(n), deterministic, no dependencies.
 * Returns one merged mesh per material, expressed in `space`'s local coordinates.
 */
export function buildClusteredLod(space: THREE.Object3D, cellsAcross = 20): THREE.Group {
  space.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const box = new THREE.Box3();
  const items: { geo: THREE.BufferGeometry; material: THREE.Material }[] = [];
  space.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || Array.isArray(mesh.material)) return;
    // Skinned bodies contribute their bind pose (correct silhouette at distance).
    rel.multiplyMatrices(inv, mesh.matrixWorld);
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geo.applyMatrix4(rel);
    geo.computeBoundingBox();
    box.union(geo.boundingBox!);
    items.push({ geo, material: mesh.material });
  });

  const out = new THREE.Group();
  out.name = 'LOD_CLUSTERED';
  if (items.length === 0) return out;
  const size = box.getSize(new THREE.Vector3());
  const cell = Math.max(size.x, size.y, size.z) / Math.max(4, cellsAcross) || 1;

  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const it of items) {
    const list = byMaterial.get(it.material) ?? [];
    list.push(it.geo);
    byMaterial.set(it.material, list);
  }

  for (const [material, geos] of byMaterial) {
    const cellIndex = new Map<string, number>();
    const sums: number[] = [];
    const counts: number[] = [];
    const tris: number[] = [];
    for (const geo of geos) {
      const pos = geo.getAttribute('position');
      for (let i = 0; i + 2 < pos.count; i += 3) {
        const ids: number[] = [];
        for (let k = 0; k < 3; k++) {
          const x = pos.getX(i + k);
          const y = pos.getY(i + k);
          const z = pos.getZ(i + k);
          const key = `${Math.floor((x - box.min.x) / cell)},${Math.floor((y - box.min.y) / cell)},${Math.floor((z - box.min.z) / cell)}`;
          let id = cellIndex.get(key);
          if (id === undefined) {
            id = counts.length;
            cellIndex.set(key, id);
            sums.push(0, 0, 0);
            counts.push(0);
          }
          sums[id * 3] += x;
          sums[id * 3 + 1] += y;
          sums[id * 3 + 2] += z;
          counts[id] += 1;
          ids.push(id);
        }
        if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) tris.push(ids[0], ids[1], ids[2]);
      }
      geo.dispose();
    }
    if (tris.length === 0) continue;
    const positions = new Float32Array(counts.length * 3);
    for (let i = 0; i < counts.length; i++) {
      positions[i * 3] = sums[i * 3] / counts[i];
      positions[i * 3 + 1] = sums[i * 3 + 1] / counts[i];
      positions[i * 3 + 2] = sums[i * 3 + 2] / counts[i];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(tris);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    out.add(new THREE.Mesh(g, material));
  }
  return out;
}

/** Brightest emissive colour in a model (used to tint its far-distance impostor). */
export function dominantEmissive(root: THREE.Object3D): THREE.Color {
  let best = new THREE.Color(0x9ec8ff);
  let bestL = 0;
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m && !Array.isArray(m) && m.emissive) {
      const l = m.emissive.r + m.emissive.g + m.emissive.b;
      if (l > bestL) {
        bestL = l;
        best = m.emissive.clone();
      }
    }
  });
  return best;
}

let glowTexture: THREE.Texture | null = null;
/** Shared soft radial sprite (also used by the particle language). */
/**
 * Remove authoring context (nodes named CONTEXT_*, e.g. Cloudmaw's 6 km CONTEXT_LANDSCAPE ground
 * plane) so it is neither drawn nor counted when the model is sized.
 */
export function stripContextNodes(root: THREE.Object3D): number {
  const doomed: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o.name.startsWith('CONTEXT_')) doomed.push(o);
  });
  for (const o of doomed) {
    o.parent?.remove(o);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
  return doomed.length;
}

export function getSoftGlowTexture(): THREE.Texture {
  if (glowTexture) return glowTexture;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = Math.pow(1 - d, 2.2);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  glowTexture = tex;
  return tex;
}

export interface ScreenSizeLodHandle {
  lod: THREE.LOD;
  dispose(): void;
}

/** Distance at which an object of `radius` covers `pixels` px of a `viewportPx`-tall view. */
export function distanceForScreenRadius(radius: number, pixels: number, fovDeg = 45, viewportPx = 1000): number {
  const halfFov = THREE.MathUtils.degToRad(fovDeg) / 2;
  return (radius * viewportPx) / (2 * pixels * Math.tan(halfFov));
}

/**
 * Wraps `full` in a THREE.LOD with a clustered mid tier and a glowing impostor far tier.
 * Thresholds are screen-size based: full above ~150px radius, clustered to ~6px, impostor below.
 */
export function attachScreenSizeLod(
  parent: THREE.Object3D,
  full: THREE.Object3D,
  opts: { impostorColor?: THREE.ColorRepresentation; fovDeg?: number; cellsAcross?: number } = {},
): ScreenSizeLodHandle {
  parent.updateMatrixWorld(true);
  const sphere = new THREE.Box3().setFromObject(full).getBoundingSphere(new THREE.Sphere());
  // Radius in parent-local units (LOD distances are measured in world units by THREE.LOD,
  // so scale by the parent's world scale).
  const parentScale = new THREE.Vector3();
  parent.getWorldScale(parentScale);
  const localRadius = sphere.radius / Math.max(1e-6, parentScale.x);

  const lod = new THREE.LOD();
  lod.name = 'SCREEN_SIZE_LOD';
  parent.remove(full);
  lod.addLevel(full, 0, 0.12);

  const clustered = new THREE.Group();
  clustered.position.copy(full.position);
  clustered.quaternion.copy(full.quaternion);
  clustered.scale.copy(full.scale);
  const clusterSource = full;
  const savedPos = clusterSource.position.clone();
  const savedQuat = clusterSource.quaternion.clone();
  const savedScale = clusterSource.scale.clone();
  clusterSource.position.set(0, 0, 0);
  clusterSource.quaternion.identity();
  clusterSource.scale.set(1, 1, 1);
  clustered.add(buildClusteredLod(clusterSource, opts.cellsAcross ?? 28));
  clusterSource.position.copy(savedPos);
  clusterSource.quaternion.copy(savedQuat);
  clusterSource.scale.copy(savedScale);

  const impostorMat = new THREE.SpriteMaterial({
    map: getSoftGlowTexture(),
    color: new THREE.Color(opts.impostorColor ?? 0x9ec8ff),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.85,
  });
  const impostor = new THREE.Sprite(impostorMat);
  impostor.scale.setScalar(localRadius * 2.4);
  impostor.name = 'LOD_IMPOSTOR';

  const worldRadius = sphere.radius;
  const fov = opts.fovDeg ?? 45;
  lod.addLevel(clustered, distanceForScreenRadius(worldRadius, 150, fov), 0.12);
  lod.addLevel(impostor, distanceForScreenRadius(worldRadius, 5, fov), 0.12);
  parent.add(lod);

  return {
    lod,
    dispose() {
      clustered.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      impostorMat.dispose();
      parent.remove(lod);
    },
  };
}

/**
 * Shadow caster policy: creatures and craft receive shadows but do not render into the
 * shadow map (their shadows on planets are sub-pixel at system scale and doubled draw calls).
 * Planets, moons and the Blood Ring remain casters; spheres use analytic occlusion.
 */
export function applyCreatureShadowPolicy(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = false;
      mesh.receiveShadow = true;
    }
  });
}

/** Draw-call and triangle budgets per scale class (used by the asset gate and perf scenario). */
export const FRAME_BUDGETS = {
  battery: { drawCalls: 120, triangles: 150_000 },
  balanced: { drawCalls: 250, triangles: 400_000 },
  high_fidelity: { drawCalls: 450, triangles: 900_000 },
} as const;
