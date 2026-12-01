import type { CelestialBodyConfig, StarSystemDefinition } from '../worldbuilder/types';
import type { LivingAllExtendedSystem } from './locationTypes';

export type OrbitStabilityStatus = 'bound' | 'impact_risk' | 'escape';

export interface OsculatingOrbitReadout {
  semiMajorAxis: number;
  eccentricity: number;
  periapsis: number;
  apoapsis: number;
  periodSec: number;
  status: OrbitStabilityStatus;
}

/**
 * Computes live osculating orbital elements for a body around its parent star/planet.
 */
export function computeOsculatingOrbit(
  body: CelestialBodyConfig,
  parentRadius = 10,
): OsculatingOrbitReadout {
  const a = Number.isFinite(body.orbit.semiMajorAxis) && body.orbit.semiMajorAxis > 0 ? body.orbit.semiMajorAxis : 10;
  const e = Number.isFinite(body.orbit.eccentricity) ? Math.max(0, body.orbit.eccentricity) : 0;
  const periapsis = a * (1 - e);
  const apoapsis = e >= 1 ? Number.POSITIVE_INFINITY : a * (1 + e);
  const speed = Math.max(0.001, Math.abs(body.orbit.orbitalSpeed || 0.04));
  const periodSec = (Math.PI * 2) / speed;

  let status: OrbitStabilityStatus = 'bound';
  if (e >= 1) status = 'escape';
  else if (periapsis <= parentRadius + body.radius * 1.15) status = 'impact_risk';

  return {
    semiMajorAxis: Number(a.toFixed(2)),
    eccentricity: Number(e.toFixed(3)),
    periapsis: Number(periapsis.toFixed(2)),
    apoapsis: Number.isFinite(apoapsis) ? Number(apoapsis.toFixed(2)) : Number.POSITIVE_INFINITY,
    periodSec: Number(periodSec.toFixed(1)),
    status,
  };
}

export interface CausalDiffReport {
  baseName: string;
  forkName: string;
  bodiesDelta: number;
  entitiesDelta: number;
  avgScarDelta: number;
  collapseChanged: boolean;
  summary: string;
}

/**
 * Compares an edited/collapsed timeline branch against its parent branch.
 */
export function computeCausalDiff(
  base: StarSystemDefinition,
  fork: StarSystemDefinition,
): CausalDiffReport {
  const avgScar = (s: StarSystemDefinition) =>
    s.bodies.length === 0 ? 0 : s.bodies.reduce((acc, b) => acc + (b.scarLevel || 0), 0) / s.bodies.length;

  const bodiesDelta = fork.bodies.length - base.bodies.length;
  const entitiesDelta = fork.entities.length - base.entities.length;
  const avgScarDelta = Number((avgScar(fork) - avgScar(base)).toFixed(2));
  const baseCollapsed = Boolean((base as LivingAllExtendedSystem).locationMeta?.starCollapsed);
  const forkCollapsed = Boolean((fork as LivingAllExtendedSystem).locationMeta?.starCollapsed);
  const collapseChanged = baseCollapsed !== forkCollapsed;

  return {
    baseName: base.name,
    forkName: fork.name,
    bodiesDelta,
    entitiesDelta,
    avgScarDelta,
    collapseChanged,
    summary: `Bodies ${bodiesDelta >= 0 ? '+' : ''}${bodiesDelta} · Entities ${entitiesDelta >= 0 ? '+' : ''}${entitiesDelta} · Avg Scar ${avgScarDelta >= 0 ? '+' : ''}${avgScarDelta} · Collapse: ${forkCollapsed ? 'SINGULARITY' : 'INTACT'}`,
  };
}
