import type { StarSystemDefinition } from '../worldbuilder/types';
import { computeCausalDiff } from '../livingAll/orbitalAnalytics';
import type { CanonStatus, EvidenceStatus } from './spatialCore';

export interface HistoricalSnapshotRecord {
  id: string;
  eraLabel: string;
  year: number;
  summary: string;
  sourceRef: string;
  evidenceStatus: EvidenceStatus;
  entityOverrides: Record<string, { present: boolean; scarLevel?: number; note?: string }>;
}

export interface TerritorialVolume {
  id: string;
  name: string;
  parentBodyId: string;
  center: [number, number, number];
  radius: number;
  startYear: number;
  endYear?: number;
  evidenceStatus: EvidenceStatus;
  canonStatus: CanonStatus;
  colorHex: string;
}

export interface KnowledgeGraphEdge {
  id: string;
  fromId: string;
  toId: string;
  relation: 'orbits' | 'extrudes_for' | 'feeds_gas' | 'documented_in' | 'governs';
  sourceId: string;
  evidenceStatus: EvidenceStatus;
}

export interface HistoricalComparisonResult {
  fromLabel: string;
  toLabel: string;
  addedIds: string[];
  removedIds: string[];
  changedIds: string[];
  unresolvedIds: string[];
  causalSummary: string;
}

export const CANON_FALLENSTAR_ERAS: HistoricalSnapshotRecord[] = [
  {
    id: 'era_pre_eclipse',
    eraLabel: 'Year 3 — Pre-Arrival Survey',
    year: 3.0,
    summary: 'Unfallen Star intact; zero Drakken in system; Fallenstar Prime biosphere 100% surviving.',
    sourceRef: 'Starsilk Bible / Fallenstar Prime Baseline',
    evidenceStatus: 'confirmed',
    entityOverrides: {},
  },
  {
    id: 'era_recon_wave',
    eraLabel: 'Year 3 — Group 1 Reconnaissance',
    year: 3.1,
    summary: '005 Tremorhound, 007 Quarrymind, 032 Lyriboris, 033 Helionth inbound from deep space.',
    sourceRef: 'Force Composition Group 1',
    evidenceStatus: 'confirmed',
    entityOverrides: {},
  },
  {
    id: 'era_blood_ring_closure',
    eraLabel: 'Year 3 — 72-Seam Blood Ring Closure',
    year: 3.4,
    summary: '029 Ringthroat anchors on Gorevault; 72 C.R.O.W.N. seams weld shut; ~0.5% biosphere surviving.',
    sourceRef: 'Blood Ring Construction Telemetry',
    evidenceStatus: 'confirmed',
    entityOverrides: {},
  },
];

/**
 * Evaluates a non-destructive historical comparison between two StarSystemDefinitions (R07).
 */
export function compareHistoricalStates(
  before: StarSystemDefinition,
  after: StarSystemDefinition,
  fromLabel = before.name,
  toLabel = after.name,
): HistoricalComparisonResult {
  const beforeIds = new Set([
    ...before.stars.map((s) => s.id),
    ...before.bodies.map((b) => b.id),
    ...before.entities.map((e) => e.id),
  ]);
  const afterIds = new Set([
    ...after.stars.map((s) => s.id),
    ...after.bodies.map((b) => b.id),
    ...after.entities.map((e) => e.id),
  ]);

  const addedIds = Array.from(afterIds).filter((id) => !beforeIds.has(id));
  const removedIds = Array.from(beforeIds).filter((id) => !afterIds.has(id));
  const changedIds: string[] = [];
  const unresolvedIds: string[] = [];

  for (const bAfter of after.bodies) {
    const bBefore = before.bodies.find((b) => b.id === bAfter.id);
    if (bBefore && (bBefore.scarLevel !== bAfter.scarLevel || bBefore.planetType !== bAfter.planetType)) {
      changedIds.push(bAfter.id);
    }
  }

  for (const eAfter of after.entities) {
    const eBefore = before.entities.find((e) => e.id === eAfter.id);
    if (
      eBefore &&
      (eBefore.position.some((v, idx) => Math.abs(v - eAfter.position[idx]) > 1e-4) ||
        eBefore.scale !== eAfter.scale ||
        eBefore.assetId !== eAfter.assetId)
    ) {
      changedIds.push(eAfter.id);
    }
    if (eAfter.assetId.includes('043_harborhex')) {
      unresolvedIds.push(eAfter.id);
    }
  }

  const causal = computeCausalDiff(before, after);
  return {
    fromLabel,
    toLabel,
    addedIds,
    removedIds,
    changedIds,
    unresolvedIds,
    causalSummary: causal.summary,
  };
}

export function isTerritoryVisibleAtYear(vol: TerritorialVolume, year: number): boolean {
  if (year < vol.startYear) return false;
  if (vol.endYear !== undefined && year > vol.endYear) return false;
  return true;
}

export function buildKnowledgeGraphEdges(sys: StarSystemDefinition): KnowledgeGraphEdge[] {
  const edges: KnowledgeGraphEdge[] = [];
  const starId = sys.stars[0]?.id;
  for (const b of sys.bodies) {
    edges.push({
      id: `kg_orb_${b.id}`,
      fromId: b.id,
      toId: b.orbit.parentId || starId || 'ctx_the_all',
      relation: 'orbits',
      sourceId: sys.isCanon ? 'Starsilk Canon Baseline' : 'Working Map Record',
      evidenceStatus: sys.isCanon ? 'confirmed' : 'draft',
    });
  }
  for (const e of sys.entities) {
    if (e.parentId) {
      edges.push({
        id: `kg_gov_${e.id}`,
        fromId: e.id,
        toId: e.parentId,
        relation: e.kind === 'drakken' ? 'extrudes_for' : 'governs',
        sourceId: e.assetId.includes('043_harborhex') ? 'Provisional Project Selection' : 'DRAXIS Registry',
        evidenceStatus: e.assetId.includes('043_harborhex') ? 'approximate' : 'confirmed',
      });
    }
  }
  return edges;
}
