import { describe, expect, it } from 'vitest';
import { computeCausalDiff, computeOsculatingOrbit } from '../src/livingAll/orbitalAnalytics';
import { buildSectorGraph, propagateSystemCollapse } from '../src/livingAll/sectorAtlas';
import { DestructionLedger } from '../src/livingAll/soundAndLedger';
import { RENDER_PROFILES } from '../src/livingAll/renderProfiles';
import { buildShowcaseLocation } from '../src/livingAll/locationTemplates';
import { loadWorldbuilderEntity } from '../src/worldbuilder/entityFactory';

describe('Living All Ecosystem Toolkit Suite', () => {
  it('computes osculating orbital stability (bound, impact_risk, escape) and causal diffs', () => {
    const sys = buildShowcaseLocation('showcase_the_last_light');
    const body = sys.bodies[0];
    const bound = computeOsculatingOrbit(body, sys.stars[0].radius);
    expect(bound.status).toBe('bound');

    const risky = computeOsculatingOrbit({ ...body, orbit: { ...body.orbit, semiMajorAxis: 14, eccentricity: 0.5 } }, 12);
    expect(risky.status).toBe('impact_risk');

    const fork = JSON.parse(JSON.stringify(sys));
    fork.locationMeta.starCollapsed = true;
    fork.bodies[0].scarLevel = 1;
    const diff = computeCausalDiff(sys, fork);
    expect(diff.collapseChanged).toBe(true);
    expect(diff.avgScarDelta).toBe(0.5);
  });

  it('builds Sector Atlas graph only from explicit routes (never implicit gate adjacency) and propagates collapse', () => {
    const s1 = buildShowcaseLocation('showcase_the_network');
    const s2 = buildShowcaseLocation('showcase_the_last_light');

    // Without explicit routes, gate-bearing systems produce 0 fabricated edges
    const noRoutesGraph = buildSectorGraph([s1, s2]);
    expect(noRoutesGraph.nodes.length).toBe(2);
    expect(noRoutesGraph.edges.length).toBe(0);
    expect(noRoutesGraph.nodes.every((n) => n.schematicOnly && !n.positionKnown)).toBe(true);

    const graph = buildSectorGraph([s1, s2], [
      {
        id: 'route_net_last',
        fromSystemId: s1.id,
        toSystemId: s2.id,
        label: 'Verified Hookshot Corridor',
        directional: true,
        status: 'confirmed',
        evidenceStatus: 'confirmed',
      },
    ]);
    expect(graph.edges.length).toBe(1);
    expect(graph.edges[0].severed).toBe(false);

    const after = propagateSystemCollapse(graph, s2.id);
    expect(after.nodes.find((n) => n.systemId === s2.id)?.collapsed).toBe(true);
    expect(after.edges[0].severed).toBe(true);
  });

  it('tracks DestructionLedger, 13 render/hazard profiles, and Shardling character rigs', async () => {
    const ledger = new DestructionLedger();
    ledger.reset();
    ledger.recordCollapse('THE LAST LIGHT', 2, 2, 1);
    expect(ledger.state.starsCollapsed).toBe(1);
    expect(ledger.state.bodiesConsumed).toBe(2);

    expect(RENDER_PROFILES.length).toBe(13);

    const shardling = await loadWorldbuilderEntity({
      id: 'sh1',
      name: 'Shardling Archivist',
      kind: 'spacecraft',
      assetId: 'char_shardling_archivist',
      coordFrame: 'world',
      position: [0, 0, 0],
      rotationDeg: [0, 0, 0],
      scale: 1,
      effectEnabled: false,
      effectIntensity: 1,
      effectReach: 1,
      visible: true,
      locked: false,
    });
    expect(shardling.group.children.length).toBe(1);
    shardling.dispose();
  });
});
