import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CameraDirector } from '../src/worldbuilder/cameraDirector';

describe('Click-Away Free Explore & Focus Release', () => {
  it('CameraDirector leaves camera and target untouched once aimId and anchorId are released', () => {
    const director = new CameraDirector();
    director.state.aimId = 'body_primus';
    director.state.anchorId = 'body_primus';

    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    cam.position.set(42, 18, 64);
    const target = new THREE.Vector3(10, 2, -5);

    // Release focus (simulates clicking empty space or starting manual orbit)
    director.state.aimId = null;
    director.state.anchorId = null;

    director.update(0.016, cam, target, (_id, out) => {
      out.set(100, 100, 100);
      return true;
    });

    expect(cam.position.x).toBeCloseTo(42, 6);
    expect(cam.position.y).toBeCloseTo(18, 6);
    expect(cam.position.z).toBeCloseTo(64, 6);
    expect(target.x).toBeCloseTo(10, 6);
    expect(target.y).toBeCloseTo(2, 6);
    expect(target.z).toBeCloseTo(-5, 6);
  });
});
