import { describe, expect, it } from 'vitest';
import { OrbitalConstructionEngine } from '../src/sim/engine';
import {
  DrakkenStrainId,
  RINGTHROAT_ANCHOR_TIME,
  RINGTHROAT_ARRIVAL_START_TIME,
  SystemBodyId,
} from '../src/sim/forceComposition';

const EXPECTED_STRAIN_IDS: DrakkenStrainId[] = [
  '005_tremorhound',
  '007_quarrymind',
  '032_lyriboris',
  '033_helionth',
  '012_vortenbray',
  '003_fault_tongue',
  '009_cloudmaw',
  '031_nullthorn',
  '008_aerokarst',
  '001_magma_pleuron',
  '010_atmantid',
  '024_currenthalo',
  '043_harborhex',
  '044_gorevault',
  '029_ringthroat',
];

describe('Drakken Force Composition Simulation', () => {
  it('contains the exact 15 specified strains and marks 043 HARBORHEX provisional', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    const ids = engine.campaign.units.map((u) => u.id);
    expect(ids).toHaveLength(15);
    expect(new Set(ids)).toEqual(new Set(EXPECTED_STRAIN_IDS));

    const harbor = engine.campaign.units.find((u) => u.id === '043_harborhex')!;
    expect(harbor.catalogStatus).toBe('provisional');

    const others = engine.campaign.units.filter((u) => u.id !== '043_harborhex');
    expect(others.every((u) => u.catalogStatus === 'canon')).toBe(true);
    expect(engine.campaign.archivalNotes.unapprovedAlternative).toContain('086 GALE-LORD');
  });

  it('physically approaches Group 1 scouts from deep space without instant entry', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    const group1 = engine.campaign.units.filter((u) => u.arrivalGroup === 1);

    for (const u of group1) {
      const dist = Math.hypot(u.position.x, u.position.y, u.position.z);
      expect(dist).toBeGreaterThanOrEqual(300);
      expect(u.approachProgress).toBe(0);
    }

    // Step smoothly to t = 19.0s: all 4 Group 1 scouts are mid-approach
    for (let i = 0; i < 38; i++) {
      engine.step(0.5);
    }
    for (const u of group1) {
      expect(u.activityState).toBe('approaching_deep_space');
      expect(u.approachProgress).toBeGreaterThan(0);
      expect(u.approachProgress).toBeLessThan(1);
    }

    // By t = 40s, all 4 Group 1 scouts have completed physical transit
    for (let i = 0; i < 42; i++) {
      engine.step(0.5);
    }
    for (const u of group1) {
      expect(u.approachProgress).toBe(1);
      expect(u.activityState).toBe('active');
    }
  });

  it('orbits Fallenstar Prime around The Unfallen Star and keeps 031 NULLTHORN mobile', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    expect(engine.campaign.starName).toBe('The Unfallen Star');
    expect(engine.campaign.starPosition).toEqual({ x: 0, y: 0, z: 0 });
    const primeStart = { ...engine.campaign.bodies.fallenstar_prime.position };

    // Advance past Group 3 Nullthorn arrival (t = 90s)
    engine.step(92.0);
    const primeAfter = engine.campaign.bodies.fallenstar_prime.position;
    const primeOrbitMoved = Math.hypot(primeAfter.x - primeStart.x, primeAfter.z - primeStart.z);
    expect(primeOrbitMoved).toBeGreaterThan(30);

    const nullthornStart = engine.campaign.units.find((u) => u.id === '031_nullthorn')!;
    const posA = { ...nullthornStart.position };
    const seenTargets = new Set<SystemBodyId>([nullthornStart.targetBodyId]);
    let maxMovedDist = 0;

    for (let i = 0; i < 6; i++) {
      engine.step(8.0);
      const nt = engine.campaign.units.find((u) => u.id === '031_nullthorn')!;
      seenTargets.add(nt.targetBodyId);
      const d = Math.hypot(nt.position.x - posA.x, nt.position.y - posA.y, nt.position.z - posA.z);
      if (d > maxMovedDist) maxMovedDist = d;
    }

    const nullthornEnd = engine.campaign.units.find((u) => u.id === '031_nullthorn')!;
    expect(maxMovedDist).toBeGreaterThan(20);
    expect(seenTargets.size).toBeGreaterThanOrEqual(2);
    expect(nullthornEnd.wreckageArmorCount).toBeGreaterThan(0);

    const ringBodies = Object.values(engine.campaign.bodies).filter((b) => b.hasBloodRing);
    expect(ringBodies).toHaveLength(1);
    expect(ringBodies[0].id).toBe('fallenstar_prime');
  });

  it('runs concurrent multi-body Group 4 dependencies: Aerokarst -> Atmantid & Gorevault ~99.5% harvest', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    for (let i = 0; i < 220; i++) {
      engine.step(0.5);
    }

    const midActiveBodies = new Set(
      engine.campaign.units
        .filter((u) => u.activityState === 'active' || u.activityState === 'transferring' || u.activityState === 'transiting')
        .map((u) => u.targetBodyId),
    );
    expect(midActiveBodies.size).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < 260; i++) {
      engine.step(0.5);
    }

    const camp = engine.campaign;
    expect(camp.bodies.donor_gas_giant.atmosphericMassRatio).toBeLessThan(0.85);
    expect(camp.bodies.surviving_gas_giant.atmosphericMassRatio).toBeGreaterThanOrEqual(0.92);
    expect(camp.gasTransfer.cumulativeTransferred).toBeGreaterThan(0.1);
    expect(camp.bodies.fallenstar_prime.atmosphereConverted).toBeGreaterThan(0.2);
    expect(camp.bodies.fallenstar_prime.biosphereHarvestedRatio).toBeGreaterThan(0.5);
    expect(camp.bodies.fallenstar_prime.biosphereHarvestedRatio).toBeLessThanOrEqual(0.995);
  });

  it('preserves full campaign state across deterministic snapshot and restore', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    engine.step(30.0);
    const snap = engine.createSnapshot();
    const expectedGas = snap.campaign.gasTransfer.cumulativeTransferred;
    const expectedPos = { ...snap.campaign.units[7].position };

    engine.step(20.0);
    engine.applySnapshot(snap);

    expect(engine.campaign.gasTransfer.cumulativeTransferred).toBe(expectedGas);
    expect(engine.campaign.units[7].position).toEqual(expectedPos);
  });

  it('starts at t=0 with zero active Drakken, delays Ringthroat until arrival, and embeds planetary Drakken inside/onto planets', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    // At t = 0, ALL 15 Drakken (including 029_ringthroat) are staged in deep space
    expect(engine.campaign.units.every((u) => u.activityState === 'deep_space_staging')).toBe(true);
    expect(engine.campaign.units.every((u) => u.approachProgress === 0)).toBe(true);
    expect(engine.isRingthroatAnchored()).toBe(false);

    // Advance to Ringthroat mid-approach
    const midApproach = RINGTHROAT_ARRIVAL_START_TIME + 4.0;
    for (let i = 0; i < Math.floor(midApproach * 2); i++) {
      engine.step(0.5);
    }
    const rtMid = engine.campaign.units.find((u) => u.id === '029_ringthroat')!;
    expect(rtMid.activityState).toBe('approaching_deep_space');
    expect(rtMid.approachProgress).toBeGreaterThan(0);
    expect(rtMid.approachProgress).toBeLessThan(1);
    expect(engine.isRingthroatAnchored()).toBe(false);

    // Advance past RINGTHROAT_ANCHOR_TIME so all planetary Drakken are active
    for (let i = 0; i < 30; i++) {
      engine.step(0.5);
    }
    expect(engine.timeElapsed).toBeGreaterThanOrEqual(RINGTHROAT_ANCHOR_TIME);
    expect(engine.isRingthroatAnchored()).toBe(true);

    const planetaryIds: DrakkenStrainId[] = [
      '005_tremorhound',
      '007_quarrymind',
      '003_fault_tongue',
      '001_magma_pleuron',
      '012_vortenbray',
      '009_cloudmaw',
      '008_aerokarst',
      '010_atmantid',
      '024_currenthalo',
      '043_harborhex',
      '044_gorevault',
    ];
    for (const id of planetaryIds) {
      const unit = engine.campaign.units.find((u) => u.id === id)!;
      const body = engine.campaign.bodies[unit.targetBodyId];
      const dist = Math.hypot(
        unit.position.x - body.position.x,
        unit.position.y - body.position.y,
        unit.position.z - body.position.z,
      );
      expect(dist).toBeLessThanOrEqual(body.radius * 1.04);
    }
  });
});
