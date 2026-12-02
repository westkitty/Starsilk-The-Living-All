import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EnvironmentField, FLUX_FIELD_GLSL } from '../src/visual/environmentField';
import { SpatialEventBus, releaseTime } from '../src/visual/eventBus';

describe('The Flux Field (Visual Proposal #4)', () => {
  it('turbulence is exactly divergence-free (numerical check)', () => {
    const f = new EnvironmentField(7, 0.4, 0.08);
    f.setTime(3.2);
    const h = 1e-3;
    for (const p of [new THREE.Vector3(1, 2, 3), new THREE.Vector3(-14, 5, 9), new THREE.Vector3(30, -7, 0.5)]) {
      const dx = f.turbulence(p.clone().add(new THREE.Vector3(h, 0, 0))).x - f.turbulence(p.clone().add(new THREE.Vector3(-h, 0, 0))).x;
      const dy = f.turbulence(p.clone().add(new THREE.Vector3(0, h, 0))).y - f.turbulence(p.clone().add(new THREE.Vector3(0, -h, 0))).y;
      const dz = f.turbulence(p.clone().add(new THREE.Vector3(0, 0, h))).z - f.turbulence(p.clone().add(new THREE.Vector3(0, 0, -h))).z;
      expect(Math.abs((dx + dy + dz) / (2 * h))).toBeLessThan(1e-6);
    }
  });

  it('stellar outflow points away from the star; wells pull inward; vortices circulate', () => {
    const f = new EnvironmentField(1, 0, 0.05);
    f.setSources([{ kind: 'outflow', position: new THREE.Vector3(), strength: 2, radius: 5 }]);
    const p = new THREE.Vector3(20, 0, 0);
    expect(f.sample(p).x).toBeGreaterThan(0);
    f.setSources([{ kind: 'well', position: new THREE.Vector3(), strength: 2, radius: 5 }]);
    expect(f.sample(p).x).toBeLessThan(0);
    f.setSources([{ kind: 'vortex', position: new THREE.Vector3(), strength: 2, radius: 10, axis: new THREE.Vector3(0, 1, 0) }]);
    const v = f.sample(new THREE.Vector3(5, 0, 0));
    expect(Math.abs(v.z)).toBeGreaterThan(Math.abs(v.x)); // tangential
  });

  it('event fronts become travelling impulses where the bus says they are', () => {
    const bus = new SpatialEventBus();
    const e = bus.publish({ type: 'impact', origin: new THREE.Vector3(), energy: 1, radius: 4, propagationSpeed: 10 });
    bus.step(releaseTime(e.envelope) + 1.5); // front at r = 15
    const f = new EnvironmentField(1, 0, 0.05);
    f.setSourcesWithEvents([], bus);
    expect(f.getSources()[0].kind).toBe('impulse');
    const atFront = f.sample(new THREE.Vector3(15, 0, 0)).length();
    const farBehind = f.sample(new THREE.Vector3(3, 0, 0)).length();
    expect(atFront).toBeGreaterThan(farBehind * 5);
  });

  it('is deterministic and keeps the GPU chunk in sync with the source budget', () => {
    const a = new EnvironmentField(11);
    const b = new EnvironmentField(11);
    a.setTime(9);
    b.setTime(9);
    const p = new THREE.Vector3(3, 1, -4);
    expect(a.sample(p).toArray()).toEqual(b.sample(p).toArray());
    expect(FLUX_FIELD_GLSL).toContain('vec3 ffSample(vec3 p)');
    expect(a.uniforms.uFfA.value.length).toBe(12);
  });
});
