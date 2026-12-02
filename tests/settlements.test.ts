import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COLONY_STRIKE_T, COLONY_STARSILK, ROCKY_STARSILK, Settlements, strikeEnvelope } from '../src/scene/settlements';
import { StellarLightRig } from '../src/visual/lightRig';
import { StarsilkFlow } from '../src/livingAll/starsilkRibbon';

describe('Settlements are taken out, not harvested', () => {
  it('lights are full before the strike and gone after it', () => {
    expect(strikeEnvelope(-10)).toEqual({ city: 1, burn: 0, ember: 0, lance: 0, flash: 0 });
    expect(strikeEnvelope(-0.5).lance).toBeGreaterThan(0.5);
    const after = strikeEnvelope(8);
    expect(after.city).toBe(0);
    expect(after.burn).toBe(1);
    expect(after.ember).toBeGreaterThan(0.9);
    expect(strikeEnvelope(300).ember).toBeLessThan(0.01);
  });

  it('city lights fall monotonically through the strike', () => {
    let prev = 1;
    for (let p = -2; p < 12; p += 0.25) {
      const c = strikeEnvelope(p).city;
      expect(c).toBeLessThanOrEqual(prev + 1e-9);
      prev = c;
    }
  });

  it('the mass death releases one Starsilk burst, replayed exactly after a restart', () => {
    const s = new Settlements(new StellarLightRig());
    const flow = new StarsilkFlow(18, 1);
    const run = () => {
      for (let t = COLONY_STRIKE_T - 5; t < COLONY_STRIKE_T + 10; t += 0.1) {
        s.update({
          simTime: t,
          cryoCenter: new THREE.Vector3(280, 0, -55),
          rockyCenter: new THREE.Vector3(100, 0, 0),
          rockyRadius: 6.2,
          nullthorn: new THREE.Vector3(300, 7, -50),
          starsilk: flow,
          starCenter: new THREE.Vector3(),
        });
      }
    };
    run();
    const first = flow.totalEmitted;
    expect(first).toBe(COLONY_STARSILK + ROCKY_STARSILK); // both strikes fall in this window
    const strikes = s.consumeStrikes();
    expect(strikes.length).toBe(1); // rocky strike (t=103.5) was before the window start
    flow.reset(); // a campaign restart resets the flow too
    run(); // time jumps back: settlements reset and the strikes replay
    expect(flow.liveCount).toBe(first);
  });
});
