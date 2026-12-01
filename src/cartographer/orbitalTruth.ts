import type { OrbitalParams } from '../worldbuilder/types';

export type GeometryModelKind = 'physical' | 'illustrative' | 'schematic' | 'unknown';

export interface EvaluatedOrbitPoint {
  x: number;
  y: number;
  z: number;
  radius: number;
  trueAnomalyRad: number;
  modelKind: GeometryModelKind;
}

/**
 * C03 — Cartographic Truth Engine: shared Keplerian elliptical evaluation
 * r(θ) = a(1 - e²) / (1 + e cos θ) with orbital inclination, ensuring rendered
 * trajectories, moving bodies, and orbitalAnalytics agree mathematically.
 */
export function evaluateEllipticalOrbitPoint(
  orbit: OrbitalParams,
  simTimeSec: number,
  modelKind: GeometryModelKind = 'physical',
): EvaluatedOrbitPoint {
  const a = Math.max(0.001, orbit.semiMajorAxis);
  const e = Math.max(0, Math.min(0.95, orbit.eccentricity));
  const theta = orbit.phaseRad + simTimeSec * orbit.orbitalSpeed;
  const r = (a * (1 - e * e)) / (1 + e * Math.cos(theta));
  const inc = (orbit.inclinationDeg * Math.PI) / 180;

  const flatX = Math.cos(theta) * r;
  const flatZ = Math.sin(theta) * r;
  return {
    x: flatX,
    y: flatZ * Math.sin(inc),
    z: flatZ * Math.cos(inc),
    radius: r,
    trueAnomalyRad: theta,
    modelKind,
  };
}

export function sampleOrbitTrajectory(
  orbit: OrbitalParams,
  segments = 96,
): [number, number, number][] {
  const pts: [number, number, number][] = [];
  const a = Math.max(0.001, orbit.semiMajorAxis);
  const e = Math.max(0, Math.min(0.95, orbit.eccentricity));
  const inc = (orbit.inclinationDeg * Math.PI) / 180;

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(theta));
    const flatX = Math.cos(theta) * r;
    const flatZ = Math.sin(theta) * r;
    pts.push([flatX, flatZ * Math.sin(inc), flatZ * Math.cos(inc)]);
  }
  return pts;
}
