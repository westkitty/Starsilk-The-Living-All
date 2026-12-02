import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DrakkenLanding, landedScaleFor, hopSchedule, landingSiteDirection, shouldLand, surfaceTrack } from '../src/scene/drakkenLanding';

const body = () => ({ center: new THREE.Vector3(58, 0, 0), radius: 10, spin: 0, gaseous: false });
const pose = (p: THREE.Vector3) => ({ position: p.clone(), quaternion: new THREE.Quaternion(), scale: 1 });

describe('Drakken landing', () => {
  it('working strains land; orbital roles and titans do not', () => {
    const c = new THREE.Vector3();
    expect(shouldLand('008_aerokarst', 'transferring', new THREE.Vector3(14, 0, 0), c, 16.5)).toBe(true);
    expect(shouldLand('005_tremorhound', 'active', new THREE.Vector3(9, 0, 0), c, 10)).toBe(true);
    expect(shouldLand('032_lyriboris', 'active', new THREE.Vector3(23.5, 0, 0), c, 10)).toBe(false);
    expect(shouldLand('031_nullthorn', 'active', new THREE.Vector3(5, 0, 0), c, 10)).toBe(false);
    expect(shouldLand('005_tremorhound', 'departing', new THREE.Vector3(9, 0, 0), c, 10)).toBe(false);
  });

  it('settles onto the surface (not inside it) and stays there between hops', () => {
    const l = new DrakkenLanding();
    const b = body();
    const { period, offset } = hopSchedule('005_tremorhound');
    // Pick a time well after a hop finished.
    const t0 = Math.ceil(offset / period) * period - offset + 8;
    let p = pose(new THREE.Vector3(66, 0, 0));
    for (let i = 0; i < 400; i++) {
      p = pose(new THREE.Vector3(66, 0, 0));
      l.apply('005_tremorhound', 'active', b, 5, t0 + i / 60, 1 / 60, p);
    }
    expect(l.landedAmount('005_tremorhound')).toBe(1);
    const alt = p.position.distanceTo(b.center);
    expect(alt).toBeGreaterThan(10);
    expect(alt).toBeLessThan(10 + 5 * landedScaleFor('005_tremorhound', 5) * 0.4);
    expect(p.scale).toBeCloseTo(landedScaleFor('005_tremorhound', 5), 6);
    // Up axis of the creature points away from the body centre.
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(p.quaternion);
    expect(up.dot(p.position.clone().sub(b.center).normalize())).toBeGreaterThan(0.95);
  });

  it('rides the body rotation', () => {
    const dir = new THREE.Vector3();
    const tan = new THREE.Vector3();
    surfaceTrack('001_magma_pleuron', 500, dir, tan);
    const l = new DrakkenLanding();
    const b = body();
    const a = pose(new THREE.Vector3(66, 0, 0));
    l.apply('001_magma_pleuron', 'active', b, 5, 500, 5, a); // snap
    const b2 = { ...b, spin: Math.PI / 2 };
    const c = pose(new THREE.Vector3(66, 0, 0));
    l.apply('001_magma_pleuron', 'active', b2, 5, 500, 5, c);
    const expected = a.position.clone().sub(b.center).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).add(b.center);
    expect(c.position.distanceTo(expected)).toBeLessThan(1e-6);
  });

  it('moves continuously (touchdown, hops, lift-off) with no teleports', () => {
    const l = new DrakkenLanding();
    const b = body();
    let prev: THREE.Vector3 | null = null;
    let maxStep = 0;
    let lastScale = 0;
    let minScale = 1;
    for (let i = 0; i < 60 * 120; i++) {
      const t = i / 60;
      const state = t < 100 ? 'active' : 'departing';
      const sim = new THREE.Vector3(58 + Math.cos(t * 0.3) * 9, 0, Math.sin(t * 0.3) * 9);
      const p = pose(sim);
      l.apply('003_fault_tongue', state, b, 5, t, 1 / 60, p);
      if (prev) maxStep = Math.max(maxStep, p.position.distanceTo(prev));
      prev = p.position.clone();
      lastScale = p.scale;
      minScale = Math.min(minScale, p.scale);
    }
    expect(maxStep).toBeLessThan(0.6);
    // Shrinks on the ground, full size again after lift-off.
    expect(minScale).toBeCloseTo(landedScaleFor('003_fault_tongue', 5), 6);
    expect(lastScale).toBe(1);
  });

  it('size by role: drones small, terraformers large, Gorevault a titan', () => {
    const size = (id: string, flight: number) => landedScaleFor(id, flight) * flight;
    expect(size('007_quarrymind', 5.8)).toBeLessThan(size('005_tremorhound', 5.4));
    expect(size('005_tremorhound', 5.4)).toBeLessThan(size('001_magma_pleuron', 5.2));
    expect(size('001_magma_pleuron', 5.2)).toBeLessThan(size('044_gorevault', 6.2));
  });

  it('reports touchdown and lift-off once each, with the ground point on the surface', () => {
    const l = new DrakkenLanding();
    const b = body();
    for (let i = 0; i < 60 * 30; i++) {
      const t = i / 60;
      const p = pose(new THREE.Vector3(66, 0, 0));
      l.apply('044_gorevault', t < 20 ? 'active' : 'departing', b, 6, t, 1 / 60, p);
    }
    const ev = l.consumeEvents();
    expect(ev.map((e) => e.kind)).toEqual(['touchdown', 'liftoff']);
    expect(ev[0].ground.distanceTo(b.center)).toBeCloseTo(10, 5);
    expect(l.consumeEvents()).toEqual([]);
  });

  it('work sites are deterministic and avoid the poles', () => {
    for (let k = 0; k < 50; k++) {
      const a = landingSiteDirection('008_aerokarst', k);
      expect(a.equals(landingSiteDirection('008_aerokarst', k))).toBe(true);
      expect(Math.abs(a.y)).toBeLessThan(Math.sin(0.96));
    }
  });
});
