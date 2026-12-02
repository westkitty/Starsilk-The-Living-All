import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CreatureMotion, cadenceForSize, type ArticulatedChild } from '../src/visual/creatureMotion';
import { DraxisAnimator } from '../src/draxis/draxisAnimator';

function rig(count = 6) {
  const root = new THREE.Group();
  const children: ArticulatedChild[] = [];
  for (let i = 0; i < count; i++) {
    const n = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3));
    n.position.set((i - count / 2) * 0.4, 0, 0);
    root.add(n);
    children.push({
      node: n,
      restPos: n.position.clone(),
      restRot: n.rotation.clone(),
      restScale: n.scale.clone(),
      index: i,
      normIndex: i / (count - 1),
      side: n.position.x > 0.05 ? 1 : n.position.x < -0.05 ? -1 : 0,
    });
  }
  return { root, children, base: { pos: new THREE.Vector3(), rot: new THREE.Euler(), scale: new THREE.Vector3(1, 1, 1) } };
}

function pose(root: THREE.Object3D, children: ArticulatedChild[]) {
  return [root.rotation.x, root.rotation.y, root.rotation.z, ...children.flatMap((c) => [c.node.rotation.x, c.node.rotation.y, c.node.rotation.z])];
}

function reset(r: ReturnType<typeof rig>) {
  r.root.position.copy(r.base.pos);
  r.root.rotation.copy(r.base.rot);
  r.root.scale.copy(r.base.scale);
  for (const c of r.children) {
    c.node.position.copy(c.restPos);
    c.node.rotation.copy(c.restRot);
  }
}

describe('One Body, One Motion (Visual Proposal #7)', () => {
  it('blends semantic changes without pops (≤ 2° per frame on every joint)', () => {
    for (const profile of ['mineral_quadruped', 'winged_chorister', 'serpentine_wyrm', 'vortex_column', 'ring_serpent'] as const) {
      const r = rig();
      const m = new CreatureMotion(profile);
      m.resetSprings(r.children.length);
      m.setSemantic('idle', true);
      let prev: number[] | null = null;
      let maxStep = 0;
      for (let f = 0; f < 240; f++) {
        if (f === 60) m.setSemantic('action');
        if (f === 150) m.setSemantic('recovery');
        m.advance(1 / 60);
        reset(r);
        m.apply(r.root, r.base, r.children, 1 / 60, { articulate: true, childDamp: 1 });
        const cur = pose(r.root, r.children);
        if (prev) for (let i = 0; i < cur.length; i++) maxStep = Math.max(maxStep, Math.abs(cur[i] - prev[i]));
        prev = cur;
      }
      expect(maxStep).toBeLessThan(THREE.MathUtils.degToRad(2));
    }
  });

  it('scales cadence with canonical size (large creatures move slower)', () => {
    expect(cadenceForSize(1000)).toBeCloseTo(1, 6);
    expect(cadenceForSize(4000)).toBeCloseTo(0.5, 6);
    expect(cadenceForSize(18000)).toBeLessThan(cadenceForSize(950));
    expect(cadenceForSize(undefined)).toBe(1);
  });

  it('produces identical poses for identical inputs (one core everywhere)', () => {
    const a = rig();
    const b = rig();
    const ma = new CreatureMotion('serpentine_wyrm');
    const mb = new CreatureMotion('serpentine_wyrm');
    for (const [m, r] of [[ma, a], [mb, b]] as const) {
      m.resetSprings(r.children.length);
      m.setSemantic('transit', true);
      for (let f = 0; f < 90; f++) {
        m.advance(1 / 60);
        reset(r);
        m.apply(r.root, r.base, r.children, 1 / 60, { articulate: true, childDamp: 1 });
      }
    }
    expect(pose(a.root, a.children)).toEqual(pose(b.root, b.children));
  });

  it('banks into turns from real motion and springs settle back to rest', () => {
    const r = rig();
    const m = new CreatureMotion('winged_chorister');
    m.resetSprings(r.children.length);
    m.setSemantic('transit', true);
    const q = new THREE.Quaternion();
    // Fly a tight circle: lateral acceleration → bank and spring deflection.
    for (let f = 0; f < 120; f++) {
      const t = f / 60;
      m.observe(new THREE.Vector3(Math.cos(t * 3) * 4, 0, Math.sin(t * 3) * 4), q, 1 / 60);
      m.advance(1 / 60);
      reset(r);
      m.apply(r.root, r.base, r.children, 1 / 60, { articulate: true, childDamp: 1 });
    }
    expect(m.springEnergy()).toBeGreaterThan(0.001);
    // Hover still: deflection decays.
    for (let f = 0; f < 600; f++) {
      m.observe(new THREE.Vector3(4, 0, 0), q, 1 / 60);
      m.advance(1 / 60);
      reset(r);
      m.apply(r.root, r.base, r.children, 1 / 60, { articulate: true, childDamp: 1 });
    }
    expect(m.springEnergy()).toBeLessThan(0.01);
  });

  it('scrubbing is deterministic in DRAXIS', () => {
    const make = () => {
      const r = rig();
      const anim = new DraxisAnimator('mineral_quadruped');
      anim.bind(r.root, []);
      anim.selectSemantic('action');
      return { anim, r };
    };
    const x = make();
    const y = make();
    x.anim.update(0.5);
    x.anim.scrub(0.37);
    y.anim.scrub(0.37);
    expect(pose(x.r.root, x.r.children).map((v) => v.toFixed(6))).toEqual(pose(y.r.root, y.r.children).map((v) => v.toFixed(6)));
  });
});

import { solveCcdChain } from '../src/visual/creatureMotion';

describe('Contact IK (Visual Proposal #7 — contact)', () => {
  it('CCD brings a chain effector onto a reachable target and respects weight', () => {
    const bones: THREE.Bone[] = [];
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Bone();
      if (i > 0) {
        b.position.set(0, 0, -1);
        bones[i - 1].add(b);
      }
      bones.push(b);
    }
    const target = new THREE.Vector3(0, -1.6, -3.2);
    const start = bones[4].getWorldPosition(new THREE.Vector3()).distanceTo(target);
    const halfway = solveCcdChain(bones.slice(0, 4), bones[4], target, { iterations: 1, weight: 0.3 });
    expect(halfway).toBeLessThan(start);
    const final = solveCcdChain(bones.slice(0, 4), bones[4], target, { iterations: 20, maxAnglePerJoint: 0.6 });
    expect(final).toBeLessThan(0.05);
  });
});
