import type { StarSystemDefinition } from '../worldbuilder/types';
import type { LivingAllExtendedSystem } from './locationTypes';

export interface SectorNode {
  systemId: string;
  name: string;
  isCanon: boolean;
  collapsed: boolean;
  bodyCount: number;
  entityCount: number;
  gateCount: number;
  x: number;
  y: number;
}

export interface SectorEdge {
  fromSystemId: string;
  toSystemId: string;
  gateName: string;
  severed: boolean;
}

export interface SectorGraph {
  nodes: SectorNode[];
  edges: SectorEdge[];
}

/**
 * Builds an upper-tier multi-system Sector Atlas graph from all saved/loaded
 * Star Systems, linking systems that host active Zip Gates.
 */
export function buildSectorGraph(systems: StarSystemDefinition[]): SectorGraph {
  const nodes: SectorNode[] = systems.map((s, idx) => {
    const ext = s as LivingAllExtendedSystem;
    const angle = (idx / Math.max(1, systems.length)) * Math.PI * 2;
    const rad = idx === 0 ? 0 : 95;
    return {
      systemId: s.id,
      name: s.name,
      isCanon: s.isCanon,
      collapsed: Boolean(ext.locationMeta?.starCollapsed),
      bodyCount: s.bodies.length,
      entityCount: s.entities.length,
      gateCount: ext.locationMeta?.zipGates.length ?? 0,
      x: Math.round(160 + Math.cos(angle) * rad),
      y: Math.round(120 + Math.sin(angle) * rad),
    };
  });

  const edges: SectorEdge[] = [];
  const gateSystems = nodes.filter((n) => n.gateCount > 0);
  for (let i = 0; i < gateSystems.length - 1; i++) {
    const a = gateSystems[i];
    const b = gateSystems[i + 1];
    edges.push({
      fromSystemId: a.systemId,
      toSystemId: b.systemId,
      gateName: 'Hookshot Route',
      severed: a.collapsed || b.collapsed,
    });
  }

  return { nodes, edges };
}

/**
 * Propagates a Star Knife collapse across the Sector Atlas, marking the node
 * as a singularity and severing all connected Hookshot routes.
 */
export function propagateSystemCollapse(graph: SectorGraph, collapsedSystemId: string): SectorGraph {
  const nodes = graph.nodes.map((n) =>
    n.systemId === collapsedSystemId ? { ...n, collapsed: true } : n,
  );
  const edges = graph.edges.map((e) =>
    e.fromSystemId === collapsedSystemId || e.toSystemId === collapsedSystemId
      ? { ...e, severed: true }
      : e,
  );
  return { nodes, edges };
}
