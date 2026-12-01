import { describe, expect, it } from 'vitest';
import { OrbitalConstructionEngine } from '../src/sim/engine';
import {
  DiscoveryLedger,
  ObservatoryMilestoneTracker,
  resolveObservatoryIntercept,
} from '../src/cartographer/observatoryIntercepts';

describe('Forbidden Observatory — Progressive Intercepts, Discovery Ledger & Escalation Milestones', () => {
  it('resolves 3-layer intercepts with experiential scale for canonical bodies, Drakken, spacecraft, and segments', () => {
    const prime = resolveObservatoryIntercept('body', 'fallenstar_prime');
    expect(prime.layers).toHaveLength(3);
    expect(prime.scaleComparison.ratioText).toContain('68,000');

    const ringthroat = resolveObservatoryIntercept('drakken', '029_ringthroat');
    expect(ringthroat.designation).toContain('RINGTHROAT');
    expect(ringthroat.layers[1].implicationQuestion).toBeTruthy();

    const seg = resolveObservatoryIntercept('segment', 'seg_0');
    expect(seg.designation).toContain('BLOOD RING');

    const fallback = resolveObservatoryIntercept('drakken', '017_ashveil');
    expect(fallback.layers).toHaveLength(3);
    expect(fallback.designation).toContain('ASHVEIL');
  });

  it('tracks max decrypted layer in DiscoveryLedger without downgrading', () => {
    const ledger = new DiscoveryLedger();
    ledger.recordInspection('029_ringthroat', 1);
    expect(ledger.getMaxLayer('029_ringthroat')).toBe(1);

    ledger.recordInspection('029_ringthroat', 3);
    expect(ledger.getMaxLayer('029_ringthroat')).toBe(3);

    ledger.recordInspection('029_ringthroat', 2);
    expect(ledger.getMaxLayer('029_ringthroat')).toBe(3);
    expect(ledger.getStats().fullyDecryptedCount).toBeGreaterThanOrEqual(1);
  });

  it('ObservatoryMilestoneTracker emits canonical escalation milestones once per run and resets cleanly', () => {
    const engine = new OrbitalConstructionEngine('standard', 303);
    const tracker = new ObservatoryMilestoneTracker();

    // At t = 0, no milestone yet
    expect(tracker.evaluate(engine)).toBeNull();

    // Advance past t = 1s -> stillness
    engine.step(1.0);
    const m1 = tracker.evaluate(engine);
    expect(m1?.id).toBe('stillness');
    expect(tracker.evaluate(engine)).toBeNull(); // no duplicate

    // Advance past t = 20s -> first_contact
    for (let i = 0; i < 40; i++) engine.step(0.5);
    const m2 = tracker.evaluate(engine);
    expect(m2?.id).toBe('first_contact');

    // Reset allows clean replay
    tracker.reset();
    engine.reset('standard', 303);
    engine.step(1.0);
    expect(tracker.evaluate(engine)?.id).toBe('stillness');
  });
});
