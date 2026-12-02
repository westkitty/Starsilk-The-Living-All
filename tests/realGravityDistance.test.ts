import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createLensingPass, projectLens } from '../src/visual/lensingPass';
import { OrbitalTraffic, createLinerGeometry, createZodiacalBand, lanesForBody } from '../src/visual/scaleAndDepth';
import { StellarLightRig } from '../src/visual/lightRig';

describe('Real Gravity, Real Distance (Visual Proposal #9)', () => {
  it('projects a lens to screen space with an Einstein radius that shrinks with distance', () => {
    const cam = new THREE.PerspectiveCamera(45, 1.6, 0.1, 1000);
    cam.position.set(0, 0, 50);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const near = projectLens(cam, new THREE.Vector3(0, 0, 20), 3, 1)!;
    const far = projectLens(cam, new THREE.Vector3(0, 0, -40), 3, 1)!;
    expect(near.center.x).toBeCloseTo(0.5, 3);
    expect(near.thetaE).toBeGreaterThan(far.thetaE);
    expect(projectLens(cam, new THREE.Vector3(0, 0, 80), 3, 1)).toBeNull(); // behind camera
  });

  it('the lensing pass is disabled with no lenses and enabled with some', () => {
    const pass = createLensingPass();
    pass.setLenses([], 1.6);
    expect(pass.enabled).toBe(false);
    pass.setLenses([{ center: new THREE.Vector2(0.5, 0.5), thetaE: 0.1, strength: 1 }], 1.6);
    expect(pass.enabled).toBe(true);
    expect(pass.material.uniforms.uLensCount.value).toBe(1);
  });

  it('scale witness liner is one unit long; traffic lanes are deterministic and move', () => {
    const geo = createLinerGeometry();
    geo.computeBoundingBox();
    const len = geo.boundingBox!.max.z - geo.boundingBox!.min.z;
    expect(len).toBeGreaterThan(0.95);
    expect(len).toBeLessThan(1.1);
    const c = new THREE.Vector3(10, 0, 0);
    expect(lanesForBody(c, 3, 42, 3)).toEqual(lanesForBody(c, 3, 42, 3));
    const t = new OrbitalTraffic(8, 0.2);
    t.setLanes(lanesForBody(c, 3, 7, 2));
    t.update(0);
    const m0 = new THREE.Matrix4();
    (t.group.children[0] as THREE.InstancedMesh).getMatrixAt(0, m0);
    t.update(3);
    const m1 = new THREE.Matrix4();
    (t.group.children[0] as THREE.InstancedMesh).getMatrixAt(0, m1);
    expect(m0.equals(m1)).toBe(false);
    t.dispose();
  });

  it('zodiacal band shares the light rig uniforms', () => {
    const rig = new StellarLightRig();
    const band = createZodiacalBand(100, rig, null);
    expect((band.material as THREE.ShaderMaterial).uniforms.uSsStarPos).toBe(rig.uniforms.uSsStarPos);
    expect(band.name).toBe('ZODIACAL_BAND');
  });
});
