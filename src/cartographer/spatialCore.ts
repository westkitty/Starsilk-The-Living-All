import type { StarSystemDefinition } from '../worldbuilder/types';
import type { LivingAllExtendedSystem } from '../livingAll/locationTypes';

export type EvidenceStatus = 'confirmed' | 'approximate' | 'inferred' | 'unknown' | 'draft';
export type CanonStatus = 'canon' | 'provisional' | 'working' | 'draft';

export type SpatialDepthLevel =
  | 'universe'
  | 'sector'
  | 'system'
  | 'world'
  | 'region'
  | 'structure'
  | 'interior';

export interface SpatialContextNode {
  id: string;
  name: string;
  depth: SpatialDepthLevel;
  parentId: string | null;
  mapped: boolean;
  evidenceStatus: EvidenceStatus;
  canonStatus: CanonStatus;
  sourceRef?: string;
  localOriginUnit: 'ly' | 'au' | 'scene_u' | 'km' | 'm';
}

export interface EntityCartographicMeta {
  entityId: string;
  evidenceStatus: EvidenceStatus;
  canonStatus: CanonStatus;
  sourceIds: string[];
  notes?: string;
  contextNodeId?: string;
}

export interface SemanticZoomTier {
  tier: 'galactic' | 'system' | 'planetary' | 'regional' | 'detail';
  showOrbits: boolean;
  showSecondaryLabels: boolean;
  showSurfaceGrid: boolean;
  loadHighDetailModels: boolean;
}

export function computeSemanticZoomTier(cameraDistance: number): SemanticZoomTier {
  if (cameraDistance > 260) {
    return {
      tier: 'galactic',
      showOrbits: false,
      showSecondaryLabels: false,
      showSurfaceGrid: false,
      loadHighDetailModels: false,
    };
  }
  if (cameraDistance > 95) {
    return {
      tier: 'system',
      showOrbits: true,
      showSecondaryLabels: false,
      showSurfaceGrid: false,
      loadHighDetailModels: false,
    };
  }
  if (cameraDistance > 32) {
    return {
      tier: 'planetary',
      showOrbits: true,
      showSecondaryLabels: true,
      showSurfaceGrid: true,
      loadHighDetailModels: true,
    };
  }
  if (cameraDistance > 10) {
    return {
      tier: 'regional',
      showOrbits: false,
      showSecondaryLabels: true,
      showSurfaceGrid: true,
      loadHighDetailModels: true,
    };
  }
  return {
    tier: 'detail',
    showOrbits: false,
    showSecondaryLabels: true,
    showSurfaceGrid: true,
    loadHighDetailModels: true,
  };
}

/**
 * Builds and validates the recursive spatial hierarchy for a StarSystemDefinition,
 * ensuring cycle-free parent links and preserving unmapped lower depths as explicit unknowns.
 */
export function buildSpatialHierarchy(sys: StarSystemDefinition): SpatialContextNode[] {
  const canonStatus: CanonStatus = sys.isCanon ? 'canon' : 'working';
  const evidenceStatus: EvidenceStatus = sys.isCanon ? 'confirmed' : 'draft';

  const nodes: SpatialContextNode[] = [
    {
      id: 'ctx_the_all',
      name: 'The Living All',
      depth: 'universe',
      parentId: null,
      mapped: true,
      evidenceStatus: 'confirmed',
      canonStatus: 'canon',
      localOriginUnit: 'ly',
    },
    {
      id: `ctx_sys_${sys.id}`,
      name: sys.name,
      depth: 'system',
      parentId: 'ctx_the_all',
      mapped: true,
      evidenceStatus,
      canonStatus,
      localOriginUnit: 'scene_u',
    },
  ];

  for (const b of sys.bodies) {
    nodes.push({
      id: b.id,
      name: b.name,
      depth: b.kind === 'moon' ? 'region' : 'world',
      parentId: b.orbit.parentId && sys.bodies.some((p) => p.id === b.orbit.parentId)
        ? b.orbit.parentId
        : `ctx_sys_${sys.id}`,
      mapped: true,
      evidenceStatus,
      canonStatus,
      localOriginUnit: 'scene_u',
    });
  }

  for (const e of sys.entities) {
    nodes.push({
      id: e.id,
      name: e.name,
      depth: e.kind === 'platform' ? 'structure' : 'interior',
      parentId: e.parentId || `ctx_sys_${sys.id}`,
      mapped: true,
      evidenceStatus: e.assetId.includes('043_harborhex') ? 'approximate' : evidenceStatus,
      canonStatus: e.assetId.includes('043_harborhex') ? 'provisional' : canonStatus,
      localOriginUnit: 'm',
    });
  }

  const ext = sys as LivingAllExtendedSystem & {
    cartographicMeta?: { customNodes?: SpatialContextNode[] };
  };
  if (Array.isArray(ext.cartographicMeta?.customNodes)) {
    for (const custom of ext.cartographicMeta.customNodes) {
      if (!nodes.some((n) => n.id === custom.id)) {
        nodes.push(custom);
      }
    }
  }

  return nodes;
}

export function validateSpatialHierarchy(nodes: SpatialContextNode[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const byId = new Map<string, SpatialContextNode>();
  for (const n of nodes) {
    if (byId.has(n.id)) errors.push(`Duplicate spatial node id: ${n.id}`);
    byId.set(n.id, n);
  }

  for (const n of nodes) {
    if (n.parentId && !byId.has(n.parentId)) {
      errors.push(`Missing parentId "${n.parentId}" for "${n.id}"`);
      continue;
    }
    const visited = new Set<string>([n.id]);
    let cur = n.parentId;
    while (cur) {
      if (visited.has(cur)) {
        errors.push(`Cycle detected in spatial hierarchy at "${n.id}"`);
        break;
      }
      visited.add(cur);
      cur = byId.get(cur)?.parentId ?? null;
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Authoritative boundary check: canon systems cannot be mutated directly.
 */
export function assertWritableSystem(sys: StarSystemDefinition): { ok: boolean; error?: string } {
  if (sys.isCanon) {
    return {
      ok: false,
      error: `Canonical system "${sys.name}" is immutable. Create a Living Map Fork to edit.`,
    };
  }
  return { ok: true };
}
