import { describe, expect, it } from 'vitest';
import {
  AdaptiveRenderGovernor,
  DOWNGRADE_SUSTAIN_MS,
  UPGRADE_BASE_BACKOFF_MS,
} from '../src/cartographer/renderGovernor';

function feed(gov: AdaptiveRenderGovernor, ms: number, count = 120): void {
  for (let i = 0; i < count; i++) gov.recordFrameMs(ms);
}

describe('Adaptive Render Governor (R33 runtime behaviour)', () => {
  it('reports real samples instead of defaults and ignores tab-switch stalls', () => {
    const gov = new AdaptiveRenderGovernor();
    expect(gov.getTelemetry().sampleCount).toBe(0);
    feed(gov, 25, 10);
    gov.recordFrameMs(5000);
    const t = gov.getTelemetry();
    expect(t.sampleCount).toBe(10);
    expect(t.medianFrameMs).toBe(25);
    expect(t.estimatedFps).toBe(40);
  });

  it('notifies subscribers on preset change', () => {
    const gov = new AdaptiveRenderGovernor();
    const seen: string[] = [];
    gov.subscribe((s) => seen.push(`${s.id}:${s.pixelRatioCap}:${s.bloomEnabled}`));
    gov.setPreset('battery');
    expect(seen).toEqual(['battery:1:false']);
  });

  it('steps down only after sustained over-budget frames', () => {
    const gov = new AdaptiveRenderGovernor();
    gov.setPreset('high_fidelity', { nowMs: 0 });
    feed(gov, 40);
    expect(gov.evaluateAdaptation(1000)).toBeNull();
    expect(gov.evaluateAdaptation(1000 + DOWNGRADE_SUSTAIN_MS - 1)).toBeNull();
    const d = gov.evaluateAdaptation(1000 + DOWNGRADE_SUSTAIN_MS);
    expect(d).toMatchObject({ from: 'high_fidelity', to: 'balanced', direction: 'down' });
    expect(gov.getPreset().id).toBe('balanced');
    expect(gov.getCeiling()).toBe('high_fidelity');
    // Samples reset after a change: no immediate second step.
    expect(gov.evaluateAdaptation(1000 + DOWNGRADE_SUSTAIN_MS + 10)).toBeNull();
  });

  it('a single spike does not trigger a downgrade', () => {
    const gov = new AdaptiveRenderGovernor();
    feed(gov, 16.7, 110);
    feed(gov, 120, 10);
    expect(gov.evaluateAdaptation(0)).toBeNull();
    expect(gov.evaluateAdaptation(DOWNGRADE_SUSTAIN_MS * 3)).toBeNull();
  });

  it('steps back up toward, but never above, the user ceiling, with backoff after a failed upgrade', () => {
    const gov = new AdaptiveRenderGovernor();
    gov.setPreset('balanced', { nowMs: 0 });
    feed(gov, 50);
    gov.evaluateAdaptation(0);
    const down = gov.evaluateAdaptation(DOWNGRADE_SUSTAIN_MS);
    expect(down?.to).toBe('battery');

    let t = DOWNGRADE_SUSTAIN_MS;
    feed(gov, 33.4);
    expect(gov.evaluateAdaptation(t + UPGRADE_BASE_BACKOFF_MS - 1)).toBeNull();
    t += UPGRADE_BASE_BACKOFF_MS;
    expect(gov.evaluateAdaptation(t)).toMatchObject({ to: 'balanced', direction: 'up' });

    // Upgrade fails quickly -> back down, and the next upgrade waits twice as long.
    feed(gov, 50);
    gov.evaluateAdaptation(t + 100);
    expect(gov.evaluateAdaptation(t + 100 + DOWNGRADE_SUSTAIN_MS)?.to).toBe('battery');
    t += 100 + DOWNGRADE_SUSTAIN_MS;
    feed(gov, 33.4);
    expect(gov.evaluateAdaptation(t + UPGRADE_BASE_BACKOFF_MS)).toBeNull();
    expect(gov.evaluateAdaptation(t + UPGRADE_BASE_BACKOFF_MS * 2)?.to).toBe('balanced');

    // At the ceiling: never upgrades past the user's choice.
    feed(gov, 8);
    expect(gov.evaluateAdaptation(t + UPGRADE_BASE_BACKOFF_MS * 20)).toBeNull();
    expect(gov.getPreset().id).toBe('balanced');
  });

  it('does nothing when auto-adapt is off or the context is lost', () => {
    const gov = new AdaptiveRenderGovernor();
    gov.setAutoAdapt(false);
    feed(gov, 80);
    gov.evaluateAdaptation(0);
    expect(gov.evaluateAdaptation(DOWNGRADE_SUSTAIN_MS * 2)).toBeNull();
    gov.setAutoAdapt(true);
    gov.markContextLost(true);
    expect(gov.getTelemetry().contextLost).toBe(true);
    expect(gov.getContextLossCount()).toBe(1);
    feed(gov, 80);
    expect(gov.evaluateAdaptation(DOWNGRADE_SUSTAIN_MS * 4)).toBeNull();
  });

  it('frame-limits Battery Saver to ~30 FPS on a 60Hz display', () => {
    const gov = new AdaptiveRenderGovernor();
    gov.setPreset('battery');
    let rendered = 0;
    for (let i = 0; i < 60; i++) if (gov.shouldRenderFrame(i * (1000 / 60))) rendered++;
    expect(rendered).toBe(30);
    gov.setPreset('balanced');
    rendered = 0;
    for (let i = 0; i < 60; i++) if (gov.shouldRenderFrame(1000 + i * (1000 / 60))) rendered++;
    expect(rendered).toBe(60);
  });
});
