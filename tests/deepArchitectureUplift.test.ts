import { describe, expect, it } from 'vitest';
import { LocationLoadCoordinator } from '../src/cartographer/locationTransaction';
import { MapScopedUndoManager } from '../src/worldbuilder/commandStack';
import { evaluateEllipticalOrbitPoint, sampleOrbitTrajectory } from '../src/cartographer/orbitalTruth';
import { computeOsculatingOrbit } from '../src/livingAll/orbitalAnalytics';
import { IsolatedSimulationSession } from '../src/cartographer/isolatedPlayback';
import { MapIntakeQuarantine } from '../src/cartographer/mapIntake';
import { ContentAddressedAssetVault } from '../src/cartographer/contentAddressedVault';
import { previewEntityImpact } from '../src/cartographer/dependencyGraph';
import { renderEmergency2DMapHtml } from '../src/cartographer/emergencyMap';
import { exportStandaloneAtlasHtml } from '../src/cartographer/atlasPublication';
import { StarSystemStore } from '../src/worldbuilder/starSystemStore';

describe('Cartographer Edition — Deep Architecture Uplift (C01–C10)', () => {
  it('C01: rejects stale async location loads when rapid switching occurs', () => {
    const coord = new LocationLoadCoordinator();
    const tokA = coord.beginLoad('loc_A');
    const tokB = coord.beginLoad('loc_B');
    const tokC = coord.beginLoad('loc_C');

    expect(coord.isCurrent(tokA)).toBe(false);
    expect(coord.isCurrent(tokB)).toBe(false);
    expect(coord.isCurrent(tokC)).toBe(true);
    expect(coord.getActiveLocationId()).toBe('loc_C');
  });

  it('C02: isolates UndoRedo stacks per mapId and rejects canonical mutations', () => {
    const mgr = new MapScopedUndoManager();
    let valA = 1;
    let valB = 10;

    expect(mgr.pushAndExecute('canon_map', true, {
      label: 'Illegal Canon Edit',
      execute: () => { valA = 999; },
      undo: () => { valA = 1; },
    }).ok).toBe(false);
    expect(valA).toBe(1);

    mgr.pushAndExecute('map_A', false, {
      label: 'Edit A',
      execute: () => { valA = 2; },
      undo: () => { valA = 1; },
    });
    mgr.pushAndExecute('map_B', false, {
      label: 'Edit B',
      execute: () => { valB = 20; },
      undo: () => { valB = 10; },
    });

    mgr.undo('map_B');
    expect(valB).toBe(10);
    expect(valA).toBe(2);

    mgr.redo('map_B');
    expect(valB).toBe(20);
    mgr.undo('map_A');
    expect(valA).toBe(1);
  });

  it('C03: evaluates elliptical inclined orbits consistently with periapsis/apoapsis analytics', () => {
    const store = new StarSystemStore();
    const sys = store.get('showcase_the_last_light')!;
    const orbit = { ...sys.bodies[0].orbit, semiMajorAxis: 40, eccentricity: 0.25, inclinationDeg: 15, orbitalSpeed: 1, phaseRad: 0 };

    const pt0 = evaluateEllipticalOrbitPoint(orbit, 0);
    const ptPi = evaluateEllipticalOrbitPoint(orbit, Math.PI);
    const analytics = computeOsculatingOrbit({ ...sys.bodies[0], orbit }, 10);

    // At theta=0, r = a(1-e^2)/(1+e) = a(1-e) = periapsis
    expect(pt0.radius).toBeCloseTo(analytics.periapsis, 3);
    // At theta=pi, r = a(1-e^2)/(1-e) = a(1+e) = apoapsis
    expect(ptPi.radius).toBeCloseTo(analytics.apoapsis, 3);

    const traj = sampleOrbitTrajectory(orbit, 64);
    expect(traj).toHaveLength(65);
    expect(Math.hypot(traj[0][0], traj[0][1], traj[0][2])).toBeCloseTo(analytics.periapsis, 3);
  });

  it('C04: isolates simulation playback & seek from authored StarSystemDefinition', () => {
    const store = new StarSystemStore();
    const draft = store.duplicate('showcase_the_last_light', 'Sim Isolation Test')!;
    draft.events.push({
      id: 'ev_scar',
      triggerTimeSec: 2,
      type: 'mutate_planet',
      targetId: draft.bodies[0].id,
      payload: { scarDelta: 0.5 },
    });
    const origScar = draft.bodies[0].scarLevel;

    const session = new IsolatedSimulationSession(draft);
    session.seek(5.0);
    expect(session.getEvaluatedState().bodies[0].scarLevel).toBeGreaterThan(origScar);
    // Authored map remains untouched
    expect(draft.bodies[0].scarLevel).toBe(origScar);

    session.seek(0.5);
    expect(session.getEvaluatedState().bodies[0].scarLevel).toBe(origScar);

    const canon = store.get('fallenstar_prime_canon')!;
    expect(session.applyToWorkingCopy(canon).ok).toBe(false);
    expect(session.applyToWorkingCopy(draft).ok).toBe(true);
  });

  it('C05: quarantines malformed, XSS-injected, or broken-reference imports without modifying active maps', () => {
    const store = new StarSystemStore();
    const intake = new MapIntakeQuarantine();
    const beforeCount = store.list().length;

    const badScript = intake.stageImport({
      schema: 'starsilk-scene-package/1',
      exportedAt: new Date().toISOString(),
      system: {
        schema: 'starsilk-star-system/1',
        id: 'bad_xss',
        name: '<script>alert(1)</script>',
        isCanon: true,
        templateId: 'binary_blood_eclipse',
        seed: 1,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        stars: [],
        bodies: [],
        entities: [],
        bookmarks: [],
        sequences: [],
        events: [],
      },
    }, store.list());

    expect(badScript.ok).toBe(false);
    expect(badScript.quarantined).toBe(true);
    expect(intake.listQuarantined()).toHaveLength(1);
    expect(store.list().length).toBe(beforeCount);
  });

  it('C06: deduplicates identical asset bytes across maps, separates same-filename collisions, and revokes map Blob URLs', () => {
    const vault = new ContentAddressedAssetVault();
    const bytesX = new Uint8Array([1, 2, 3, 4, 5]);
    const bytesY = new Uint8Array([9, 8, 7, 6, 5]);

    const recA = vault.putAsset('map_A', 'drakken_key', 'model.glb', bytesX);
    const recB = vault.putAsset('map_B', 'drakken_key', 'model.glb', bytesX);
    const recY = vault.putAsset('map_C', 'drakken_key', 'model.glb', bytesY);

    expect(recA.contentHash).toBe(recB.contentHash);
    expect(recY.contentHash).not.toBe(recA.contentHash);
    expect(vault.listUniqueAssets()).toHaveLength(2);
    expect(vault.getTotalStoredBytes()).toBe(10);

    const urlA = vault.acquireBlobUrl('map_A', recA.contentHash);
    expect(urlA).toBeTruthy();
    expect(vault.getActiveBlobCount('map_A')).toBe(1);
    expect(vault.releaseMapResources('map_A')).toBe(1);
    expect(vault.getActiveBlobCount('map_A')).toBe(0);
  });

  it('C07/C08/C09: previews dependency impact, renders Emergency 2D Map, and exports escaped Read-Only Atlas HTML', () => {
    const store = new StarSystemStore();
    const sys = store.get('showcase_the_last_light')!;
    const targetId = sys.bodies[0].id;

    const impact = previewEntityImpact(sys, targetId);
    expect(impact.targetId).toBe(targetId);
    expect(impact.unknownExternalCount).toBe(1);

    const emgHtml = renderEmergency2DMapHtml(sys, targetId, [], []);
    expect(emgHtml).toContain('EMERGENCY 2D CARTOGRAPHY');
    expect(emgHtml).toContain(targetId);

    const atlasHtml = exportStandaloneAtlasHtml({
      system: sys,
      title: 'Last Light <Atlas>',
      authorNote: 'Read-only archival edition',
      annotations: [],
      historicalRecords: [],
    });
    expect(atlasHtml).toContain('READ-ONLY PUBLICATION');
    expect(atlasHtml).toContain('Last Light &lt;Atlas&gt;');
  });
});
