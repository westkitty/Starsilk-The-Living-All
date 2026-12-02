import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildClusteredLod,
  collectArticulationNodes,
  distanceForScreenRadius,
  optimizeModelForRendering,
} from '../src/visual/renderBudget';

function buildModel(leafCount: number) {
  const root = new THREE.Group();
  const shared = new THREE.MeshStandardMaterial({ color: 0x888888 });
  const glow = new THREE.MeshStandardMaterial({ emissive: 0xff0000 });
  const body = new THREE.Group();
  body.name = 'BODY';
  root.add(body);
  for (let i = 0; i < leafCount; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), i % 2 ? shared : glow);
    m.position.set(i * 0.3, 0, 0);
    body.add(m);
  }
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), shared);
  head.name = 'PIVOT_HEAD';
  root.add(head);
  const socket = new THREE.Object3D();
  socket.name = 'SOCKET_intake';
  head.add(socket);
  return { root, head, socket, body };
}

const countMeshes = (o: THREE.Object3D) => {
  let n = 0;
  o.traverse((x) => {
    if ((x as THREE.Mesh).isMesh) n++;
  });
  return n;
};

describe('Frame Budget Contract (Visual Proposal #10)', () => {
  it('merges static leaves by material while preserving pivots, sockets and clip targets', () => {
    const { root, head, socket } = buildModel(60);
    const clip = new THREE.AnimationClip('idle', 1, [
      new THREE.NumberKeyframeTrack('PIVOT_HEAD.position[y]', [0, 1], [0, 1]),
    ]);
    const before = countMeshes(root);
    const worldBefore = new THREE.Box3().setFromObject(root);
    const report = optimizeModelForRendering(root, [clip], 4);
    expect(report.meshesBefore).toBe(before);
    expect(report.meshesAfter).toBeLessThan(10);
    expect(head.parent).toBe(root);
    expect(socket.parent).toBe(head);
    const worldAfter = new THREE.Box3().setFromObject(root);
    expect(worldAfter.min.distanceTo(worldBefore.min)).toBeLessThan(1e-5);
    expect(worldAfter.max.distanceTo(worldBefore.max)).toBeLessThan(1e-5);
    // Animators now pick exactly the flagged pivots.
    const pivots = collectArticulationNodes(root);
    expect(pivots.length).toBe(4);
    expect(pivots.every((p) => p.userData.starsilkPivot)).toBe(true);
  });

  it('keeps the original articulation rule when nothing is flagged', () => {
    const { root } = buildModel(40);
    expect(collectArticulationNodes(root).length).toBe(24);
  });

  it('produces a lighter clustered LOD with the same bounds', () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshStandardMaterial()));
    const lod = buildClusteredLod(root, 16);
    let fullTris = 0;
    let lodTris = 0;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) fullTris += m.geometry.index!.count / 3;
    });
    lod.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) lodTris += m.geometry.index!.count / 3;
    });
    expect(lodTris).toBeGreaterThan(100);
    expect(lodTris).toBeLessThan(fullTris * 0.25);
    const b = new THREE.Box3().setFromObject(lod);
    expect(b.max.x).toBeGreaterThan(0.85);
    expect(b.max.x).toBeLessThanOrEqual(1.0001);
  });

  it('computes screen-size switch distances', () => {
    const near = distanceForScreenRadius(1, 150, 45, 1000);
    const far = distanceForScreenRadius(1, 5, 45, 1000);
    expect(far / near).toBeCloseTo(30, 5);
    expect(near).toBeGreaterThan(0);
  });
});
