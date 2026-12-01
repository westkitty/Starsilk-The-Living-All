import type { StarSystemDefinition } from '../worldbuilder/types';
import type { CanonStatus, EvidenceStatus } from './spatialCore';

export interface SpatialSearchQuery {
  text?: string;
  kinds?: string[];
  canonStatus?: CanonStatus;
  evidenceStatus?: EvidenceStatus;
  withinRadiusFromOrigin?: number;
  yearMin?: number;
  yearMax?: number;
}

export interface SpatialSearchMatch {
  id: string;
  name: string;
  category: 'star' | 'body' | 'entity' | 'event';
  systemId: string;
  position?: [number, number, number];
  canonStatus: CanonStatus;
  evidenceStatus: EvidenceStatus;
}

/**
 * Deterministic local spatial, temporal, and provenance search (R20).
 * Operates completely offline without any external AI service.
 */
export function querySpatialRecords(
  sys: StarSystemDefinition,
  query: SpatialSearchQuery,
): SpatialSearchMatch[] {
  const needle = (query.text || '').trim().toLowerCase();
  const kindSet = query.kinds && query.kinds.length > 0 ? new Set(query.kinds) : null;
  const sysCanon: CanonStatus = sys.isCanon ? 'canon' : 'working';
  const sysEvidence: EvidenceStatus = sys.isCanon ? 'confirmed' : 'draft';

  const matches: SpatialSearchMatch[] = [];

  for (const s of sys.stars) {
    if (kindSet && !kindSet.has('star')) continue;
    if (needle && !s.name.toLowerCase().includes(needle) && !s.spectralClass.toLowerCase().includes(needle)) continue;
    if (query.withinRadiusFromOrigin !== undefined && Math.hypot(...s.position) > query.withinRadiusFromOrigin) continue;
    if (query.canonStatus && query.canonStatus !== sysCanon) continue;
    if (query.evidenceStatus && query.evidenceStatus !== sysEvidence) continue;
    matches.push({
      id: s.id,
      name: s.name,
      category: 'star',
      systemId: sys.id,
      position: s.position,
      canonStatus: sysCanon,
      evidenceStatus: sysEvidence,
    });
  }

  for (const b of sys.bodies) {
    if (kindSet && !kindSet.has(b.kind) && !kindSet.has('body')) continue;
    if (needle && !b.name.toLowerCase().includes(needle) && !b.planetType.toLowerCase().includes(needle)) continue;
    if (query.withinRadiusFromOrigin !== undefined && b.orbit.semiMajorAxis > query.withinRadiusFromOrigin) continue;
    if (query.canonStatus && query.canonStatus !== sysCanon) continue;
    if (query.evidenceStatus && query.evidenceStatus !== sysEvidence) continue;
    matches.push({
      id: b.id,
      name: b.name,
      category: 'body',
      systemId: sys.id,
      canonStatus: sysCanon,
      evidenceStatus: sysEvidence,
    });
  }

  for (const e of sys.entities) {
    const entCanon: CanonStatus = e.assetId.includes('043_harborhex') ? 'provisional' : sysCanon;
    const entEvidence: EvidenceStatus = e.assetId.includes('043_harborhex') ? 'approximate' : sysEvidence;
    if (kindSet && !kindSet.has(e.kind) && !kindSet.has('entity')) continue;
    if (needle && !e.name.toLowerCase().includes(needle) && !e.assetId.toLowerCase().includes(needle)) continue;
    if (query.withinRadiusFromOrigin !== undefined && e.coordFrame === 'world') {
      if (Math.hypot(...e.position) > query.withinRadiusFromOrigin) continue;
    }
    if (query.canonStatus && query.canonStatus !== entCanon) continue;
    if (query.evidenceStatus && query.evidenceStatus !== entEvidence) continue;
    matches.push({
      id: e.id,
      name: e.name,
      category: 'entity',
      systemId: sys.id,
      position: e.position,
      canonStatus: entCanon,
      evidenceStatus: entEvidence,
    });
  }

  for (const ev of sys.events) {
    if (kindSet && !kindSet.has('event')) continue;
    if (needle && !ev.type.toLowerCase().includes(needle) && !ev.targetId.toLowerCase().includes(needle)) continue;
    if (query.yearMin !== undefined && ev.triggerTimeSec < query.yearMin) continue;
    if (query.yearMax !== undefined && ev.triggerTimeSec > query.yearMax) continue;
    matches.push({
      id: ev.id,
      name: `${ev.type} @ ${ev.triggerTimeSec}s`,
      category: 'event',
      systemId: sys.id,
      canonStatus: sysCanon,
      evidenceStatus: sysEvidence,
    });
  }

  return matches;
}
