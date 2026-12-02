import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  STARSILK_DRIFT,
  createStarsilkRibbon,
  createStrandSpecs,
  starsilkSpawnRadius,
  strandHeadRadius,
  strandPoint,
} from '../src/livingAll/starsilkRibbon';

describe('Starsilk ribbon (reference-matched drift law)', () => {
  it('drifts lazily and monotonically toward the star centre, then is consumed and renewed', () => {
    const [spec] = createStrandSpecs(12, 5);
    const crossing = (spec.spawnRadius - spec.innerRadius) / spec.speed;
    // Lazy, not glacial: 25–60 s from spawn shell to photosphere.
    expect(crossing).toBeGreaterThan(25);
    expect(crossing).toBeLessThan(60);
    const t0 = -spec.phaseOffset + 0.01; // start of a cycle
    let prev = strandHeadRadius(spec, t0);
    for (let t = t0 + 0.5; t < t0 + spec.period - 0.5; t += 0.5) {
      const h = strandHeadRadius(spec, t);
      expect(h).toBeLessThan(prev);
      prev = h;
    }
    // After a full period the strand has renewed at the outer shell.
    expect(strandHeadRadius(spec, t0 + spec.period)).toBeCloseTo(strandHeadRadius(spec, t0), 3);
  });

  it('is hidden inside the photosphere and beyond the spawn shell', () => {
    const [spec] = createStrandSpecs(10, 2);
    const p = new THREE.Vector3();
    const t = -spec.phaseOffset + spec.period * 0.6;
    for (let s = 0; s <= spec.length; s += spec.length / 40) {
      const { r, vis } = strandPoint(spec, s, t, p);
      if (r < spec.innerRadius) expect(vis).toBe(0);
      if (r > spec.spawnRadius) expect(vis).toBe(0);
    }
  });

  it('always targets the nearest star: spawn shell stays inside the star\'s own region', () => {
    const neighbour = 60;
    const R0 = starsilkSpawnRadius(14, neighbour);
    expect(R0).toBeLessThanOrEqual(neighbour * STARSILK_DRIFT.neighborFraction + 1e-9);
    // Any point on a strand is closer to its own star than to a star `neighbour` away.
    const specs = createStrandSpecs(14, 9, neighbour);
    const other = new THREE.Vector3(neighbour, 0, 0);
    const p = new THREE.Vector3();
    for (const spec of specs) {
      for (let k = 0; k < 6; k++) {
        const t = -spec.phaseOffset + (spec.period * k) / 6;
        for (let s = 0; s <= spec.length; s += spec.length / 24) {
          const { vis } = strandPoint(spec, s, t, p);
          if (vis > 0) expect(p.length()).toBeLessThan(p.distanceTo(other));
        }
      }
    }
  });

  it('is deterministic for the same time and seed (scrubbable)', () => {
    const a = createStarsilkRibbon(12, 4);
    const b = createStarsilkRibbon(12, 4);
    a.update(17.25, new THREE.Vector3());
    b.update(17.25, new THREE.Vector3());
    const pa = (a.group.children[0] as THREE.Mesh).geometry.getAttribute('position').array;
    const pb = (b.group.children[0] as THREE.Mesh).geometry.getAttribute('position').array;
    expect(Array.from(pa)).toEqual(Array.from(pb));
    a.dispose();
    b.dispose();
  });

  it('braids several ribbons in a strand and keeps them narrow', () => {
    const specs = createStrandSpecs(12, 1);
    expect(specs.some((s) => s.bundle >= 2)).toBe(true);
    for (const s of specs) expect(s.length / s.width).toBeGreaterThan(30);
  });
});
