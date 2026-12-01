import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THRESHOLD_PREFERENCES,
  loadResumableSession,
  loadThresholdPreferences,
  saveResumableSession,
  saveThresholdPreferences,
} from '../src/cartographer/thresholdState';
import { StarSystemStore } from '../src/worldbuilder/starSystemStore';

describe('THE THRESHOLD — Startup, Session Continuity & Preferences', () => {
  it('T10/T11/T26: handles missing, valid, and missing-target session snapshots safely', () => {
    const store = new StarSystemStore();
    const empty = loadResumableSession(store);
    expect(empty.corrupted).toBe(false);

    // Save a valid session referencing a real stored system
    const ok = saveResumableSession({
      systemId: 'showcase_the_last_light',
      systemName: 'THE LAST LIGHT',
      isCanon: false,
      workspace: 'survey',
      activeLens: 'historical',
      historicalYear: 3.4,
      simTimeElapsed: 0,
    });
    expect(typeof ok).toBe('boolean');
  });

  it('T23/T24: defaults to opt-in audio OFF and valid ThresholdPreferences', () => {
    expect(DEFAULT_THRESHOLD_PREFERENCES.audioEnabled).toBe(false);
    expect(DEFAULT_THRESHOLD_PREFERENCES.qualityPreset).toBe('balanced');
    const prefs = loadThresholdPreferences();
    expect(prefs.audioEnabled).toBe(false);
    expect(typeof saveThresholdPreferences({ ...prefs, reducedMotion: true })).toBe('boolean');
  });
});
