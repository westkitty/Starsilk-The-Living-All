import type { StarSystemStore } from '../worldbuilder/starSystemStore';
import type { SpatialLensId, WorkspaceModeId } from './commandRegistry';
import type { QualityPresetId } from './renderGovernor';

export type ThresholdAppState =
  | 'BOOT'
  | 'MENU_ACTIVE'
  | 'DESTINATION_LOADING'
  | 'WORKSPACE_ACTIVE'
  | 'RETURNING_TO_MENU'
  | 'RECOVERY';

export interface ThresholdSessionSnapshot {
  schema: 'starsilk-threshold-session/1';
  systemId: string;
  systemName: string;
  isCanon: boolean;
  workspace: WorkspaceModeId;
  activeLens: SpatialLensId;
  historicalYear: number;
  simTimeElapsed: number;
  savedAt: string;
}

export interface ThresholdSessionLoadResult {
  session: ThresholdSessionSnapshot | null;
  corrupted: boolean;
  missingTarget: boolean;
}

export interface ThresholdPreferences {
  qualityPreset: QualityPresetId;
  backgroundAnimation: boolean;
  reducedMotion: boolean;
  leftHanded: boolean;
  uiScale: 'compact' | 'standard' | 'large';
  audioEnabled: boolean;
}

const SESSION_KEY = 'starsilk_threshold_session_v1';
const PREFS_KEY = 'starsilk_threshold_prefs_v1';

export const DEFAULT_THRESHOLD_PREFERENCES: ThresholdPreferences = {
  qualityPreset: 'balanced',
  backgroundAnimation: true,
  reducedMotion: false,
  leftHanded: false,
  uiScale: 'standard',
  audioEnabled: false,
};

export function loadThresholdPreferences(): ThresholdPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_THRESHOLD_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<ThresholdPreferences>;
    return {
      qualityPreset: parsed.qualityPreset === 'battery' || parsed.qualityPreset === 'high_fidelity' ? parsed.qualityPreset : 'balanced',
      backgroundAnimation: typeof parsed.backgroundAnimation === 'boolean' ? parsed.backgroundAnimation : true,
      reducedMotion: typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : false,
      leftHanded: typeof parsed.leftHanded === 'boolean' ? parsed.leftHanded : false,
      uiScale: parsed.uiScale === 'compact' || parsed.uiScale === 'large' ? parsed.uiScale : 'standard',
      audioEnabled: typeof parsed.audioEnabled === 'boolean' ? parsed.audioEnabled : false,
    };
  } catch {
    return { ...DEFAULT_THRESHOLD_PREFERENCES };
  }
}

export function saveThresholdPreferences(prefs: ThresholdPreferences): boolean {
  try {
    globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function saveResumableSession(snap: Omit<ThresholdSessionSnapshot, 'schema' | 'savedAt'>): boolean {
  try {
    const full: ThresholdSessionSnapshot = {
      ...snap,
      schema: 'starsilk-threshold-session/1',
      savedAt: new Date().toISOString(),
    };
    globalThis.localStorage?.setItem(SESSION_KEY, JSON.stringify(full));
    return true;
  } catch {
    return false;
  }
}

export function loadResumableSession(store: StarSystemStore): ThresholdSessionLoadResult {
  try {
    const raw = globalThis.localStorage?.getItem(SESSION_KEY);
    if (!raw) return { session: null, corrupted: false, missingTarget: false };
    const parsed = JSON.parse(raw) as Partial<ThresholdSessionSnapshot>;
    if (
      !parsed ||
      parsed.schema !== 'starsilk-threshold-session/1' ||
      typeof parsed.systemId !== 'string' ||
      !parsed.systemId
    ) {
      return { session: null, corrupted: true, missingTarget: false };
    }
    const target = store.get(parsed.systemId);
    if (!target) {
      return { session: null, corrupted: false, missingTarget: true };
    }
    return {
      session: {
        schema: 'starsilk-threshold-session/1',
        systemId: target.id,
        systemName: target.name,
        isCanon: target.isCanon,
        workspace: parsed.workspace || 'survey',
        activeLens: parsed.activeLens || 'geographic',
        historicalYear: typeof parsed.historicalYear === 'number' ? parsed.historicalYear : 3.0,
        simTimeElapsed: typeof parsed.simTimeElapsed === 'number' ? parsed.simTimeElapsed : 0,
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : target.updatedAt,
      },
      corrupted: false,
      missingTarget: false,
    };
  } catch {
    return { session: null, corrupted: true, missingTarget: false };
  }
}
