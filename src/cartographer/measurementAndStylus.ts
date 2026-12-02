import type { StarSystemDefinition } from '../worldbuilder/types';

export type MeasurementScaleKind = 'physical' | 'compressed_visual' | 'schematic';

export interface SpatialMeasurement {
  id: string;
  label: string;
  kind: 'distance' | 'angle' | 'area' | 'volume' | 'orbital';
  value: number;
  unit: string;
  scaleKind: MeasurementScaleKind;
  points: [number, number, number][];
}

export interface StylusAnnotation {
  id: string;
  title: string;
  kind: 'point' | 'polyline' | 'polygon';
  inputSource: 'pen' | 'touch' | 'mouse';
  points: [number, number, number][];
  /** Per-point pen pressure (0..1) for pen-drawn polylines. */
  pressures?: number[];
  colorHex: string;
  note: string;
  createdAt: string;
}

export function measureDistance(
  a: [number, number, number],
  b: [number, number, number],
  scaleKind: MeasurementScaleKind = 'compressed_visual',
): SpatialMeasurement {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return {
    id: `meas_dist_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    label: 'Distance',
    kind: 'distance',
    value: Number(dist.toFixed(3)),
    unit: scaleKind === 'physical' ? 'km' : scaleKind === 'schematic' ? 'px' : 'scene_u',
    scaleKind,
    points: [[...a], [...b]],
  };
}

export function measureAngleDeg(
  a: [number, number, number],
  vertex: [number, number, number],
  c: [number, number, number],
  scaleKind: MeasurementScaleKind = 'compressed_visual',
): SpatialMeasurement {
  const v1 = [a[0] - vertex[0], a[1] - vertex[1], a[2] - vertex[2]];
  const v2 = [c[0] - vertex[0], c[1] - vertex[1], c[2] - vertex[2]];
  const m1 = Math.hypot(...v1) || 1;
  const m2 = Math.hypot(...v2) || 1;
  const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (m1 * m2)));
  const deg = (Math.acos(cos) * 180) / Math.PI;
  return {
    id: `meas_ang_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    label: 'Angle',
    kind: 'angle',
    value: Number(deg.toFixed(2)),
    unit: 'deg',
    scaleKind,
    points: [[...a], [...vertex], [...c]],
  };
}

export function measureSphereAreaAndVolume(
  radius: number,
  scaleKind: MeasurementScaleKind = 'compressed_visual',
): { area: SpatialMeasurement; volume: SpatialMeasurement } {
  const unitBase = scaleKind === 'physical' ? 'km' : 'scene_u';
  const areaVal = 4 * Math.PI * radius * radius;
  const volVal = (4 / 3) * Math.PI * radius * radius * radius;
  return {
    area: {
      id: `meas_area_${Date.now()}`,
      label: 'Surface Area',
      kind: 'area',
      value: Number(areaVal.toFixed(2)),
      unit: `${unitBase}^2`,
      scaleKind,
      points: [],
    },
    volume: {
      id: `meas_vol_${Date.now()}`,
      label: 'Volume',
      kind: 'volume',
      value: Number(volVal.toFixed(2)),
      unit: `${unitBase}^3`,
      scaleKind,
      points: [],
    },
  };
}

export function snapPositionToGrid(
  pos: [number, number, number],
  gridSize: number,
): [number, number, number] {
  if (gridSize <= 0) return [...pos];
  return [
    Math.round(pos[0] / gridSize) * gridSize,
    Math.round(pos[1] / gridSize) * gridSize,
    Math.round(pos[2] / gridSize) * gridSize,
  ];
}

/**
 * Deterministic selective regeneration (R13): regenerates unlocked bodies'
 * procedural seeds & surface parameters while preserving locked bodies and entities.
 */
export function regenerateUnlockedSystemComponents(
  sys: StarSystemDefinition,
  newSeed: number,
): { updated: StarSystemDefinition; regeneratedCount: number; preservedLockedCount: number } {
  if (sys.isCanon) {
    return { updated: sys, regeneratedCount: 0, preservedLockedCount: sys.bodies.length };
  }
  const clone: StarSystemDefinition = JSON.parse(JSON.stringify(sys));
  clone.seed = newSeed;
  let regeneratedCount = 0;
  let preservedLockedCount = 0;

  clone.bodies = clone.bodies.map((b, idx) => {
    if (b.locked) {
      preservedLockedCount += 1;
      return b;
    }
    regeneratedCount += 1;
    const derivedSeed = (newSeed + idx * 977) % 100000;
    const frac = ((derivedSeed % 100) / 100) * 0.4;
    return {
      ...b,
      seed: derivedSeed,
      cloudCoverage: Math.min(1, Math.max(0, Number((0.2 + frac).toFixed(2)))),
    };
  });

  return { updated: clone, regeneratedCount, preservedLockedCount };
}
