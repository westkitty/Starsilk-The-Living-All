import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MEMORY_H, MEMORY_W, PlanetaryMemory, memoryKindForEffect } from '../src/visual/planetaryMemory';

function texel(mem: PlanetaryMemory, u: number, v: number, ch: number): number {
  const x = Math.min(MEMORY_W - 1, Math.floor(u * MEMORY_W));
  const y = Math.min(MEMORY_H - 1, Math.floor(v * MEMORY_H));
  return (mem.texture.image.data as Uint8Array)[(y * MEMORY_W + x) * 4 + ch];
}

describe('Planetary Memory (Visual Proposal #2)', () => {
  it('maps directions exactly like THREE.SphereGeometry UVs', () => {
    const geo = new THREE.SphereGeometry(1, 64, 32);
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    for (const i of [70, 400, 1200, 1700]) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i);
      const { lat, lon } = PlanetaryMemory.toLatLon(p);
      const u = (lon + Math.PI) / (Math.PI * 2);
      const v = 0.5 + lat / Math.PI;
      expect(Math.abs(((u - uv.getX(i) + 1.5) % 1) - 0.5)).toBeLessThan(0.02);
      expect(Math.abs(v - uv.getY(i))).toBeLessThan(0.02);
    }
  });

  it('records fractures at the contact point (not elsewhere) and persists them', () => {
    const mem = new PlanetaryMemory();
    const dir = new THREE.Vector3(0.3, 0.4, -0.8).normalize();
    const { lat, lon } = PlanetaryMemory.toLatLon(dir);
    mem.deposit(lat, lon, 'fracture', 1, 0.3);
    expect(mem.bake(0)).toBe(true);
    const u = (lon + Math.PI) / (Math.PI * 2);
    const v = 0.5 + lat / Math.PI;
    expect(texel(mem, u, v, 0)).toBeGreaterThan(100);
    expect(texel(mem, (u + 0.5) % 1, 1 - v, 0)).toBe(0); // antipode untouched
    expect(mem.bake(0.1)).toBe(false); // nothing changed → no re-bake
  });

  it('continuous work deepens one scar instead of piling up deposits', () => {
    const mem = new PlanetaryMemory();
    for (let i = 0; i < 200; i++) mem.deposit(0.2, 1.0 + i * 1e-4, 'harvest', 0.01, 0.3);
    expect(mem.getDeposits().length).toBe(1);
    expect(mem.getDeposits()[0].strength).toBeGreaterThan(1.5 - 1e-9);
  });

  it('maps registry effect kinds to the right memory channel', () => {
    expect(memoryKindForEffect('biomass_crucible')).toBe('harvest');
    expect(memoryKindForEffect('hydrological_surge')).toBe('flood');
    expect(memoryKindForEffect('barometric_vortex')).toBe('stain');
    expect(memoryKindForEffect('seismic_fracture')).toBe('fracture');
  });
});
