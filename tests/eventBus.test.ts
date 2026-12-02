import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CameraTrauma,
  SpatialEventBus,
  VISUAL_TIMING,
  envelopeAt,
  envelopeDuration,
  releaseTime,
} from '../src/visual/eventBus';

describe('Cause and Consequence event bus (Visual Proposal #8)', () => {
  it('walks every event through anticipation → escalation → climax → aftermath', () => {
    const env = VISUAL_TIMING.star_collapse;
    const phases = [0.1, env.anticipation + 0.1, releaseTime(env) + 0.1, releaseTime(env) + env.climax + 0.1, envelopeDuration(env) + 0.1].map(
      (t) => envelopeAt(env, t).phase,
    );
    expect(phases).toEqual(['anticipation', 'escalation', 'climax', 'aftermath', 'done']);
    // Escalation builds toward the climax.
    expect(envelopeAt(env, env.anticipation + env.escalation * 0.9).intensity).toBeGreaterThan(
      envelopeAt(env, env.anticipation + env.escalation * 0.2).intensity,
    );
  });

  it('is causal: the front reaches near points before far points, at the declared speed', () => {
    const bus = new SpatialEventBus();
    const e = bus.publish({ type: 'impact', origin: new THREE.Vector3(), energy: 1, radius: 5, propagationSpeed: 10 });
    const near = new THREE.Vector3(10, 0, 0);
    const far = new THREE.Vector3(40, 0, 0);
    expect(bus.arrivalTime(e, far) - bus.arrivalTime(e, near)).toBeCloseTo(3, 6);
    // Just after the near arrival, the near point feels the climax while the far one does not yet.
    const t = bus.arrivalTime(e, near) + 0.05;
    expect(bus.intensityAt(e, near, t)).toBeGreaterThan(0);
    expect(bus.intensityAt(e, far, t)).toBe(0);
    expect(bus.frontRadius(e, t)).toBeCloseTo(10.5, 6);
  });

  it('attenuates with distance and expires finished events', () => {
    const bus = new SpatialEventBus();
    const e = bus.publish({ type: 'impact', origin: new THREE.Vector3(), energy: 1, radius: 5, propagationSpeed: 1000 });
    const t = e.t0 + releaseTime(e.envelope) + 0.05;
    expect(bus.intensityAt(e, new THREE.Vector3(1, 0, 0), t)).toBeGreaterThan(bus.intensityAt(e, new THREE.Vector3(30, 0, 0), t));
    bus.step(60);
    expect(bus.active().length).toBe(0);
  });

  it('camera trauma never moves the authored pose', () => {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(3, 4, 5);
    cam.lookAt(0, 0, 0);
    const pos0 = cam.position.clone();
    const quat0 = cam.quaternion.clone();
    const trauma = new CameraTrauma(1, 0.05, 0.5);
    trauma.add(1);
    let maxOffset = 0;
    for (let i = 0; i < 300; i++) {
      trauma.step(1 / 60);
      trauma.apply(cam);
      maxOffset = Math.max(maxOffset, cam.position.distanceTo(pos0));
      trauma.restore(cam);
      expect(cam.position.distanceTo(pos0)).toBeLessThan(1e-9);
      expect(cam.quaternion.angleTo(quat0)).toBeLessThan(1e-6);
    }
    expect(maxOffset).toBeGreaterThan(0.05);
    expect(trauma.level).toBeLessThan(0.01);
  });

  it('reduced motion disables shake', () => {
    const cam = new THREE.PerspectiveCamera();
    const trauma = new CameraTrauma();
    trauma.reducedMotion = true;
    trauma.add(1);
    trauma.step(0.016);
    trauma.apply(cam);
    expect(cam.position.length()).toBe(0);
    trauma.restore(cam);
  });
});
