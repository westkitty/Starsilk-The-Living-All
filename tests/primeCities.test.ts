import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PRIME_STRANDS_TOTAL, PrimeCityLights, SHELTER_COUNT, buildPrimeCities, cityLife, siteDirection } from '../src/scene/primeCities';
import type { CitySite } from '../src/scene/textures';
import { StarsilkFlow } from '../src/livingAll/starsilkRibbon';
import { EVAC_ESCAPE, EVAC_LEAD, EVAC_SHIPS, evacAlarm, evacuationPlan } from '../src/scene/settlements';

const W = 2048;
const H = 1024;
function sites(): CitySite[] {
  const out: CitySite[] = [];
  for (let i = 0; i < 260; i++) {
    out.push({ x: (i * 397) % W, y: 200 + ((i * 131) % 620), density: 0.63 + ((i * 7) % 30) / 100, coastal: i % 5 === 0 });
  }
  return out;
}
const caldera = new THREE.Vector3(1, 0, 0);

describe("Prime's cities die one by one", () => {
  it('maps canvas pixels like THREE.SphereGeometry UVs', () => {
    const g = new THREE.SphereGeometry(1, 64, 32);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (const i of [70, 500, 1300, 1800]) {
      const d = siteDirection(uv.getX(i) * W, (1 - uv.getY(i)) * H, W, H);
      expect(d.distanceTo(new THREE.Vector3().fromBufferAttribute(pos, i))).toBeLessThan(1e-5);
    }
  });

  it('nearest to the caldera die first; shelters never die', () => {
    const cities = buildPrimeCities(sites(), W, H, caldera);
    const shelters = cities.filter((c) => c.shelter);
    expect(shelters.length).toBe(SHELTER_COUNT);
    shelters.forEach((c) => expect(cityLife(c.threshold, 0.005)).toBe(1));
    const mortal = cities.filter((c) => !c.shelter);
    const near = mortal.filter((c) => c.dir.dot(caldera) > 0.8);
    const far = mortal.filter((c) => c.dir.dot(caldera) < -0.8);
    const mean = (a: typeof mortal) => a.reduce((s, c) => s + c.threshold, 0) / a.length;
    expect(mean(near)).toBeGreaterThan(mean(far)); // higher threshold = dies earlier in the harvest
    mortal.forEach((c) => expect(cityLife(c.threshold, 0.005)).toBe(0));
    expect(mortal.reduce((s, c) => s + c.weight, 0)).toBeCloseTo(1, 6);
  });

  it("each city's Starsilk rises from that city, and stops when no one is left", () => {
    const cities = buildPrimeCities(sites(), W, H, caldera);
    const lights = new PrimeCityLights(cities, 10);
    const emitted: THREE.Vector3[] = [];
    let t = 0;
    let deathEmits = 0;
    for (let survival = 1; survival >= 0.005; survival -= 0.002) {
      t += 0.1;
      lights.update(survival, t, 0.1, new THREE.Vector3(1, 0, 0), (d) => emitted.push(d.clone()));
    }
    deathEmits = emitted.length;
    expect(deathEmits).toBeGreaterThanOrEqual(PRIME_STRANDS_TOTAL - 1);
    emitted.forEach((d) => expect(cities.some((c) => c.dir.equals(d))).toBe(true));
    // Everyone mortal is gone: the sheltered few produce (almost) no further Starsilk.
    const before = emitted.length;
    for (let i = 0; i < 600; i++) lights.update(0.005, (t += 0.1), 0.1, new THREE.Vector3(1, 0, 0), (d) => emitted.push(d));
    expect(emitted.length - before).toBeLessThanOrEqual(1);
  });
});

describe('The star takes in the dead', () => {
  it('reports one ingress per strand, at the photosphere', () => {
    const flow = new StarsilkFlow(18, 3);
    flow.emitAt(new THREE.Vector3(58, 0, 0), 0, new THREE.Vector3());
    const seen = [];
    for (let t = 0; t < 120; t += 0.25) {
      flow.update(t, new THREE.Vector3());
      seen.push(...flow.consumeIngresses());
    }
    expect(seen.length).toBe(1);
    expect(seen[0].dir.length()).toBeCloseTo(1, 6);
    expect(seen[0].time).toBeGreaterThan(20);
  });
});

describe('Kessaly Reach sees it coming', () => {
  it('raises the alarm before the strike; the first ships out escape', () => {
    expect(evacAlarm(-EVAC_LEAD - 1)).toBe(0);
    expect(evacAlarm(-5)).toBe(1);
    expect(evacAlarm(1)).toBe(0);
    const plan = evacuationPlan();
    expect(plan.length).toBe(EVAC_SHIPS);
    expect(plan.filter((s) => s.escapes).length).toBe(EVAC_ESCAPE);
    plan.forEach((s) => {
      expect(s.launch).toBeLessThan(0);
      if (!s.escapes) expect(s.caught).toBeGreaterThan(s.launch);
    });
    const firstCaught = Math.min(...plan.filter((s) => !s.escapes).map((s) => s.launch));
    const lastEscape = Math.max(...plan.filter((s) => s.escapes).map((s) => s.launch));
    expect(lastEscape).toBeLessThan(firstCaught);
  });
});
