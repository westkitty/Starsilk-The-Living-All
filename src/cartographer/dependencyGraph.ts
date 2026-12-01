import type { StarSystemDefinition } from '../worldbuilder/types';
import type { ExplicitRouteRecord } from '../livingAll/sectorAtlas';
import type { FieldbookEntry } from './fieldbook';
import type { StarsilkProduction } from '../livingAll/productionDirector';
import type { LivingAllExtendedSystem } from '../livingAll/locationTypes';

export interface DependencyImpactItem {
  category: 'child_body' | 'child_entity' | 'bookmark' | 'event' | 'route' | 'gate' | 'fieldbook' | 'production_shot' | 'external_consumer';
  id: string;
  label: string;
  severity: 'direct' | 'indirect' | 'unknown_external';
}

export interface EntityImpactReport {
  targetId: string;
  directCount: number;
  indirectCount: number;
  unknownExternalCount: number;
  items: DependencyImpactItem[];
}

/**
 * C07 — Spatial Dependency Intelligence: derived read-only impact previewer.
 * Never mutates source records and labels uninspected external repositories
 * as unknown dependencies.
 */
export function previewEntityImpact(
  sys: StarSystemDefinition,
  targetId: string,
  routes: ExplicitRouteRecord[] = [],
  fieldbookEntries: FieldbookEntry[] = [],
  productions: StarsilkProduction[] = [],
): EntityImpactReport {
  const items: DependencyImpactItem[] = [];

  for (const b of sys.bodies) {
    if (b.orbit.parentId === targetId) {
      items.push({ category: 'child_body', id: b.id, label: b.name, severity: 'direct' });
    }
  }

  for (const e of sys.entities) {
    if (e.parentId === targetId) {
      items.push({ category: 'child_entity', id: e.id, label: e.name, severity: 'direct' });
    }
  }

  for (const bm of sys.bookmarks) {
    if (bm.anchorId === targetId || bm.aimId === targetId) {
      items.push({ category: 'bookmark', id: bm.id, label: bm.name, severity: 'direct' });
    }
  }

  for (const ev of sys.events) {
    if (ev.targetId === targetId) {
      items.push({ category: 'event', id: ev.id, label: `${ev.type} @ ${ev.triggerTimeSec}s`, severity: 'direct' });
    }
  }

  const ext = sys as LivingAllExtendedSystem;
  for (const g of ext.locationMeta?.zipGates || []) {
    if (g.parentId === targetId || g.id === targetId || g.linkedGateId === targetId) {
      items.push({ category: 'gate', id: g.id, label: g.name, severity: 'direct' });
    }
  }

  for (const r of routes) {
    if (r.fromSystemId === targetId || r.toSystemId === targetId || r.fromGateId === targetId || r.toGateId === targetId) {
      items.push({ category: 'route', id: r.id, label: r.label, severity: 'indirect' });
    }
  }

  for (const fb of fieldbookEntries) {
    if (fb.systemId === targetId || fb.selectedEntityId === targetId) {
      items.push({ category: 'fieldbook', id: fb.id, label: fb.title, severity: 'indirect' });
    }
  }

  for (const prod of productions) {
    for (const sh of prod.shots) {
      if (sh.locationId === targetId) {
        items.push({ category: 'production_shot', id: sh.id, label: `${prod.title}: ${sh.title}`, severity: 'indirect' });
      }
    }
  }

  // External consumer repos are not live-mounted; report honestly as unknown external
  items.push({
    category: 'external_consumer',
    id: 'ext_starsilk_consumers',
    label: 'External Starsilk consumer repositories (Dossier / Palimpsest / Orbital Tomb)',
    severity: 'unknown_external',
  });

  return {
    targetId,
    directCount: items.filter((i) => i.severity === 'direct').length,
    indirectCount: items.filter((i) => i.severity === 'indirect').length,
    unknownExternalCount: items.filter((i) => i.severity === 'unknown_external').length,
    items,
  };
}
