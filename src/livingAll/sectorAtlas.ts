import type { StarSystemDefinition } from '../worldbuilder/types';
import type { LivingAllExtendedSystem } from './locationTypes';
import type { EvidenceStatus } from '../cartographer/spatialCore';

export interface SectorNode {
  systemId: string;
  name: string;
  isCanon: boolean;
  collapsed: boolean;
  bodyCount: number;
  entityCount: number;
  gateCount: number;
  /** Schematic layout coordinate (explicitly not physical galactic coordinates). */
  x: number;
  y: number;
  schematicOnly: true;
  positionKnown: boolean;
}

export type RouteStatus = 'confirmed' | 'draft' | 'severed' | 'unknown';

export interface ExplicitRouteRecord {
  id: string;
  fromSystemId: string;
  toSystemId: string;
  fromGateId?: string;
  toGateId?: string;
  label: string;
  directional: boolean;
  status: RouteStatus;
  evidenceStatus: EvidenceStatus;
  temporalStartYear?: number;
  temporalEndYear?: number;
  sourceRef?: string;
}

export interface SectorEdge {
  id: string;
  fromSystemId: string;
  toSystemId: string;
  gateName: string;
  severed: boolean;
  status: RouteStatus;
  evidenceStatus: EvidenceStatus;
  directional: boolean;
}

export interface SectorGraph {
  nodes: SectorNode[];
  edges: SectorEdge[];
}

/**
 * Builds an upper-tier multi-system Sector Atlas graph from all saved/loaded
 * Star Systems and EXPLICIT route records only (Risk 5.2 fix: never fabricates
 * confirmed routes merely because two systems contain Zip Gates).
 */
export function buildSectorGraph(
  systems: StarSystemDefinition[],
  explicitRoutes: ExplicitRouteRecord[] = [],
): SectorGraph {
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
      schematicOnly: true,
      positionKnown: false,
    };
  });

  const nodeById = new Map(nodes.map((n) => [n.systemId, n]));
  const edges: SectorEdge[] = [];

  for (const route of explicitRoutes) {
    const fromNode = nodeById.get(route.fromSystemId);
    const toNode = nodeById.get(route.toSystemId);
    if (!fromNode || !toNode) continue;

    const isSevered = route.status === 'severed' || fromNode.collapsed || toNode.collapsed;
    edges.push({
      id: route.id,
      fromSystemId: route.fromSystemId,
      toSystemId: route.toSystemId,
      gateName: route.label,
      severed: isSevered,
      status: isSevered ? 'severed' : route.status,
      evidenceStatus: route.evidenceStatus,
      directional: route.directional,
    });
  }

  return { nodes, edges };
}

export function validateExplicitRoute(
  route: ExplicitRouteRecord,
  systems: StarSystemDefinition[],
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!route.id) errors.push('Route missing id.');
  if (route.fromSystemId === route.toSystemId) errors.push('Route cannot loop to the same system.');
  const fromSys = systems.find((s) => s.id === route.fromSystemId);
  const toSys = systems.find((s) => s.id === route.toSystemId);
  if (!fromSys) errors.push(`Unknown fromSystemId: ${route.fromSystemId}`);
  if (!toSys) errors.push(`Unknown toSystemId: ${route.toSystemId}`);

  if (route.fromGateId && fromSys) {
    const gates = (fromSys as LivingAllExtendedSystem).locationMeta?.zipGates || [];
    if (!gates.some((g) => g.id === route.fromGateId)) {
      errors.push(`Gate ${route.fromGateId} not found in ${fromSys.name}`);
    }
  }
  if (route.toGateId && toSys) {
    const gates = (toSys as LivingAllExtendedSystem).locationMeta?.zipGates || [];
    if (!gates.some((g) => g.id === route.toGateId)) {
      errors.push(`Gate ${route.toGateId} not found in ${toSys.name}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Propagates a Star Knife collapse across the Sector Atlas, marking the node
 * as a singularity and severing all connected explicit routes.
 */
export function propagateSystemCollapse(graph: SectorGraph, collapsedSystemId: string): SectorGraph {
  const nodes = graph.nodes.map((n) =>
    n.systemId === collapsedSystemId ? { ...n, collapsed: true } : n,
  );
  const edges = graph.edges.map((e) =>
    e.fromSystemId === collapsedSystemId || e.toSystemId === collapsedSystemId
      ? { ...e, severed: true, status: 'severed' as const }
      : e,
  );
  return { nodes, edges };
}
