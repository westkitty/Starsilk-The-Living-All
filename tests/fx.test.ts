import { describe, expect, it } from 'vitest';
import { EnergyBeam, FX_KINDS, StarsilkFx, hash01 } from '../src/visual/fx';
import * as THREE from 'three';

const sources = import.meta.glob(
  [
    '../src/visual/*.ts',
    '../src/worldbuilder/causalEffects.ts',
    '../src/worldbuilder/worldbuilderScene.ts',
    '../src/draxis/draxisEffects.ts',
    '../src/livingAll/starKnifeSystem.ts',
    '../src/livingAll/starsilkRibbon.ts',
    '../src/scene/drakkenEffects.ts',
  ],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

describe('One Particle Language (Visual Proposal #5)', () => {
  it('visual/effect code never uses Math.random (deterministic, scrubbable, replayable)', () => {
    const offenders = Object.entries(sources).filter(([, src]) => /Math\.random\s*\(/.test(src)).map(([f]) => f);
    expect(Object.keys(sources).length).toBeGreaterThan(8);
    expect(offenders).toEqual([]);
  });

  it('covers all 11 registry effect kinds with distinct grammar ids', () => {
    expect(FX_KINDS.length).toBe(11);
    const ids = FX_KINDS.map((k) => new StarsilkFx({ kind: k, count: 8, primary: '#fff', secondary: '#000' }).material.uniforms.uKind.value);
    expect(new Set(ids).size).toBe(11);
  });

  it('seeds particles deterministically and caps lensing to a faint accretion count', () => {
    const a = new StarsilkFx({ kind: 'spore_colonization', count: 40, primary: '#fff', secondary: '#0f0', seed: 9 });
    const b = new StarsilkFx({ kind: 'spore_colonization', count: 40, primary: '#fff', secondary: '#0f0', seed: 9 });
    const ra = (a.object.geometry as THREE.InstancedBufferGeometry).getAttribute('aRand').array;
    const rb = (b.object.geometry as THREE.InstancedBufferGeometry).getAttribute('aRand').array;
    expect(Array.from(ra)).toEqual(Array.from(rb));
    const lens = new StarsilkFx({ kind: 'gravitational_lensing', count: 300, primary: '#fff', secondary: '#fff' });
    expect((lens.object.geometry as THREE.InstancedBufferGeometry).instanceCount).toBeLessThanOrEqual(60);
    const vals = Array.from({ length: 2000 }, (_, i) => hash01(i));
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it('hides when dormant and unknown kinds fall back safely', () => {
    const fx = new StarsilkFx({ kind: 'not_a_kind', count: 8, primary: '#fff', secondary: '#fff' });
    expect(fx.kind).toBe('genesis_pulse');
    fx.update({ time: 1, origin: new THREE.Vector3(), direction: new THREE.Vector3(0, 1, 0), activity: 0, intensity: 1, reach: 1, size: 0.1 });
    expect(fx.object.visible).toBe(false);
    const beam = new EnergyBeam('#f00');
    beam.update(new THREE.Vector3(), new THREE.Vector3(0, 5, 0), 1, 0.8);
    expect(beam.mesh.visible).toBe(true);
    beam.update(new THREE.Vector3(), new THREE.Vector3(0, 5, 0), 1, 0);
    expect(beam.mesh.visible).toBe(false);
  });
});
