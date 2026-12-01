import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DraxisAnimator } from '../src/draxis/draxisAnimator';
import { DrakkenAnimator } from '../src/scene/drakkenAnimator';
import {
  ShardlingAnimator,
  SpacecraftMechanicalAnimator,
} from '../src/cartographer/entityArticulation';
import type { DrakkenUnitState } from '../src/sim/forceComposition';

function makeSegmentedDrakkenGroup(count = 5): THREE.Group {
  const root = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.5, 0.5),
      new THREE.MeshStandardMaterial(),
    );
    seg.name = `segment_${i}`;
    seg.position.set(i === 1 ? -1.2 : i === 2 ? 1.2 : 0, 0, i * 0.8);
    root.add(seg);
  }
  return root;
}

function makeDummyUnit(activityState: DrakkenUnitState['activityState']): DrakkenUnitState {
  return {
    id: 'test_unit',
    strainId: '001_iron_maw',
    displayName: 'Test Unit',
    topology: 'serpentine_wyrm',
    animationProfile: 'serpentine_wyrm',
    activityState,
    worldPosition: [0, 0, 0],
    targetBodyId: 'primus',
    orbitalPhase: 0,
    arrivalTime: 0,
    transferProgress: 0,
  } as unknown as DrakkenUnitState;
}

describe('Living Articulation — Core, Drakken, Shardling, Spacecraft & LOD', () => {
  it('DrakkenAnimator plays only ONE state-matched clip at a time (fixes competing clips bug)', () => {
    const root = makeSegmentedDrakkenGroup(3);
    const clipIdle = new THREE.AnimationClip('idle', 2.0, [
      new THREE.VectorKeyframeTrack('.position', [0, 1], [0, 0, 0, 0, 1, 0]),
    ]);
    const clipTransit = new THREE.AnimationClip('transit', 2.0, [
      new THREE.VectorKeyframeTrack('.position', [0, 1], [0, 0, 0, 1, 0, 0]),
    ]);
    const clipAction = new THREE.AnimationClip('action', 2.0, [
      new THREE.VectorKeyframeTrack('.position', [0, 1], [0, 0, 0, 0, 0, 1]),
    ]);

    const animator = new DrakkenAnimator('serpentine_wyrm');
    animator.bindModel(root, [clipIdle, clipTransit, clipAction]);
    expect(animator.getActiveActionCount()).toBe(1);

    animator.update(makeDummyUnit('transiting'), 1.0, 0.05);
    expect(animator.getActiveActionCount()).toBeLessThanOrEqual(2); // crossfade or single
  });

  it('DrakkenAnimator furnace_crucible preserves authored baseScale (regression for setScalar(1) bug)', () => {
    const root = makeSegmentedDrakkenGroup(3);
    root.scale.setScalar(2.75);

    const animator = new DrakkenAnimator('furnace_crucible');
    animator.bindModel(root, []);
    animator.update(makeDummyUnit('active'), 1.2, 0.016);

    expect(root.scale.x).toBeGreaterThan(2.5);
    expect(root.scale.x).toBeLessThan(3.0);
  });

  it('DraxisAnimator neutral_external never injects Drakken creature wobble onto unrelated external GLBs', () => {
    const root = makeSegmentedDrakkenGroup(3);
    root.position.set(4, 2, -3);
    root.rotation.set(0.2, 0.4, 0.1);
    root.scale.setScalar(1.8);

    const animator = new DraxisAnimator('neutral_external');
    animator.bind(root, []);
    for (let i = 0; i < 30; i++) {
      animator.update(0.05);
    }

    expect(root.position.x).toBeCloseTo(4, 6);
    expect(root.position.y).toBeCloseTo(2, 6);
    expect(root.position.z).toBeCloseTo(-3, 6);
    expect(root.rotation.x).toBeCloseTo(0.2, 6);
    expect(root.rotation.y).toBeCloseTo(0.4, 6);
    expect(root.rotation.z).toBeCloseTo(0.1, 6);
    expect(root.scale.x).toBeCloseTo(1.8, 6);
    expect(animator.getRigCapabilityReport().animationSource).toBe('neutral_external');
  });

  it('DraxisAnimator has zero transform drift across 200 frames and restores exact rest pose', () => {
    const root = makeSegmentedDrakkenGroup(5);
    root.position.set(1, 2, 3);
    root.scale.setScalar(2.0);
    const childRestY = root.children[1].rotation.y;

    const animator = new DraxisAnimator('serpentine_wyrm');
    animator.bind(root, []);
    animator.selectSemantic('action');

    for (let i = 0; i < 200; i++) {
      animator.update(0.05);
    }

    animator.resetToRestPose();
    expect(root.position.x).toBeCloseTo(1, 6);
    expect(root.position.y).toBeCloseTo(2, 6);
    expect(root.position.z).toBeCloseTo(3, 6);
    expect(root.scale.x).toBeCloseTo(2.0, 6);
    expect(root.children[1].rotation.y).toBeCloseTo(childRestY, 6);
  });

  it('DraxisAnimator scrub() is deterministic across repeated evaluations', () => {
    const root = makeSegmentedDrakkenGroup(5);
    const animator = new DraxisAnimator('winged_chorister');
    animator.bind(root, []);
    animator.selectSemantic('action');

    animator.scrub(0.42);
    const firstRotZ = root.children[1].rotation.z;
    const firstRootY = root.position.y;

    animator.scrub(0.85);
    animator.scrub(0.42);
    expect(root.children[1].rotation.z).toBeCloseTo(firstRotZ, 6);
    expect(root.position.y).toBeCloseTo(firstRootY, 6);
  });

  it('Topology-specific child-node articulation produces distinct child motion for serpentine, vortex, and winged profiles', () => {
    const serpRoot = makeSegmentedDrakkenGroup(5);
    const serpAnim = new DraxisAnimator('serpentine_wyrm');
    serpAnim.bind(serpRoot, []);
    serpAnim.selectSemantic('transit');
    serpAnim.scrub(0.35);
    expect(Math.abs(serpRoot.children[0].rotation.y - serpRoot.children[4].rotation.y)).toBeGreaterThan(0.01);

    const vortexRoot = makeSegmentedDrakkenGroup(4);
    const vortexAnim = new DraxisAnimator('vortex_column');
    vortexAnim.bind(vortexRoot, []);
    vortexAnim.selectSemantic('action');
    vortexAnim.scrub(0.4);
    expect(vortexRoot.children[0].rotation.y).toBeGreaterThan(0);
    expect(vortexRoot.children[1].rotation.y).toBeLessThan(0);

    const wingRoot = makeSegmentedDrakkenGroup(4);
    const wingAnim = new DraxisAnimator('winged_chorister');
    wingAnim.bind(wingRoot, []);
    wingAnim.selectSemantic('action');
    wingAnim.scrub(0.25);
    // Left (-x) and right (+x) wings flap symmetrically in opposite signs
    expect(Math.sign(wingRoot.children[1].rotation.z)).toBe(-Math.sign(wingRoot.children[2].rotation.z));
  });

  it('ShardlingAnimator articulates named pivots across semantic states without drift', () => {
    const root = new THREE.Group();
    const pelvis = new THREE.Group();
    pelvis.name = 'pelvisPivot';
    const torso = new THREE.Group();
    torso.name = 'torsoPivot';
    const head = new THREE.Group();
    head.name = 'headPivot';
    const halo = new THREE.Group();
    halo.name = 'haloPivot';
    const cloak = new THREE.Group();
    cloak.name = 'cloakPivot';
    torso.add(head, halo, cloak);
    pelvis.add(torso);
    root.add(pelvis);

    const anim = new ShardlingAnimator(root);
    anim.selectSemantic('prepare');
    anim.scrub(0.5);
    expect(halo.position.y).toBeGreaterThan(0);

    anim.selectSemantic('transit');
    anim.scrub(0.25);
    expect(torso.rotation.x).toBeGreaterThan(0.1);

    anim.resetToRestPose();
    expect(torso.rotation.x).toBeCloseTo(0, 6);
    expect(halo.position.y).toBeCloseTo(0, 6);
    expect(anim.getRigCapabilityReport().articulatedNodeCount).toBe(5);
  });

  it('SpacecraftMechanicalAnimator drives centrifuge and thruster response without organic wobble', () => {
    const craft = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.1, 6, 12), new THREE.MeshStandardMaterial());
    ring.name = 'habRing';
    const engineMat = new THREE.MeshStandardMaterial({ emissive: 0x38bdf8, emissiveIntensity: 1.0 });
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8), engineMat);
    engine.name = 'engine';
    craft.add(ring, engine);

    const anim = new SpacecraftMechanicalAnimator(craft);
    anim.selectSemantic('action');
    anim.scrub(0.3);
    expect(ring.rotation.y).toBeGreaterThan(0);
    expect(engineMat.emissiveIntensity).toBeGreaterThan(1.4);
    expect(craft.position.y).toBeCloseTo(0, 6); // No organic vertical breathing

    anim.setAnimationLod('low_resource');
    expect(anim.getRigCapabilityReport().lodTier).toBe('low_resource');
  });
});
