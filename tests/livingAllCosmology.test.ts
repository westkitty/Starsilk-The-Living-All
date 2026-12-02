import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createStarsilkRibbon } from '../src/livingAll/starsilkRibbon';
import { createZipGateRig, traverseHookshotGate, validateHookshotNetwork } from '../src/livingAll/zipGateSystem';
import { createBlackHoleRig } from '../src/livingAll/starKnifeSystem';
import type { ZipGateConfig } from '../src/livingAll/locationTypes';

describe('Living All Cosmology: Starsilk, Zip Gates & Star Knife (Loops 06-07)', () => {
  it('builds inward-drifting azure barcode Starsilk ribbon and supports withdrawal', () => {
    const ribbon = createStarsilkRibbon(12, 7);
    expect(ribbon.group.name).toBe('STARSILK_AZURE_RIBBON');
    ribbon.update(2.5, new THREE.Vector3(0, 0, 0));
    const [h0] = ribbon.getHeadRadii(2.5);
    const [h1] = ribbon.getHeadRadii(3.5);
    expect(h1).toBeLessThan(h0); // the ribbon itself drifts inward toward the star centre
    ribbon.setWithdrawn(1.0);
    expect(ribbon.group.visible).toBe(false);
    ribbon.dispose();
  });

  it('validates Hookshot network links and traverses active linked Zip Gates', () => {
    const gates: ZipGateConfig[] = [
      { id: 'g1', name: 'Alpha', position: [10, 0, 0], rotationDeg: [0, 0, 0], scale: 1, state: 'active', linkedGateId: 'g2', destinationLabel: 'Beta' },
      { id: 'g2', name: 'Beta', position: [-30, 0, 20], rotationDeg: [0, 0, 0], scale: 1, state: 'active', linkedGateId: 'g1', destinationLabel: 'Alpha' },
    ];
    expect(validateHookshotNetwork(gates).valid).toBe(true);
    const res = traverseHookshotGate(gates[0], gates);
    expect(res.ok).toBe(true);
    expect(res.destinationGate?.id).toBe('g2');

    const rig = createZipGateRig(gates[0]);
    rig.setState('unavailable');
    expect(traverseHookshotGate(gates[0], gates).ok).toBe(false);
    rig.dispose();
  });

  it('creates extreme Black Hole rig with accretion disk and debris absorption burst', () => {
    const bh = createBlackHoleRig(10, [0, 0, 0]);
    expect(bh.group.name).toBe('COLLAPSED_BLACK_HOLE');
    bh.absorbDebrisBurst(new THREE.Vector3(25, 0, 10), 0xff5522);
    bh.update(1.5, 0.03);
    bh.dispose();
  });
});
