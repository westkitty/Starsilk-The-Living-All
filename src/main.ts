import './style.css';
import { OrbitalConstructionEngine } from './sim/engine';
import { ScenarioId } from './sim/types';
import { CameraMode } from './scene/cameraState';
import { OrbitalScene } from './scene/orbitalScene';
import { HudController } from './ui/hud';
import { WorldbuilderController } from './worldbuilder/worldbuilderController';
import { ThresholdOverlay } from './cartographer/thresholdOverlay';
import { saveResumableSession } from './cartographer/thresholdState';
import { InterfaceController } from './cartographer/interfaceController';
import {
  DiscoveryLedger,
  ObservatoryMilestoneTracker,
} from './cartographer/observatoryIntercepts';
import { ObservatoryOverlay } from './cartographer/observatoryOverlay';
import { registerOfflineSupport } from './livingAll/offlineSupport';

const appEl = document.getElementById('app');
if (!appEl) {
  throw new Error('Missing #app mount element');
}

const interfaceController = new InterfaceController();
const discoveryLedger = new DiscoveryLedger();
const milestoneTracker = new ObservatoryMilestoneTracker();
const observatory = new ObservatoryOverlay(appEl, discoveryLedger);

const canvasHost = document.createElement('main');
canvasHost.id = 'canvas-host';
canvasHost.setAttribute('aria-label', '3D Orbital Simulation Viewport');
appEl.appendChild(canvasHost);

const hudHost = document.createElement('div');
appEl.appendChild(hudHost);

const engine = new OrbitalConstructionEngine('standard', 303);

let isPlaying = false;
let simSpeed = 1;
let cameraMode: CameraMode = 'system';
let selectedSegmentIndex = 0;
let selectedPacketId: number | null = engine.packets[0]?.id ?? null;

const scene = new OrbitalScene(canvasHost, {
  onSelectSegment: (segIdx) => {
    selectedSegmentIndex = segIdx;
    scene.setSelectedSegmentIndex(segIdx);
    if (cameraMode !== 'sectional') {
      cameraMode = 'inspect_arc';
      scene.setCameraMode('inspect_arc');
    }
    observatory.openIntercept('segment', 'blood_ring_arc');
  },
  onSelectPacket: (pktId) => {
    selectedPacketId = pktId;
    scene.setFollowedPacketId(pktId);
    cameraMode = 'follow_packet';
    scene.setCameraMode('follow_packet');
    observatory.openIntercept('packet', 'material_packet');
  },
  onSelectDrakken: (strainId) => {
    if (strainId === '029_ringthroat') {
      cameraMode = 'follow_packet';
      scene.setCameraMode('follow_packet');
    } else {
      cameraMode = 'track_drakken';
      scene.setTrackedTarget({ kind: 'drakken', id: strainId });
    }
    observatory.openIntercept('drakken', strainId);
  },
  onSelectBody: (bodyId) => {
    if (bodyId === 'fallenstar_prime') {
      cameraMode = 'overview';
      scene.setCameraMode('overview');
    } else {
      cameraMode = 'track_drakken';
      scene.setTrackedTarget({ kind: 'body', id: bodyId });
    }
    observatory.openIntercept('body', bodyId);
  },
  onSelectSpacecraft: (unitId) => {
    cameraMode = 'track_drakken';
    scene.setTrackedTarget({ kind: 'spacecraft', id: unitId });
    const unit = engine.campaign.fleet.find((f) => f.id === unitId);
    observatory.openIntercept('spacecraft', unit?.assetId || unitId);
  },
  onClearSelection: () => {
    selectedPacketId = null;
    cameraMode = 'system';
    observatory.closeDossier();
  },
});

scene.setCameraMode('system');
scene.setSelectedSegmentIndex(selectedSegmentIndex);
scene.setFollowedPacketId(selectedPacketId);

const hud = new HudController(hudHost, {
  onTogglePlay: () => {
    isPlaying = !isPlaying;
  },
  onStepOnce: () => {
    isPlaying = false;
    engine.step(0.5);
  },
  onReset: () => {
    engine.reset(engine.scenario, 303);
    milestoneTracker.reset();
    observatory.hideWhisper();
    selectedPacketId = null;
    scene.setFollowedPacketId(null);
  },
  onChangeSpeed: (speed) => {
    simSpeed = speed;
  },
  onChangeScenario: (scenario: ScenarioId) => {
    engine.reset(scenario, 303);
    milestoneTracker.reset();
    observatory.hideWhisper();
    selectedPacketId = null;
    scene.setFollowedPacketId(null);
  },
  onChangeCameraMode: (mode) => {
    cameraMode = mode;
    if (mode === 'follow_packet' && !engine.packets.some((p) => p.id === selectedPacketId)) {
      selectedPacketId = engine.packets[0]?.id ?? null;
      scene.setFollowedPacketId(selectedPacketId);
    }
    scene.setCameraMode(mode);
  },
  onSelectSegment: (idx) => {
    selectedSegmentIndex = idx;
    scene.setSelectedSegmentIndex(idx);
  },
  onSelectPacket: (pktId) => {
    selectedPacketId = pktId;
    scene.setFollowedPacketId(pktId);
  },
  onSelectDrakken: (strainId) => {
    if (strainId === '029_ringthroat') {
      cameraMode = 'follow_packet';
      scene.setCameraMode('follow_packet');
    } else {
      cameraMode = 'track_drakken';
      scene.setTrackedTarget({ kind: 'drakken', id: strainId });
    }
  },
  onSelectSpacecraft: (unitId) => {
    cameraMode = 'track_drakken';
    scene.setTrackedTarget({ kind: 'spacecraft', id: unitId });
  },
  onSwapDrakkenAsset: (strainId, assetId) => {
    void scene.swapDrakkenAsset(strainId, assetId);
  },
  onToggleFeedstockCut: () => {
    engine.setFeedstockCut(!engine.feedstockCut);
  },
  onScrubKeyframe: (index) => {
    isPlaying = false;
    engine.restoreKeyframe(index);
  },
  onReplayFinalSeam: () => {
    engine.prepareFinalSeamReplay();
    isPlaying = true;
    simSpeed = 1;
    cameraMode = 'final_seam';
    scene.setCameraMode('final_seam');
  },
  onDismissTelemetry: () => {
    interfaceController.closeTool('telemetry');
  },
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (threshold.isActive()) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.code === 'Space') {
    e.preventDefault();
    isPlaying = !isPlaying;
    if (isPlaying) hud.clearScrubLock();
  } else if (e.key === '0') {
    cameraMode = 'system';
    scene.setCameraMode('system');
  } else if (e.key === '1') {
    cameraMode = 'overview';
    scene.setCameraMode('overview');
  } else if (e.key === '2') {
    cameraMode = 'equatorial';
    scene.setCameraMode('equatorial');
  } else if (e.key === '3') {
    cameraMode = 'follow_packet';
    scene.setCameraMode('follow_packet');
  } else if (e.key === '4') {
    cameraMode = 'inspect_arc';
    scene.setCameraMode('inspect_arc');
  } else if (e.key === '5') {
    cameraMode = 'sectional';
    scene.setCameraMode('sectional');
  } else if (e.key === '6') {
    cameraMode = 'final_seam';
    scene.setCameraMode('final_seam');
  } else if (e.key === 'r' || e.key === 'R') {
    hud.clearScrubLock();
    engine.prepareFinalSeamReplay();
    isPlaying = true;
    simSpeed = 1;
    cameraMode = 'final_seam';
    scene.setCameraMode('final_seam');
  }
});

const wbHost = document.createElement('div');
wbHost.id = 'wb-canvas-host';
wbHost.style.cssText = 'position:fixed;inset:0;display:none;z-index:2;';
appEl.appendChild(wbHost);

const worldbuilder = new WorldbuilderController(
  wbHost,
  (canonVisible) => {
    canvasHost.style.display = canonVisible ? 'block' : 'none';
    wbHost.style.display = canonVisible ? 'none' : 'block';
  },
  () => interfaceController.openTool('telemetry'),
  () => hud.setHudVisible(false),
  () => {
    const meta = worldbuilder.getSessionMeta();
    const activeSys = worldbuilder.getActiveSystem();
    saveResumableSession({
      systemId: activeSys.id,
      systemName: activeSys.name,
      isCanon: activeSys.isCanon,
      workspace: meta.workspace,
      activeLens: meta.activeLens,
      historicalYear: meta.historicalYear,
      simTimeElapsed: engine.timeElapsed,
    });
    isPlaying = false;
    observatory.closeDossier();
    observatory.hideWhisper();
    interfaceController.enterMenu();
    threshold.open();
  },
  {
    interfaceController,
    getCanonPlayback: () => ({ playing: isPlaying, speed: simSpeed }),
    onToggleCanonPlay: () => {
      isPlaying = !isPlaying;
    },
    onSetCanonSpeed: (speed) => {
      simSpeed = speed;
    },
    onRestartCanon: () => {
      engine.reset(engine.scenario, 303);
      milestoneTracker.reset();
      observatory.hideWhisper();
      selectedPacketId = null;
      scene.setFollowedPacketId(null);
      scene.resetCampaignVisuals();
      isPlaying = true;
    },
    onCanonOverview: () => {
      cameraMode = 'overview';
      scene.setCameraMode('overview');
    },
    onSetTelemetryVisible: (visible) => {
      hud.setHudVisible(visible);
      if (visible) {
        hud.update(engine, isPlaying, simSpeed, cameraMode, selectedSegmentIndex, selectedPacketId);
      }
    },
  },
);

const threshold = new ThresholdOverlay(
  appEl,
  worldbuilder.store,
  worldbuilder.getFieldbookStore(),
  {
    onExplore: () => {
      isPlaying = false;
      interfaceController.enterOrdinaryWorkspace();
      void worldbuilder.switchSystem('fallenstar_prime_canon');
    },
    onContinue: (session) => {
      interfaceController.enterOrdinaryWorkspace();
      void worldbuilder.switchSystem(session.systemId);
      if (session.systemId === 'fallenstar_prime_canon') {
        isPlaying = true;
      }
    },
    onCreateMap: () => {
      isPlaying = false;
      interfaceController.enterOrdinaryWorkspace();
      worldbuilder.openNewMapPrompt();
    },
    onOpenSystem: (systemId) => {
      interfaceController.enterOrdinaryWorkspace();
      void worldbuilder.switchSystem(systemId);
      isPlaying = systemId === 'fallenstar_prime_canon';
    },
    onEnterFallenstarPrime: () => {
      interfaceController.enterOrdinaryWorkspace();
      void worldbuilder.switchSystem('fallenstar_prime_canon');
      isPlaying = true;
    },
    onOpenProduction: () => {
      isPlaying = false;
      interfaceController.enterOrdinaryWorkspace();
      worldbuilder.openWorkspace('produce', true);
    },
    onOpenFieldbook: () => {
      isPlaying = false;
      interfaceController.enterOrdinaryWorkspace();
      worldbuilder.openWorkspace('survey', true);
    },
    onPreferencesChanged: (prefs) => {
      worldbuilder.applyThresholdPreferences(prefs);
    },
  },
);

worldbuilder.applyThresholdPreferences(threshold.getPreferences());

window.addEventListener('resize', () => worldbuilder.resize());

// ── Adaptive Render Governor (R33): real frame sampling, quality caps, context loss ──
const governor = worldbuilder.renderGovernor;
const applyQualityEverywhere = () => {
  const spec = governor.getPreset();
  scene.applyQuality(spec);
  scene.setLightQuality(spec.id);
  worldbuilder.applyQuality(spec);
};
governor.subscribe(applyQualityEverywhere);
applyQualityEverywhere();

const contextWatched = new WeakSet<HTMLCanvasElement>();
const watchContextLoss = (canvas: HTMLCanvasElement | undefined | null) => {
  if (!canvas || contextWatched.has(canvas)) return;
  contextWatched.add(canvas);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // allow the browser to restore the context
    governor.markContextLost(true);
    worldbuilder.notify('Graphics context lost: waiting for the GPU to recover…');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    governor.markContextLost(false);
    applyQualityEverywhere();
    worldbuilder.notify('Graphics context restored');
  });
};
watchContextLoss(scene.getRenderer().domElement);

// Offline expeditions (R34): installs the generated service worker in production builds.
void registerOfflineSupport();
window.addEventListener('starsilk:offline-update', () => {
  worldbuilder.notify('A new version has been downloaded; it applies the next time Starsilk is opened');
});

let lastTime = performance.now();
let hudAccum = 0;
let backdropSignaled = false;

let lastRenderedAt = -1;

function animate(now: number): void {
  // Battery Saver frame-limits to its target FPS; skipped callbacks do no work at all.
  if (!governor.shouldRenderFrame(now)) {
    requestAnimationFrame(animate);
    return;
  }
  if (lastRenderedAt >= 0) governor.recordFrameMs(now - lastRenderedAt);
  lastRenderedAt = now;
  const wbRenderer = worldbuilder.isRunningCanon() ? null : worldbuilder.getWorldbuilderRenderer();
  watchContextLoss(wbRenderer?.domElement);
  governor.attachRenderer(wbRenderer ?? scene.getRenderer());
  const decision = governor.evaluateAdaptation(now);
  if (decision) {
    worldbuilder.notify(
      decision.direction === 'down'
        ? `Quality lowered to ${decision.to} to keep motion smooth`
        : `Quality restored to ${decision.to}`,
    );
  }

  const realDt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  if (threshold.isActive()) {
    // Isolate canonical Fallenstar Prime simulation time while The Threshold is open
    const bgDt = threshold.getPreferences().backgroundAnimation ? realDt : 0;
    scene.update(engine, bgDt);
    if (!backdropSignaled) {
      backdropSignaled = true;
      threshold.setBackgroundStatus(true, false);
    }
    requestAnimationFrame(animate);
    return;
  }

  if (worldbuilder.isRunningCanon()) {
    if (isPlaying) {
      engine.step(realDt * simSpeed);
      const milestone = milestoneTracker.evaluate(engine);
      if (milestone) {
        observatory.showMilestoneWhisper(milestone);
      }
    }
    scene.update(engine, realDt);

    hudAccum += realDt;
    if (hud.isVisible() && hudAccum >= 0.08) {
      hudAccum = 0;
      hud.update(engine, isPlaying, simSpeed, cameraMode, selectedSegmentIndex, selectedPacketId);
    }
  } else {
    worldbuilder.update(realDt);
  }

  requestAnimationFrame(animate);
}

hud.update(engine, isPlaying, simSpeed, cameraMode, selectedSegmentIndex, selectedPacketId);
requestAnimationFrame(animate);

// Lightweight development inspection hook (does not affect cinematic presentation)
(window as unknown as Record<string, unknown>).__BLOOD_RING_DEBUG__ = {
  getMetrics: () => scene.getRenderMetrics(),
  getDrawBreakdown: (depth?: number) => scene.getDrawBreakdown(depth),
  setNamedVisible: (name: string, visible: boolean) => scene.setNamedVisible(name, visible),
  swapDrakkenAsset: (strainId: Parameters<typeof scene.swapDrakkenAsset>[0], assetId: string) =>
    scene.swapDrakkenAsset(strainId, assetId),
  setCameraMode: (mode: CameraMode) => {
    cameraMode = mode;
    scene.setCameraMode(mode);
  },
  isFreeExplore: () => scene.isFreeExplore(),
  focusOn: (target: Parameters<typeof scene.focusOn>[0]) => scene.focusOn(target),
  inspectIntercept: (kind: 'body' | 'drakken' | 'spacecraft' | 'segment' | 'packet', id: string) =>
    observatory.openIntercept(kind, id),
  getObservatoryStats: () => discoveryLedger.getStats(),
  step: (dt: number) => engine.step(dt),
  getState: () => ({
    timeElapsed: engine.timeElapsed,
    activeGroup: engine.campaign.activeGroup,
    fleetCount: engine.campaign.fleet.length,
    unitCount: engine.campaign.units.length,
  }),
};
