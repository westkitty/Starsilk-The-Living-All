import type { StarSystemDefinition } from '../worldbuilder/types';
import { validateStarSystem } from '../worldbuilder/starSystemSchema';
import { buildSpatialHierarchy, type CanonStatus, type SpatialContextNode } from './spatialCore';
import type { ExplicitRouteRecord } from '../livingAll/sectorAtlas';
import type { FieldbookEntry } from './fieldbook';
import type { StarsilkProduction } from '../livingAll/productionDirector';

export interface SpatialInterchangePackage {
  schema: 'starsilk-spatial-interchange/1';
  exportedAt: string;
  sourceApp: 'Starsilk: The Living All — Cartographer Edition';
  canonStatus: CanonStatus;
  system: StarSystemDefinition;
  hierarchy: SpatialContextNode[];
  routes: ExplicitRouteRecord[];
  fieldbookEntries: FieldbookEntry[];
  productionRefs: Array<{ id: string; title: string; shotCount: number }>;
}

/**
 * Shared Spatial Platform Interchange Contract (R25): produces a self-contained,
 * validated, backward-compatible package for other Starsilk projects.
 */
export function exportSpatialInterchange(
  sys: StarSystemDefinition,
  routes: ExplicitRouteRecord[] = [],
  fieldbookEntries: FieldbookEntry[] = [],
  productions: StarsilkProduction[] = [],
): SpatialInterchangePackage {
  return {
    schema: 'starsilk-spatial-interchange/1',
    exportedAt: new Date().toISOString(),
    sourceApp: 'Starsilk: The Living All — Cartographer Edition',
    canonStatus: sys.isCanon ? 'canon' : 'working',
    system: JSON.parse(JSON.stringify(sys)),
    hierarchy: buildSpatialHierarchy(sys),
    routes: routes.map((r) => ({ ...r })),
    fieldbookEntries: fieldbookEntries.map((f) => ({ ...f })),
    productionRefs: productions.map((p) => ({
      id: p.id,
      title: p.title,
      shotCount: p.shots.length,
    })),
  };
}

export function validateAndImportSpatialInterchange(raw: unknown): {
  ok: boolean;
  pkg?: SpatialInterchangePackage;
  errors: string[];
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['Interchange payload must be an object.'] };
  }
  const obj = raw as Partial<SpatialInterchangePackage>;
  if (obj.schema !== 'starsilk-spatial-interchange/1') {
    return { ok: false, errors: [`Unsupported interchange schema: ${String(obj.schema)}`] };
  }
  const sysRes = validateStarSystem(obj.system);
  if (!sysRes.valid) {
    return { ok: false, errors: sysRes.errors };
  }
  // Imported interchange systems always enter as non-canon working records
  const cloned: SpatialInterchangePackage = JSON.parse(JSON.stringify(obj));
  cloned.system.isCanon = false;
  cloned.canonStatus = 'working';
  return { ok: true, pkg: cloned, errors: [] };
}
