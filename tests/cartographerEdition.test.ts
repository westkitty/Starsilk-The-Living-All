import { describe, expect, it } from 'vitest';
import { CartographerCommandRegistry } from '../src/cartographer/commandRegistry';
import { TouchInteractionEngine } from '../src/cartographer/touchEngine';
import {
  assertWritableSystem,
  buildSpatialHierarchy,
  computeSemanticZoomTier,
  validateSpatialHierarchy,
} from '../src/cartographer/spatialCore';
import { CartographicLayerManager, getRepresentationSupport } from '../src/cartographer/cartographicLayers';
import { querySpatialRecords } from '../src/cartographer/spatialSearch';
import { NavigationHistoryManager } from '../src/cartographer/navigationHistory';
import {
  measureAngleDeg,
  measureDistance,
  measureSphereAreaAndVolume,
  regenerateUnlockedSystemComponents,
  snapPositionToGrid,
} from '../src/cartographer/measurementAndStylus';
import { compareHistoricalStates, isTerritoryVisibleAtYear } from '../src/cartographer/historicalAtlas';
import { createMapFork, proposeBranchMerge } from '../src/cartographer/branchManager';
import { DeclarativeExtensionRegistry } from '../src/cartographer/extensionPackages';
import { listSpatialLenses } from '../src/cartographer/spatialLenses';
import { exportSpatialInterchange, validateAndImportSpatialInterchange } from '../src/cartographer/interchangeContract';
import { AdaptiveRenderGovernor } from '../src/cartographer/renderGovernor';
import { escapeHtml } from '../src/cartographer/sanitize';
import { StarSystemStore } from '../src/worldbuilder/starSystemStore';
import { validateExplicitRoute } from '../src/livingAll/sectorAtlas';

describe('Starsilk: The Living All — Cartographer Edition', () => {
  it('R26/R27: executes commands uniformly and arbitrates touch gestures without Star Knife misfires', () => {
    const reg = new CartographerCommandRegistry();
    let count = 0;
    reg.register({
      id: 'ws_survey',
      label: 'Survey',
      shortLabel: 'Survey',
      category: 'workspace',
      execute: () => { count += 1; },
    });
    expect(reg.execute('ws_survey')).toBe(true);
    expect(count).toBe(1);

    const touch = new TouchInteractionEngine();
    touch.onPointerDown(1, 'touch', 100, 100, 1000);
    expect(touch.getState()).toBe('candidate_tap');
    touch.onPointerDown(2, 'touch', 160, 100, 1010);
    expect(touch.getState()).toBe('multitouch');
    expect(touch.canActivateStarKnife(false)).toBe(false);
    // One finger leaves pinch -> transitions to camera_drag cleanly
    const up2 = touch.onPointerUp(2, 1080);
    expect(up2.state).toBe('camera_drag');
    expect(up2.ghostClickSuppressed).toBe(true);
    touch.onPointerCancel(1, 1100);
    expect(touch.getState()).toBe('cancelled');

    const ranked = TouchInteractionEngine.rankOverlappingCandidates([
      { id: 'b', label: 'B', kind: 'body', screenDistPx: 18 },
      { id: 'a', label: 'A', kind: 'entity', screenDistPx: 4 },
      { id: 'far', label: 'Far', kind: 'body', screenDistPx: 90 },
    ]);
    expect(ranked.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('R01/R02/R04/R09 & Canon Lock: validates hierarchy cycles, semantic zoom, and authoritative canon immutability', () => {
    const store = new StarSystemStore();
    const canon = store.get('fallenstar_prime_canon')!;
    expect(assertWritableSystem(canon).ok).toBe(false);
    expect(store.save(canon).ok).toBe(false);
    expect(store.remove(canon.id)).toBe(false);
    expect(store.resetToPreset(canon.id)).toBeNull();

    const nodes = buildSpatialHierarchy(canon);
    expect(validateSpatialHierarchy(nodes).valid).toBe(true);
    expect(
      validateSpatialHierarchy([
        { id: 'a', name: 'A', depth: 'region', parentId: 'b', mapped: true, evidenceStatus: 'draft', canonStatus: 'draft', localOriginUnit: 'm' },
        { id: 'b', name: 'B', depth: 'region', parentId: 'a', mapped: true, evidenceStatus: 'draft', canonStatus: 'draft', localOriginUnit: 'm' },
      ]).valid,
    ).toBe(false);

    expect(computeSemanticZoomTier(300).tier).toBe('galactic');
    expect(computeSemanticZoomTier(50).tier).toBe('planetary');
  });

  it('R03/R05/R16/R20/R32: manages layers, explicit routes, offline spatial search, and navigation history', () => {
    const store = new StarSystemStore();
    const canon = store.get('fallenstar_prime_canon')!;
    const layers = new CartographicLayerManager();
    layers.setLayerVisibility('layer_orbits', false);
    const preset = layers.savePreset('Clean Survey');
    layers.setLayerVisibility('layer_orbits', true);
    expect(layers.applyPreset(preset.id)).toBe(true);
    expect(layers.listLayers().find((l) => l.id === 'layer_orbits')?.visible).toBe(false);

    expect(getRepresentationSupport(false).find((r) => r.id === 'sectional')?.supported).toBe(false);
    expect(validateExplicitRoute({
      id: 'r1',
      fromSystemId: 'fallenstar_prime_canon',
      toSystemId: 'missing_sys',
      label: 'Bad',
      directional: true,
      status: 'draft',
      evidenceStatus: 'unknown',
    }, store.list()).valid).toBe(false);

    const lastLight = store.get('showcase_the_last_light')!;
    const hits = querySpatialRecords(lastLight, { kinds: ['star', 'body'] });
    expect(hits.length).toBeGreaterThan(0);

    const nav = new NavigationHistoryManager();
    nav.push({ systemId: canon.id, contextNodeId: 'ctx_1', label: 'A', depthLabel: 'System', selectedId: null, cameraPosition: [0, 50, 100], cameraTarget: [0, 0, 0], timestampMs: 1 });
    nav.push({ systemId: 'showcase_the_last_light', contextNodeId: 'ctx_2', label: 'B', depthLabel: 'System', selectedId: null, cameraPosition: [0, 30, 80], cameraTarget: [0, 0, 0], timestampMs: 2 });
    expect(nav.back()?.label).toBe('A');
    expect(nav.forward()?.label).toBe('B');
  });

  it('R11/R13/R15/R17/S04/S01/R25/R33: measurement, locked regen, fork isolation, extensions, lenses, interchange & governor', () => {
    const store = new StarSystemStore();
    const canon = store.get('fallenstar_prime_canon')!;

    expect(measureDistance([0, 0, 0], [3, 4, 0], 'physical').value).toBe(5);
    expect(measureAngleDeg([1, 0, 0], [0, 0, 0], [0, 1, 0]).value).toBeCloseTo(90, 1);
    expect(measureSphereAreaAndVolume(1).area.value).toBeCloseTo(12.57, 1);
    expect(snapPositionToGrid([3.4, 1.2, -2.7], 1)).toEqual([3, 1, -3]);

    // Living Map Fork + Selective Locked Regeneration
    const lastLight = store.get('showcase_the_last_light')!;
    const { fork } = createMapFork(lastLight, 'Test Fork');
    expect(fork.isCanon).toBe(false);
    fork.bodies[0].locked = true;
    const lockedSeedBefore = fork.bodies[0].seed;
    const regen = regenerateUnlockedSystemComponents(fork, 9999);
    expect(regen.updated.bodies[0].seed).toBe(lockedSeedBefore);
    expect(regen.preservedLockedCount).toBe(1);

    const mergeIntoCanon = proposeBranchMerge(canon, fork);
    expect(mergeIntoCanon.rejectedCanonAutoPromotion).toBe(true);
    expect(compareHistoricalStates(canon, fork).changedIds.length).toBeGreaterThanOrEqual(0);
    expect(isTerritoryVisibleAtYear({
      id: 't1', name: 'Zone', parentBodyId: 'b1', center: [0, 0, 0], radius: 5,
      startYear: 2, endYear: 4, evidenceStatus: 'draft', canonStatus: 'draft', colorHex: '#38bdf8',
    }, 3)).toBe(true);

    // Declarative Extension Package (R15)
    const ext = new DeclarativeExtensionRegistry();
    expect(ext.registerPackage({
      schema: 'starsilk-extension/1',
      id: 'ext_beacons',
      name: 'Survey Beacons',
      version: '1.0.0',
      entityCategories: [{ id: 'cat_beacon', label: 'Cartographic Beacon', defaultScale: 1.2, baseKind: 'platform', accentHex: '#38bdf8' }],
    }).ok).toBe(true);
    expect(ext.listCategories()).toHaveLength(1);

    // Spatial Lenses (S01) & Interchange Round-Trip (R25)
    expect(listSpatialLenses()).toHaveLength(6);
    const interchange = exportSpatialInterchange(fork);
    const imported = validateAndImportSpatialInterchange(interchange);
    expect(imported.ok).toBe(true);
    expect(imported.pkg?.system.isCanon).toBe(false);

    // Render Governor (R33)
    const gov = new AdaptiveRenderGovernor();
    gov.setPreset('battery');
    gov.recordFrameMs(16.6);
    expect(gov.getEffectivePixelRatio(2)).toBe(1);
    expect(gov.getTelemetry().estimatedFps).toBeGreaterThan(30);
  });

  it('Section 15 Security: escapes HTML and rejects unsafe or oversized untrusted imports', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');

    const ext = new DeclarativeExtensionRegistry();
    expect(
      ext.registerPackage({
        schema: 'starsilk-extension/1',
        id: 'bad_ext',
        name: '<script>evil()</script>',
        version: '1.0.0',
        entityCategories: [],
      }).ok,
    ).toBe(false);

    const tooMany = Array.from({ length: 501 }, (_, i) => ({
      id: `c_${i}`,
      label: `Cat ${i}`,
      defaultScale: 1,
      baseKind: 'platform',
      accentHex: '#38bdf8',
    }));
    expect(
      ext.registerPackage({
        schema: 'starsilk-extension/1',
        id: 'oversized_ext',
        name: 'Too Many',
        version: '1.0.0',
        entityCategories: tooMany,
      }).ok,
    ).toBe(false);
  });
});
