import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { betaFromColor, createScatteringAtmosphere, setAtmosphereQuality } from '../src/visual/atmosphere';
import { StellarLightRig } from '../src/visual/lightRig';

describe('Atmospheres That Obey Their Star (Visual Proposal #3)', () => {
  it('derives Rayleigh coefficients from the authored sky colour (blue skies scatter blue most)', () => {
    const b = betaFromColor('#5299ff');
    expect(b.z).toBeGreaterThan(b.y);
    expect(b.y).toBeGreaterThan(b.x);
    expect(Math.max(b.x, b.y, b.z)).toBeCloseTo(1.15, 5);
  });

  it('shares the rig uniforms, tracks the planet centre and density, and follows quality tiers', () => {
    const rig = new StellarLightRig();
    const atm = createScatteringAtmosphere({ planetRadius: 2, atmosphereRadius: 2.2, color: '#88aaff', density: 0.8, rig });
    expect(atm.material.uniforms.uSsStarPos).toBe(rig.uniforms.uSsStarPos);
    atm.update(new THREE.Vector3(5, 0, 1));
    expect(atm.material.uniforms.uCenter.value.x).toBe(5);
    atm.setDensity(0.18);
    expect(atm.material.uniforms.uDensity.value).toBeCloseTo(0.18, 6);
    setAtmosphereQuality('battery');
    expect(atm.material.uniforms.uSteps.value).toBe(4);
    setAtmosphereQuality('high_fidelity');
    expect(atm.material.uniforms.uSteps.value).toBe(16);
    setAtmosphereQuality('balanced');
    expect(atm.material.blending).toBe(THREE.AdditiveBlending);
    atm.dispose();
  });
});
