import { DRAXIS_REGISTRY, type DraxisSemanticAnimation } from '../draxis/draxisRegistry';
import { ALL_SEMANTIC_STATES, type AnimationLodTier } from '../cartographer/entityArticulation';
import type { StarSystemStore } from './starSystemStore';
import { STAR_SYSTEM_TEMPLATES, type StarSystemTemplateId } from './starSystemTemplates';
import { UndoRedoStack } from './commandStack';
import type { WorldbuilderScene } from './worldbuilderScene';
import type {
  CelestialBodyConfig,
  PlanetTemplateType,
  SceneEntityConfig,
  StarSpectralClass,
  StarSystemDefinition,
  WorldbuilderCoordFrame,
} from './types';
import { RENDER_PROFILES, type LivingAllRenderProfileId } from '../livingAll/renderProfiles';
import { encodeGlbFileToBase64 } from '../livingAll/assetPersistence';
import { WitnessModeDirector } from '../livingAll/witnessMode';
import {
  loadProductions,
  saveProduction,
  type ShotAspectRatio,
  type StarsilkProduction,
} from '../livingAll/productionDirector';
import { computeCausalDiff, computeOsculatingOrbit } from '../livingAll/orbitalAnalytics';
import { buildSectorGraph } from '../livingAll/sectorAtlas';
import { DestructionLedger, StarsilkAudioSynth } from '../livingAll/soundAndLedger';
import type { LivingAllExtendedSystem, ZipGateConfig } from '../livingAll/locationTypes';
import { CartographerCommandRegistry, type SpatialLensId, type WorkspaceModeId } from '../cartographer/commandRegistry';
import { TouchInteractionEngine } from '../cartographer/touchEngine';
import { CartographicLayerManager, type MapRepresentationId } from '../cartographer/cartographicLayers';
import { NavigationHistoryManager } from '../cartographer/navigationHistory';
import { CartographerFieldbookStore } from '../cartographer/fieldbook';
import { DeclarativeExtensionRegistry } from '../cartographer/extensionPackages';
import { AdaptiveRenderGovernor, type QualityPresetId } from '../cartographer/renderGovernor';
import { SPATIAL_LENSES } from '../cartographer/spatialLenses';
import { measureDistance, regenerateUnlockedSystemComponents, snapPositionToGrid } from '../cartographer/measurementAndStylus';
import { createMapFork } from '../cartographer/branchManager';
import { exportSpatialInterchange, validateAndImportSpatialInterchange } from '../cartographer/interchangeContract';
import { renderEmergency2DMapHtml } from '../cartographer/emergencyMap';
import { exportStandaloneAtlasHtml } from '../cartographer/atlasPublication';
import { CANON_FALLENSTAR_ERAS } from '../cartographer/historicalAtlas';
import { escapeHtml } from '../cartographer/sanitize';
import {
  renderCartographerSectionHtml,
  renderSecondaryViewportHtml,
  type CartographerWorkspaceState,
} from '../cartographer/workspacePanels';
import {
  InterfaceController,
  type InterfaceStateSnapshot,
} from '../cartographer/interfaceController';
import {
  makeDraggableSurface,
  type DraggableSurfaceHandle,
} from '../cartographer/draggableSurface';

export interface EditorCallbacks {
  onSelectSystem: (systemId: string) => void;
  onSystemMutated: (sys: StarSystemDefinition) => void;
  onReloadCurrentSystem: () => void;
  onReloadSavedSystem: () => void;
  onCloseSystem: () => void;
  onToggleFallenstarHud: () => void;
  onCloseAllUi: () => void;
  onReturnToMenu?: () => void;
  getCanonPlayback?: () => { playing: boolean; speed: number };
  onToggleCanonPlay?: () => void;
  onSetCanonSpeed?: (speed: number) => void;
  onRestartCanon?: () => void;
  onCanonOverview?: () => void;
  onSetTelemetryVisible?: (visible: boolean) => void;
}

/**
 * Three-state hidden-by-default interface for Starsilk: The Living All:
 *   1. Pure Observation (default: 0 UI, 0 gizmos, 0 floating bars)
 *   2. Floating Control Bar ('B' key: Play/Pause, Speed, Witness Mode, Capture, Edit, Hide)
 *   3. Production Authoring ('E' key or 'K' Command Palette)
 */
/** Playback speed ladder shared by the canon simulator and the Worldbuilder timeline. */
export const SPEED_STEPS = [0.25, 0.5, 1, 2, 4, 8];

export function stepSpeed(current: number, dir: -1 | 1): number {
  let nearest = 0;
  SPEED_STEPS.forEach((v, i) => {
    if (Math.abs(v - current) < Math.abs(SPEED_STEPS[nearest] - current)) nearest = i;
  });
  return SPEED_STEPS[Math.max(0, Math.min(SPEED_STEPS.length - 1, nearest + dir))];
}

export function formatSpeed(speed: number): string {
  return `${speed < 1 ? speed.toFixed(2).replace(/0$/, '') : speed.toFixed(0)}×`;
}

export class WorldbuilderEditorOverlay {
  private container: HTMLElement;
  private paletteEl: HTMLElement;
  private floatingBarEl: HTMLElement;
  private starKnifeEl: HTMLElement;
  private atlasModalEl: HTMLElement;
  private editPanelEl: HTMLElement;
  private aspectFrameEl: HTMLElement;
  private mapPopoverEl: HTMLElement;
  private toastEl: HTMLElement;
  private showHudBtn: HTMLButtonElement;
  private contextMenuEl: HTMLElement;
  private crosshairEl: HTMLElement;
  private secondaryViewportEl: HTMLElement;
  private emergencyMapEl: HTMLElement;

  private isEditOpen = false;
  private isPaletteOpen = false;
  private isFloatingBarOpen = false;
  private isAtlasOpen = false;
  private isSecondaryOpen = false;
  private isEmergency2DOpen = false;
  private activeMapPopover: 'none' | 'menu' | 'new' | 'saveas' = 'none';
  private toastTimer: number | null = null;
  private selectedId: string | null = null;
  private activeSystem: LivingAllExtendedSystem;
  public readonly undoStack = new UndoRedoStack();
  public readonly commandRegistry = new CartographerCommandRegistry();
  public readonly touchEngine = new TouchInteractionEngine();
  private pendingPlacement: [number, number, number] | null = null;
  private placementFromTap = false;
  public readonly layerManager = new CartographicLayerManager();
  public readonly navHistory = new NavigationHistoryManager();
  public readonly fieldbook = new CartographerFieldbookStore();
  public readonly extensions = new DeclarativeExtensionRegistry();
  public readonly renderGovernor = new AdaptiveRenderGovernor();
  private cgState: CartographerWorkspaceState;
  private witness = new WitnessModeDirector();
  private activeProduction: StarsilkProduction = loadProductions()[0];
  private ledger = new DestructionLedger();
  private audio = new StarsilkAudioSynth();
  private lastForkDiffSummary = '';
  private draggableHandles: DraggableSurfaceHandle[] = [];

  constructor(
    hostEl: HTMLElement,
    private readonly store: StarSystemStore,
    private readonly getWbScene: () => WorldbuilderScene | null,
    initialSystem: StarSystemDefinition,
    private readonly callbacks: EditorCallbacks,
    public readonly interfaceController: InterfaceController = new InterfaceController(),
  ) {
    this.activeSystem = initialSystem as LivingAllExtendedSystem;

    this.container = document.createElement('div');
    this.container.id = 'wb-overlay-root';
    this.container.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:40;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#e2e8f0;';

    this.aspectFrameEl = document.createElement('div');
    this.aspectFrameEl.style.cssText =
      'display:none;position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);border:1px dashed rgba(125,211,252,0.55);pointer-events:none;';

    this.floatingBarEl = document.createElement('div');
    this.floatingBarEl.id = 'wb-floating-bar';
    this.floatingBarEl.style.cssText =
      'display:none;background:rgba(9,13,22,0.92);border:1px solid #334155;border-radius:999px;padding:6px 14px;gap:8px;align-items:center;pointer-events:auto;box-shadow:0 12px 32px rgba(0,0,0,0.65);font-size:12px;';

    this.starKnifeEl = document.createElement('div');
    this.starKnifeEl.id = 'wb-starknife-modal';
    this.starKnifeEl.style.cssText =
      'display:none;width:min(360px,90vw);background:rgba(12,10,16,0.96);border:1px solid #38bdf8;border-radius:8px;padding:14px;pointer-events:auto;box-shadow:0 20px 50px rgba(0,0,0,0.8);';

    this.atlasModalEl = document.createElement('div');
    this.atlasModalEl.id = 'wb-atlas-modal';
    this.atlasModalEl.style.cssText =
      'display:none;width:min(640px,94vw);max-height:78vh;overflow-y:auto;background:rgba(7,10,18,0.96);border:1px solid #38bdf8;border-radius:8px;padding:14px;pointer-events:auto;box-shadow:0 24px 60px rgba(0,0,0,0.85);font-size:12px;';

    this.paletteEl = document.createElement('div');
    this.paletteEl.id = 'wb-palette';
    this.paletteEl.style.cssText =
      'display:none;width:min(540px,92vw);background:rgba(10,14,22,0.96);border:1px solid #38bdf8;border-radius:8px;padding:12px;pointer-events:auto;box-shadow:0 20px 50px rgba(0,0,0,0.7);';

    this.editPanelEl = document.createElement('div');
    this.editPanelEl.id = 'wb-edit-panel';
    this.editPanelEl.style.cssText =
      'display:none;width:360px;max-width:calc(100vw - 24px);background:rgba(10,14,22,0.94);border:1px solid #1e293b;border-radius:8px;padding:12px;pointer-events:auto;overflow-y:auto;flex-direction:column;gap:10px;font-size:12px;';

    this.mapPopoverEl = document.createElement('div');
    this.mapPopoverEl.id = 'wb-map-popover';

    this.toastEl = document.createElement('div');
    this.toastEl.id = 'wb-map-toast';

    this.showHudBtn = document.createElement('button');
    this.showHudBtn.id = 'starsilk-show-hud';
    this.showHudBtn.type = 'button';
    this.showHudBtn.textContent = 'Show HUD';
    this.showHudBtn.setAttribute('aria-label', 'Show HUD');

    this.contextMenuEl = document.createElement('div');
    this.contextMenuEl.id = 'wb-context-menu';

    this.crosshairEl = document.createElement('div');
    this.crosshairEl.id = 'wb-crosshair-overlay';

    this.secondaryViewportEl = document.createElement('div');
    this.secondaryViewportEl.id = 'wb-secondary-viewport';

    this.emergencyMapEl = document.createElement('div');
    this.emergencyMapEl.id = 'wb-emergency-map';

    this.cgState = {
      workspace: 'survey',
      activeLens: 'geographic',
      representation: 'immersive_3d',
      historicalYear: 3.0,
      searchQuery: '',
      snapGridSize: 1,
      stylusMode: false,
      precisionCrosshair: false,
      leftHanded: false,
      secondaryViewMode: 'overhead',
      annotations: [],
      measurements: [],
      explicitRoutes: [],
      compareTargetId: initialSystem.id,
    };

    this.container.append(
      this.aspectFrameEl,
      this.mapPopoverEl,
      this.toastEl,
      this.showHudBtn,
      this.contextMenuEl,
      this.crosshairEl,
      this.secondaryViewportEl,
      this.emergencyMapEl,
      this.floatingBarEl,
      this.starKnifeEl,
      this.atlasModalEl,
      this.paletteEl,
      this.editPanelEl,
    );
    hostEl.appendChild(this.container);
    this.registerCartographerCommands();
    this.draggableHandles = [
      makeDraggableSurface(this.showHudBtn, { storageKey: 'show_hud', ignoreInteractive: false }),
      makeDraggableSurface(this.floatingBarEl, { storageKey: 'floating_bar', ignoreInteractive: true }),
      makeDraggableSurface(this.mapPopoverEl, { storageKey: 'map_popover', ignoreInteractive: true }),
      makeDraggableSurface(this.editPanelEl, { storageKey: 'studio_panel', ignoreInteractive: true }),
      makeDraggableSurface(this.paletteEl, { storageKey: 'tools_palette', ignoreInteractive: true }),
      makeDraggableSurface(this.atlasModalEl, { storageKey: 'atlas_modal', ignoreInteractive: true }),
      makeDraggableSurface(this.secondaryViewportEl, { storageKey: 'secondary_view', ignoreInteractive: true }),
      makeDraggableSurface(this.starKnifeEl, { storageKey: 'star_knife', ignoreInteractive: true }),
    ];
    this.showHudBtn.addEventListener('click', () => this.interfaceController.showHud());
    this.interfaceController.subscribe((snap) => this.applyInterfaceState(snap));
    this.applyInterfaceState(this.interfaceController.getState());
    const onFsChange = () => {
      this.draggableHandles.forEach((h) => h.clampToViewport());
      if (this.isFloatingBarOpen) this.renderFloatingBar();
      if (this.isPaletteOpen) this.renderPalette();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    this.bindGlobalKeys();
  }

  private isFullscreenActive(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (this.isFullscreenActive()) {
        const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else {
        const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
        if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      }
    } catch {
      this.showToast('Fullscreen unavailable in this browser context');
    }
  }

  private setElementActive(el: HTMLElement, visible: boolean, displayMode: 'flex' | 'block' | 'inline-flex' = 'flex'): void {
    el.style.display = visible ? displayMode : 'none';
    el.setAttribute('aria-hidden', String(!visible));
    (el as HTMLElement & { inert: boolean }).inert = !visible;
  }

  private applyInterfaceState(snap: InterfaceStateSnapshot): void {
    const inWorkspace = snap.foreground === 'workspace';
    const showRecovery = inWorkspace && snap.mode === 'hidden';
    const showMinimal = inWorkspace && snap.mode === 'minimal';
    const tool = inWorkspace && snap.mode === 'contextual_tool' ? snap.activeTool : null;
    const modal = inWorkspace && snap.mode === 'required_modal' ? snap.activeModal : null;

    this.isFloatingBarOpen = showMinimal;
    this.isEditOpen = tool === 'studio';
    this.isPaletteOpen = tool === 'palette';
    this.isAtlasOpen = tool === 'atlas';
    this.isSecondaryOpen = tool === 'secondary_view';
    this.isEmergency2DOpen = tool === 'emergency_2d';
    if (tool !== 'maps' && this.activeMapPopover !== 'none') {
      this.activeMapPopover = 'none';
    }

    this.setElementActive(this.showHudBtn, showRecovery, 'inline-flex');
    this.setElementActive(this.floatingBarEl, showMinimal, 'flex');
    if (showMinimal) this.renderFloatingBar();

    this.setElementActive(this.editPanelEl, this.isEditOpen, 'flex');
    const wb = this.getWbScene();
    wb?.setEditMode(this.isEditOpen);
    if (this.isEditOpen) {
      this.renderEditPanel();
      if (this.selectedId) wb?.selectObject(this.selectedId);
    }

    this.setElementActive(this.paletteEl, this.isPaletteOpen, 'block');
    if (this.isPaletteOpen) this.renderPalette();

    this.setElementActive(this.atlasModalEl, this.isAtlasOpen, 'block');
    if (this.isAtlasOpen) this.renderAtlasModal();

    this.setElementActive(this.mapPopoverEl, tool === 'maps', 'flex');
    if (tool === 'maps') {
      if (this.activeMapPopover === 'none') this.activeMapPopover = 'menu';
      this.renderMapPopover();
    } else {
      this.mapPopoverEl.innerHTML = '';
    }

    this.setElementActive(this.secondaryViewportEl, this.isSecondaryOpen, 'flex');
    if (this.isSecondaryOpen) this.renderSecondaryViewport();

    this.setElementActive(this.emergencyMapEl, this.isEmergency2DOpen, 'flex');
    if (this.isEmergency2DOpen) this.renderEmergency2DMap();

    this.setElementActive(this.starKnifeEl, modal === 'star_knife', 'block');
    this.setElementActive(this.contextMenuEl, false, 'flex');

    if (tool !== 'crosshair') {
      this.cgState.precisionCrosshair = false;
      this.touchEngine.setPrecisionPlacementMode(false);
      this.setElementActive(this.crosshairEl, false, 'flex');
    }

    this.callbacks.onSetTelemetryVisible?.(tool === 'telemetry');
    if (!inWorkspace) {
      this.aspectFrameEl.style.display = 'none';
      this.callbacks.onCloseAllUi();
    } else {
      this.draggableHandles.forEach((h) => h.clampToViewport());
    }
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (this.interfaceController.getState().foreground === 'menu') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Escape') this.interfaceController.handleEscape();
        return;
      }
      const key = e.key.toLowerCase();
      if ((key === 'h' || key === 'b') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        this.interfaceController.toggleHud();
      } else if (key === 'e' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        this.setEditOpen(!this.isEditOpen);
      } else if (key === 'k' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
        e.preventDefault();
        this.setPaletteOpen(!this.isPaletteOpen);
      } else if (key === 'm' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        this.setAtlasOpen(!this.isAtlasOpen);
      } else if (key === 'f' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        void this.toggleFullscreen();
      } else if (e.shiftKey && key === 'x') {
        e.preventDefault();
        this.openStarKnifePrompt(this.activeSystem.stars[0]?.id || 'star_primary');
      } else if (e.key === 'Escape') {
        this.interfaceController.handleEscape();
      } else if ((e.metaKey || e.ctrlKey) && key === 'z' && this.isEditOpen) {
        e.preventDefault();
        if (e.shiftKey) this.undoStack.redo();
        else this.undoStack.undo();
        this.renderEditPanel();
      }
    });
  }

  public setActiveSystem(sys: StarSystemDefinition): void {
    this.activeSystem = sys as LivingAllExtendedSystem;
    this.selectedId = sys.bodies[0]?.id || sys.entities[0]?.id || sys.stars[0]?.id || null;
    this.navHistory.push({
      systemId: sys.id,
      contextNodeId: `ctx_sys_${sys.id}`,
      label: sys.name,
      depthLabel: 'System',
      selectedId: this.selectedId,
      cameraPosition: [0, 75, 130],
      cameraTarget: [0, 0, 0],
      timestampMs: Date.now(),
    });
    if (this.isSecondaryOpen) this.renderSecondaryViewport();
    if (this.isEditOpen) this.renderEditPanel();
    if (this.isPaletteOpen) this.renderPalette();
    if (this.isFloatingBarOpen) this.renderFloatingBar();
  }

  public notifyEntitySpawned(entityId: string): void {
    if (this.isEditOpen && this.selectedId === entityId) {
      this.renderEditPanel();
    }
  }

  public clearSelection(): void {
    this.selectedId = null;
    this.witness.enabled = false;
    if (this.isEditOpen) this.renderEditPanel();
  }

  public setFloatingBarOpen(open: boolean): void {
    if (open) this.interfaceController.showHud();
    else this.interfaceController.hideHud();
  }

  public setEditOpen(open: boolean): void {
    if (open) this.interfaceController.openTool('studio');
    else this.interfaceController.closeTool('studio');
  }

  public setPaletteOpen(open: boolean): void {
    if (open) this.interfaceController.openTool('palette');
    else this.interfaceController.closeTool('palette');
  }

  public setAtlasOpen(open: boolean): void {
    if (open) this.interfaceController.openTool('atlas');
    else this.interfaceController.closeTool('atlas');
  }

  public dismissAll(): void {
    this.interfaceController.hideHud();
    this.aspectFrameEl.style.display = 'none';
    this.callbacks.onCloseAllUi();
  }

  public showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.style.display = 'block';
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.style.display = 'none';
      this.toastTimer = null;
    }, 2600);
  }

  private renderMapPopover(): void {
    if (this.activeMapPopover === 'none') {
      this.mapPopoverEl.innerHTML = '';
      return;
    }

    if (this.activeMapPopover === 'menu') {
      const systems = this.store.list();
      const saveState = this.store.getSaveState();
      this.mapPopoverEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div class="wb-pop-title">Map Library &amp; Persistence</div>
          <span class="wb-save-pill">${saveState.toUpperCase()}</span>
        </div>
        <label class="wb-pop-label">Open Saved Map or Location
          <select id="wb-bar-open-select" class="wb-bar-select" style="width:100%;">
            ${systems
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.id)}" ${s.id === this.activeSystem.id ? 'selected' : ''}>${escapeHtml(s.name)}${s.isCanon ? ' [CANON]' : ''}</option>`,
              )
              .join('')}
          </select>
        </label>
        <div class="wb-pop-actions" style="flex-wrap:wrap;">
          <button id="wb-bar-new-btn" class="wb-bar-btn" type="button">+ New Map</button>
          <button id="wb-bar-save-btn" class="wb-bar-btn" type="button">Save</button>
          <button id="wb-bar-saveas-btn" class="wb-bar-btn" type="button">Save As</button>
          <label class="wb-bar-btn" style="display:inline-flex;align-items:center;cursor:pointer;">Import<input id="wb-bar-import-file" type="file" accept=".json" style="display:none;"/></label>
          <button id="wb-bar-export-btn" class="wb-bar-btn" type="button">Export</button>
          <button id="wb-pop-close" class="wb-bar-btn" type="button">Close</button>
        </div>
      `;

      this.mapPopoverEl.querySelector('#wb-bar-open-select')?.addEventListener('change', (e) => {
        const id = (e.target as HTMLSelectElement).value;
        const target = this.store.get(id);
        this.interfaceController.closeTool('maps');
        this.callbacks.onSelectSystem(id);
        if (target) this.showToast(`Opened "${target.name}"`);
      });
      this.mapPopoverEl.querySelector('#wb-bar-new-btn')?.addEventListener('click', () => {
        this.activeMapPopover = 'new';
        this.renderMapPopover();
      });
      this.mapPopoverEl.querySelector('#wb-bar-save-btn')?.addEventListener('click', () => {
        if (this.activeSystem.isCanon) {
          this.activeMapPopover = 'saveas';
          this.renderMapPopover();
          this.showToast('Canon map is protected — save as a new map copy');
          return;
        }
        const res = this.store.save(this.activeSystem);
        if (res.ok) this.showToast(`Saved "${this.activeSystem.name}"`);
        else this.showToast(res.errors?.[0] || 'Save failed');
      });
      this.mapPopoverEl.querySelector('#wb-bar-saveas-btn')?.addEventListener('click', () => {
        this.activeMapPopover = 'saveas';
        this.renderMapPopover();
      });
      this.mapPopoverEl.querySelector('#wb-bar-import-file')?.addEventListener('change', async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        try {
          const res = this.store.importPackage(JSON.parse(await file.text()));
          if (res.ok && res.system) {
            this.interfaceController.closeTool('maps');
            this.callbacks.onSelectSystem(res.system.id);
            this.showToast(`Imported "${res.system.name}"`);
          } else {
            this.showToast(res.errors[0] || 'Invalid map JSON');
          }
        } catch {
          this.showToast('Failed to parse map JSON');
        }
      });
      this.mapPopoverEl.querySelector('#wb-bar-export-btn')?.addEventListener('click', () => {
        const pkg = this.store.exportPackage(this.activeSystem.id);
        if (!pkg) return;
        const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${this.activeSystem.id}.starsilk.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.showToast(`Exported "${this.activeSystem.name}"`);
      });
      this.mapPopoverEl.querySelector('#wb-pop-close')?.addEventListener('click', () => {
        this.interfaceController.closeTool('maps');
      });
      return;
    }

    if (this.activeMapPopover === 'new') {
      const templates = STAR_SYSTEM_TEMPLATES.filter((t) => !t.isCanon);
      this.mapPopoverEl.innerHTML = `
        <div class="wb-pop-title">Create New Map</div>
        <label class="wb-pop-label">Template
          <select id="wb-pop-tpl" class="wb-bar-select" style="width:100%;">
            ${templates.map((t) => `<option value="${t.id}">${t.label}</option>`).join('')}
          </select>
        </label>
        <label class="wb-pop-label">Map Name
          <input id="wb-pop-new-name" class="wb-pop-input" type="text" placeholder="Optional custom map name..." />
        </label>
        <div class="wb-pop-actions">
          <button id="wb-pop-create-ok" class="wb-bar-btn" type="button">Create &amp; Open</button>
          <button id="wb-pop-cancel" class="wb-bar-btn" type="button">Cancel</button>
        </div>
      `;
      this.mapPopoverEl.querySelector('#wb-pop-create-ok')?.addEventListener('click', () => {
        const tpl = (this.mapPopoverEl.querySelector('#wb-pop-tpl') as HTMLSelectElement).value as StarSystemTemplateId;
        const customName = (this.mapPopoverEl.querySelector('#wb-pop-new-name') as HTMLInputElement).value.trim() || undefined;
        const created = this.store.createFromTemplate(tpl, customName);
        this.interfaceController.closeTool('maps');
        this.callbacks.onSelectSystem(created.id);
        this.showToast(`Created & opened "${created.name}"`);
      });
      this.mapPopoverEl.querySelector('#wb-pop-cancel')?.addEventListener('click', () => {
        this.interfaceController.closeTool('maps');
      });
      return;
    }

    this.mapPopoverEl.innerHTML = `
      <div class="wb-pop-title">Save Map As</div>
      <label class="wb-pop-label">New Map Name
        <input id="wb-pop-saveas-name" class="wb-pop-input" type="text" value="${escapeHtml(this.activeSystem.name)} Copy" />
      </label>
      <div class="wb-pop-actions">
        <button id="wb-pop-saveas-ok" class="wb-bar-btn" type="button">Save Copy</button>
        <button id="wb-pop-cancel" class="wb-bar-btn" type="button">Cancel</button>
      </div>
    `;
    this.mapPopoverEl.querySelector('#wb-pop-saveas-ok')?.addEventListener('click', () => {
      const name = (this.mapPopoverEl.querySelector('#wb-pop-saveas-name') as HTMLInputElement).value.trim() || `${this.activeSystem.name} Copy`;
      const saved = this.store.saveAs(this.activeSystem, name);
      this.interfaceController.closeTool('maps');
      this.callbacks.onSelectSystem(saved.id);
      this.showToast(`Saved as "${saved.name}"`);
    });
    this.mapPopoverEl.querySelector('#wb-pop-cancel')?.addEventListener('click', () => {
      this.interfaceController.closeTool('maps');
    });
  }

  public getIsEditOpen(): boolean {
    return this.isEditOpen;
  }

  public openWorkspace(ws: WorkspaceModeId, openStudio = false): void {
    this.cgState.workspace = ws;
    if (openStudio) {
      this.interfaceController.openTool('studio');
    } else {
      this.interfaceController.enterOrdinaryWorkspace();
    }
  }

  public openNewMapPrompt(): void {
    this.activeMapPopover = 'new';
    this.interfaceController.openTool('maps');
  }

  public getSessionMeta(): { workspace: WorkspaceModeId; activeLens: SpatialLensId; historicalYear: number } {
    return {
      workspace: this.cgState.workspace,
      activeLens: this.cgState.activeLens,
      historicalYear: this.cgState.historicalYear,
    };
  }

  public applyThresholdPreferences(prefs: {
    qualityPreset: QualityPresetId;
    leftHanded: boolean;
    audioEnabled: boolean;
  }): void {
    this.renderGovernor.setPreset(prefs.qualityPreset);
    this.cgState.leftHanded = prefs.leftHanded;
    if (this.audio.enabled !== prefs.audioEnabled) {
      this.audio.toggle();
    }
  }

  public openStarKnifePrompt(_starId: string): void {
    const isCanon = this.activeSystem.isCanon;
    const collapsed = Boolean(this.activeSystem.locationMeta?.starCollapsed);
    this.interfaceController.openModal('star_knife');
    this.starKnifeEl.innerHTML = `
      <div style="font-size:13px;font-weight:700;color:#7dd3fc;margin-bottom:6px;">THE STAR KNIFE — STELLAR EXTRACTION</div>
      ${isCanon ? `
        <p style="font-size:12px;color:#fbbf24;margin:6px 0 12px;">
          Protected Canonical Scenario: The Unfallen Star survives in Fallenstar Prime. Switch to <strong>THE LAST LIGHT</strong> or an experimental copy to pull Starsilk.
        </p>
        <button id="sk-cancel" class="wb-b" type="button">Close</button>
      ` : collapsed ? `
        <p style="font-size:12px;color:#cbd5e1;margin:6px 0 12px;">
          Star has collapsed into a persistent Black Hole. System activity is halted.
        </p>
        <div style="display:flex;gap:8px;">
          <button id="sk-restore" class="wb-b" type="button" style="border-color:#38bdf8;">Restore Pre-Collapse Checkpoint</button>
          <button id="sk-cancel" class="wb-b" type="button">Close</button>
        </div>
      ` : `
        <p style="font-size:12px;color:#cbd5e1;margin:6px 0 12px;">
          Pulling Starsilk from the stellar center will <strong>immediately</strong> collapse the star into a Black Hole and destroy this system.
        </p>
        <div style="display:flex;gap:8px;">
          <button id="sk-confirm" class="wb-b" type="button" style="background:#3b0d18;border-color:#e11d48;color:#fecdd3;font-weight:700;">PULL STAR SILK</button>
          <button id="sk-cancel" class="wb-b" type="button">Cancel</button>
        </div>
      `}
    `;
    this.starKnifeEl.querySelectorAll('.wb-b').forEach((b) => {
      (b as HTMLElement).style.cssText += 'padding:6px 11px;border-radius:5px;border:1px solid #334155;background:#111827;color:#e2e8f0;cursor:pointer;font-size:12px;';
    });
    this.starKnifeEl.querySelector('#sk-cancel')?.addEventListener('click', () => {
      this.interfaceController.closeModal();
    });
    this.starKnifeEl.querySelector('#sk-confirm')?.addEventListener('click', () => {
      // R26/M18: refuse extraction while any canvas gesture (pinch, drag, gizmo) is still in flight.
      if (!this.touchEngine.canActivateStarKnife(true)) {
        this.showToast('Star Knife held: finish the current gesture first');
        return;
      }
      const wb = this.getWbScene();
      const sys = this.activeSystem;
      const counts = [sys.bodies.length, sys.entities.length, sys.locationMeta?.zipGates.length || 0] as const;
      // Cause & Consequence: staged sequence; bookkeeping happens at the moment of collapse.
      wb?.beginStarKnifeSequence(() => {
        this.ledger.recordCollapse(sys.name, counts[0], counts[1], counts[2]);
        this.audio.playCollapseTransient();
        this.store.save(sys);
        if (this.isEditOpen) this.renderEditPanel();
        if (this.isAtlasOpen) this.renderAtlasModal();
      });
      this.interfaceController.closeModal();
      if (this.isEditOpen) this.renderEditPanel();
      if (this.isAtlasOpen) this.renderAtlasModal();
    });
    this.starKnifeEl.querySelector('#sk-restore')?.addEventListener('click', () => {
      const wb = this.getWbScene();
      const restored = wb?.restorePreCollapseCheckpoint();
      if (restored) {
        this.activeSystem = restored;
        this.store.save(restored);
      }
      this.interfaceController.closeModal();
      if (this.isEditOpen) this.renderEditPanel();
    });
  }

  private renderFloatingBar(): void {
    const isCanon = this.activeSystem.isCanon;
    const wb = this.getWbScene();
    const pb = isCanon
      ? this.callbacks.getCanonPlayback?.() || { playing: false, speed: 1 }
      : wb?.getPlayback() || { playing: true, speed: 1, simTime: 0 };

    this.floatingBarEl.innerHTML = `
      <span class="hud-drag-grip" title="Drag to move HUD" aria-label="Drag HUD">⋮⋮</span>
      <span class="fb-transport" role="group" aria-label="Playback">
        <button id="fb-restart" class="fb-b" type="button" title="Restart from the beginning" aria-label="Restart">⏮</button>
        <button id="fb-slower" class="fb-b" type="button" title="Slower" aria-label="Slower">◀◀</button>
        <button id="fb-play" class="fb-b" type="button" aria-label="${pb.playing ? 'Pause' : 'Play'}">${pb.playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button id="fb-faster" class="fb-b" type="button" title="Faster" aria-label="Faster">▶▶</button>
        <span id="fb-speed" class="fb-speed" aria-live="polite" title="Playback speed">${formatSpeed(pb.speed)}</span>
      </span>
      <button id="fb-maps" class="fb-b" type="button">Maps</button>
      <button id="fb-overview" class="fb-b" type="button">Overview</button>
      ${isCanon ? '<button id="fb-telemetry" class="fb-b" type="button">Telemetry</button>' : ''}
      ${this.cgState.stylusMode ? '<button id="fb-pen" class="fb-b" type="button" aria-pressed="true" style="border-color:#7bf4ff;color:#7bf4ff;">Pen: ON</button>' : ''}
      <button id="fb-edit" class="fb-b" type="button">Studio</button>
      <button id="fb-tools" class="fb-b" type="button">Tools</button>
      <button id="fb-fullscreen" class="fb-b" type="button">${this.isFullscreenActive() ? 'Exit Full' : 'Fullscreen'}</button>
      <button id="fb-menu" class="fb-b" type="button">Menu</button>
      <button id="fb-hide" class="fb-b" type="button">Hide HUD</button>
    `;
    this.floatingBarEl.querySelectorAll('.fb-b').forEach((b) => {
      (b as HTMLElement).style.cssText =
        'background:#111827;color:#e2e8f0;border:1px solid #263244;border-radius:999px;padding:7px 12px;min-height:38px;font-size:12px;cursor:pointer;white-space:nowrap;';
    });
    const setSpeed = (dir: -1 | 1) => {
      const next = stepSpeed(pb.speed, dir);
      if (isCanon && this.callbacks.onSetCanonSpeed) this.callbacks.onSetCanonSpeed(next);
      else wb?.setPlayback(pb.playing, next);
      this.showToast(`Speed ${formatSpeed(next)}`);
      this.renderFloatingBar();
    };
    this.floatingBarEl.querySelector('#fb-slower')?.addEventListener('click', () => setSpeed(-1));
    this.floatingBarEl.querySelector('#fb-faster')?.addEventListener('click', () => setSpeed(1));
    this.floatingBarEl.querySelector('#fb-restart')?.addEventListener('click', () => {
      if (isCanon && this.callbacks.onRestartCanon) this.callbacks.onRestartCanon();
      else wb?.restartTimeline();
      this.showToast('Restarted from the beginning');
      this.renderFloatingBar();
    });
    this.floatingBarEl.querySelector('#fb-play')?.addEventListener('click', () => {
      if (isCanon && this.callbacks.onToggleCanonPlay) {
        this.callbacks.onToggleCanonPlay();
      } else {
        wb?.setPlayback(!pb.playing);
      }
      this.renderFloatingBar();
    });
    this.floatingBarEl.querySelector('#fb-maps')?.addEventListener('click', () => {
      this.activeMapPopover = 'menu';
      this.interfaceController.openTool('maps');
    });
    this.floatingBarEl.querySelector('#fb-overview')?.addEventListener('click', () => {
      if (isCanon && this.callbacks.onCanonOverview) {
        this.callbacks.onCanonOverview();
      } else if (wb) {
        wb.cameraDirector.state.aimId = null;
        wb.cameraDirector.state.anchorId = null;
        wb.camera.position.set(0, 75, 130);
        wb.controls.target.set(0, 0, 0);
      }
    });
    this.floatingBarEl.querySelector('#fb-telemetry')?.addEventListener('click', () => {
      this.interfaceController.openTool('telemetry');
    });
    this.floatingBarEl.querySelector('#fb-pen')?.addEventListener('click', () => {
      this.setStylusMode(false);
    });
    this.floatingBarEl.querySelector('#fb-edit')?.addEventListener('click', () => {
      this.interfaceController.openTool('studio');
    });
    this.floatingBarEl.querySelector('#fb-tools')?.addEventListener('click', () => {
      this.interfaceController.openTool('palette');
    });
    this.floatingBarEl.querySelector('#fb-fullscreen')?.addEventListener('click', () => {
      void this.toggleFullscreen();
    });
    this.floatingBarEl.querySelector('#fb-menu')?.addEventListener('click', () => {
      this.callbacks.onReturnToMenu?.();
    });
    this.floatingBarEl.querySelector('#fb-hide')?.addEventListener('click', () => {
      this.interfaceController.hideHud();
    });
  }

  private renderPalette(): void {
    const systems = this.store.list();
    this.paletteEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="hud-drag-grip" title="Drag to move" aria-label="Drag Tools">⋮⋮</span>
          <strong style="letter-spacing:0.08em;color:#7dd3fc;">STARSILK: THE LIVING ALL — COMMAND PALETTE</strong>
        </div>
        <button id="wb-pal-close" type="button" style="background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:4px;padding:2px 8px;cursor:pointer;">Esc</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
        <button id="wb-cmd-edit" type="button" class="wb-btn">Studio (E)</button>
        <button id="wb-cmd-maps" type="button" class="wb-btn">Map Library</button>
        <button id="wb-cmd-atlas" type="button" class="wb-btn">Atlas (M)</button>
        <button id="wb-cmd-2d" type="button" class="wb-btn">2D Map</button>
        <button id="wb-cmd-2nd" type="button" class="wb-btn">2nd View</button>
        <button id="wb-cmd-crosshair" type="button" class="wb-btn">Crosshair</button>
        <button id="wb-cmd-witness" type="button" class="wb-btn">${this.witness.enabled ? 'Witness: ON' : 'Witness'}</button>
        <button id="wb-cmd-sound" type="button" class="wb-btn">${this.audio.enabled ? 'Sound: ON' : 'Sound: OFF'}</button>
        <button id="wb-cmd-hud" type="button" class="wb-btn">Telemetry</button>
        <a href="./draxis.html" class="wb-btn" style="text-decoration:none;">DRAXIS (65)</a>
        <button id="wb-cmd-fullscreen" type="button" class="wb-btn">${this.isFullscreenActive() ? 'Exit Fullscreen' : 'Fullscreen (F)'}</button>
        <button id="wb-cmd-reset-layout" type="button" class="wb-btn">Reset HUD Layout</button>
        <button id="wb-cmd-png" type="button" class="wb-btn">Capture PNG</button>
      </div>
      <div style="font-size:11px;color:#94a3b8;margin-bottom:4px;">Switch Star System / Showcase Location:</div>
      <div style="display:flex;flex-direction:column;gap:4px;max-height:200px;overflow-y:auto;">
        ${systems.map((s) => `
          <button class="wb-sys-jump" data-id="${s.id}" type="button" style="text-align:left;background:${s.id === this.activeSystem.id ? '#0c2740' : '#0f172a'};color:#e2e8f0;border:1px solid #1e293b;border-radius:4px;padding:6px 8px;cursor:pointer;">
            ${s.name} <span style="float:right;font-size:10px;color:${s.isCanon ? '#34d399' : '#fbbf24'}">${s.isCanon ? 'CANON' : 'LOCATION / EXP'}</span>
          </button>
        `).join('')}
      </div>
    `;
    this.paletteEl.querySelectorAll('.wb-btn').forEach((b) => {
      (b as HTMLElement).style.cssText += 'background:#111827;color:#e2e8f0;border:1px solid #263244;border-radius:4px;padding:6px 10px;font-size:12px;cursor:pointer;';
    });
    this.paletteEl.querySelector('#wb-pal-close')?.addEventListener('click', () => this.interfaceController.closeTool('palette'));
    this.paletteEl.querySelector('#wb-cmd-edit')?.addEventListener('click', () => this.interfaceController.openTool('studio'));
    this.paletteEl.querySelector('#wb-cmd-maps')?.addEventListener('click', () => {
      this.activeMapPopover = 'menu';
      this.interfaceController.openTool('maps');
    });
    this.paletteEl.querySelector('#wb-cmd-atlas')?.addEventListener('click', () => this.interfaceController.openTool('atlas'));
    this.paletteEl.querySelector('#wb-cmd-2d')?.addEventListener('click', () => this.interfaceController.openTool('emergency_2d'));
    this.paletteEl.querySelector('#wb-cmd-2nd')?.addEventListener('click', () => this.interfaceController.openTool('secondary_view'));
    this.paletteEl.querySelector('#wb-cmd-crosshair')?.addEventListener('click', () => this.setPrecisionCrosshair(true));
    this.paletteEl.querySelector('#wb-cmd-witness')?.addEventListener('click', () => {
      this.witness.enabled = !this.witness.enabled;
      const wb = this.getWbScene();
      if (!this.witness.enabled && wb) {
        wb.cameraDirector.state.aimId = null;
        wb.cameraDirector.state.anchorId = null;
      } else if (wb) {
        const tgt = this.witness.nextTarget(this.activeSystem);
        if (tgt) wb.cameraDirector.state.aimId = tgt.id;
      }
      this.renderPalette();
    });
    this.paletteEl.querySelector('#wb-cmd-sound')?.addEventListener('click', () => {
      this.audio.toggle();
      this.renderPalette();
    });
    this.paletteEl.querySelector('#wb-cmd-hud')?.addEventListener('click', () => this.interfaceController.openTool('telemetry'));
    this.paletteEl.querySelector('#wb-cmd-fullscreen')?.addEventListener('click', () => {
      void this.toggleFullscreen();
    });
    this.paletteEl.querySelector('#wb-cmd-reset-layout')?.addEventListener('click', () => {
      this.draggableHandles.forEach((h) => h.resetPosition());
      this.showToast('HUD positions reset to defaults');
    });
    this.paletteEl.querySelector('#wb-cmd-png')?.addEventListener('click', () => {
      this.interfaceController.closeTool('palette');
      this.getWbScene()?.capturePng();
    });
    this.paletteEl.querySelectorAll('.wb-sys-jump').forEach((b) => {
      b.addEventListener('click', () => {
        this.setPaletteOpen(false);
        this.callbacks.onSelectSystem((b as HTMLElement).dataset.id!);
      });
    });
  }

  private renderEditPanel(): void {
    const sys = this.activeSystem;
    const isCanon = sys.isCanon;
    const systems = this.store.list();
    const selBody = sys.bodies.find((b) => b.id === this.selectedId);
    const selEnt = sys.entities.find((e) => e.id === this.selectedId);
    const selStar = sys.stars.find((s) => s.id === this.selectedId);
    const wb = this.getWbScene();
    const gates = sys.locationMeta?.zipGates || [];

    this.editPanelEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div style="display:flex;align-items:center;gap:4px;">
          <span class="hud-drag-grip" title="Drag to move" aria-label="Drag Studio">⋮⋮</span>
          <strong style="color:#7dd3fc;letter-spacing:0.06em;">THE LIVING ALL — STUDIO</strong>
        </div>
        <div style="display:flex;gap:4px;">
          <button id="wb-undo" class="wb-b" ${this.undoStack.canUndo() ? '' : 'disabled'}>Undo</button>
          <button id="wb-redo" class="wb-b" ${this.undoStack.canRedo() ? '' : 'disabled'}>Redo</button>
          <button id="wb-close-edit" class="wb-b">Close</button>
        </div>
      </div>

      <div class="wb-sec">
        <div class="wb-h">Location / Star System</div>
        <select id="wb-sys-select" class="wb-in">
          ${systems.map((s) => `<option value="${s.id}" ${s.id === sys.id ? 'selected' : ''}>${s.name} ${s.isCanon ? '[CANON]' : ''}</option>`).join('')}
        </select>
        <div style="display:flex;gap:4px;">
          <select id="wb-tpl-select" class="wb-in" style="flex:1;">
            ${STAR_SYSTEM_TEMPLATES.filter((t) => !t.isCanon).map((t) => `<option value="${t.id}">${t.label}</option>`).join('')}
          </select>
          <button id="wb-new-sys" class="wb-b">+ New</button>
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button id="wb-dup-sys" class="wb-b">Duplicate</button>
          <button id="wb-fork-diff" class="wb-b">Fork &amp; Diff</button>
          <button id="wb-save-sys" class="wb-b" ${isCanon ? 'disabled' : ''}>Save</button>
          <button id="wb-saveas-sys" class="wb-b">Save As</button>
          <button id="wb-reload-sys" class="wb-b" ${isCanon ? 'disabled' : ''}>Reload</button>
          <button id="wb-close-sys" class="wb-b" ${isCanon ? 'disabled' : ''}>Close System</button>
          <button id="wb-del-sys" class="wb-b" ${isCanon ? 'disabled' : ''}>Delete</button>
          <button id="wb-atlas-btn" class="wb-b">Atlas (M)</button>
          <button id="wb-sound-btn" class="wb-b">${this.audio.enabled ? 'Sound: ON' : 'Sound: OFF'}</button>
          <button id="wb-exp-sys" class="wb-b">Export JSON</button>
          <label class="wb-b" style="cursor:pointer;">Import<input id="wb-imp-sys" type="file" accept=".json" style="display:none;"/></label>
        </div>
        ${this.lastForkDiffSummary ? `<div style="font-size:10px;color:#7dd3fc;background:#0b1526;padding:4px 6px;border-radius:4px;">${this.lastForkDiffSummary}</div>` : ''}
        <div id="wb-saveas-row" style="display:none;gap:4px;">
          <input id="wb-saveas-name" class="wb-in" type="text" placeholder="New Star System name..." style="flex:1;" />
          <button id="wb-saveas-ok" class="wb-b" type="button">Confirm</button>
        </div>
        <select id="wb-render-prof" class="wb-in">
          ${RENDER_PROFILES.map((p) => `<option value="${p.id}" ${wb?.getRenderProfile() === p.id ? 'selected' : ''}>Render: ${p.label}</option>`).join('')}
        </select>
        ${isCanon ? `<div style="color:#fbbf24;font-size:11px;">Canon Fallenstar Prime is protected. Switch to a Showcase or click New/Duplicate.</div>` : ''}
      </div>

      ${!isCanon ? `
      <div class="wb-sec">
        <div class="wb-h">Set &amp; Cosmological Assets</div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button id="wb-add-planet" class="wb-b">+ Planet</button>
          <button id="wb-add-moon" class="wb-b">+ Moon</button>
          <button id="wb-add-drk" class="wb-b">+ Drakken</button>
          <button id="wb-add-ship" class="wb-b">+ Ship</button>
          <button id="wb-add-plat" class="wb-b">+ Platform</button>
          <button id="wb-add-shard" class="wb-b">+ Shardling</button>
          <button id="wb-add-gate" class="wb-b">+ Zip Gate</button>
          <label class="wb-b" style="cursor:pointer;">+ Durable GLB<input id="wb-imp-glb" type="file" accept=".glb" style="display:none;"/></label>
        </div>
        <select id="wb-drk-pick" class="wb-in">
          ${DRAXIS_REGISTRY.map((d) => `<option value="${d.id}">${d.code} ${d.name} (${d.family})</option>`).join('')}
        </select>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button id="wb-starknife-btn" class="wb-b" style="border-color:#38bdf8;">Star Knife (Shift+X)</button>
          ${gates.length >= 2 && sys.entities.length >= 1 ? `<button id="wb-hookshot-trav" class="wb-b">Hookshot Traverse</button>` : ''}
        </div>
      </div>

      <div class="wb-sec">
        <div class="wb-h">Scene Hierarchy (${sys.stars.length}S / ${sys.bodies.length}B / ${sys.entities.length}E / ${gates.length}G)</div>
        <div style="max-height:110px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;">
          ${[
            ...sys.stars.map((s) => ({ id: s.id, label: `★ ${s.name}` })),
            ...sys.bodies.map((b) => ({ id: b.id, label: `${b.kind === 'moon' ? '☾' : '●'} ${b.name}` })),
            ...sys.entities.map((e) => ({ id: e.id, label: `◆ ${e.name}` })),
            ...gates.map((g) => ({ id: g.id, label: `◎ ${g.name} [${g.state}]` })),
          ].map((o) => `
            <button class="wb-sel-btn" data-id="${o.id}" type="button" style="text-align:left;background:${o.id === this.selectedId ? '#0c2740' : '#0b1120'};color:#e2e8f0;border:1px solid #1e293b;border-radius:4px;padding:4px 7px;cursor:pointer;font-size:11px;">
              ${o.label}
            </button>
          `).join('')}
        </div>
      </div>

      ${selStar ? `
      <div class="wb-sec">
        <div class="wb-h">Star Inspector: ${selStar.name}</div>
        <label>Spectral Class <select id="wb-star-cls" class="wb-in">
          ${(['Unfallen', 'O', 'B', 'A', 'F', 'G', 'K', 'M'] as StarSpectralClass[]).map((c) => `<option value="${c}" ${c === selStar.spectralClass ? 'selected' : ''}>${c}</option>`).join('')}
        </select></label>
        <label>Radius <input id="wb-star-rad" class="wb-in" type="number" step="0.5" value="${selStar.radius}" /></label>
      </div>` : ''}

      ${selBody ? (() => {
        const orb = computeOsculatingOrbit(selBody, sys.stars[0]?.radius || 10);
        return `
      <div class="wb-sec">
        <div class="wb-h">Body Inspector: ${selBody.name}</div>
        <div style="font-size:10px;font-family:monospace;color:${orb.status === 'bound' ? '#6ee7b7' : '#f87171'};background:#09111e;padding:4px 6px;border-radius:4px;">
          Orbit [${orb.status.toUpperCase()}] a=${orb.semiMajorAxis} · q=${orb.periapsis} · Q=${orb.apoapsis} · e=${orb.eccentricity} · T=${orb.periodSec}s
        </div>
        <label>Type <select id="wb-body-type" class="wb-in">
          ${(['terrestrial', 'gas_giant', 'rocky', 'cryo_ice', 'volcanic', 'oceanic', 'inhabited'] as PlanetTemplateType[]).map((t) => `<option value="${t}" ${t === selBody.planetType ? 'selected' : ''}>${t}</option>`).join('')}
        </select></label>
        <label>Scar (0-1) <input id="wb-body-scar" class="wb-in" type="number" step="0.1" min="0" max="1" value="${selBody.scarLevel}" /></label>
        <button id="wb-del-obj" class="wb-b" style="border-color:#7f1d1d;color:#fecdd3;">Delete Body</button>
      </div>`;
      })() : ''}

      ${selEnt ? `
      <div class="wb-sec">
        <div class="wb-h">Entity Inspector: ${selEnt.name}</div>
        <div style="display:flex;gap:4px;">
          <button class="wb-gizmo wb-b" data-g="translate">Move</button>
          <button class="wb-gizmo wb-b" data-g="rotate">Rotate</button>
          <button class="wb-gizmo wb-b" data-g="scale">Scale</button>
        </div>
        <label>Coord Frame <select id="wb-ent-frame" class="wb-in">
          ${(['world', 'parent-local', 'orbital', 'surface-latlon'] as WorldbuilderCoordFrame[]).map((f) => `<option value="${f}" ${f === selEnt.coordFrame ? 'selected' : ''}>${f}</option>`).join('')}
        </select></label>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">
          <label>X/Lat <input id="wb-px" class="wb-in" type="number" step="0.5" value="${selEnt.position[0]}" /></label>
          <label>Y/Lon <input id="wb-py" class="wb-in" type="number" step="0.5" value="${selEnt.position[1]}" /></label>
          <label>Z/Alt <input id="wb-pz" class="wb-in" type="number" step="0.5" value="${selEnt.position[2]}" /></label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          <label>Scale <input id="wb-escale" class="wb-in" type="number" step="0.1" min="0.05" value="${selEnt.scale}" /></label>
          <label>Effect Int <input id="wb-efx" class="wb-in" type="number" step="0.1" min="0" max="3" value="${selEnt.effectIntensity}" /></label>
        </div>
        <div style="display:flex;gap:4px;">
          <button id="wb-dup-obj" class="wb-b">Duplicate</button>
          <button id="wb-del-obj" class="wb-b" style="border-color:#7f1d1d;color:#fecdd3;">Delete</button>
        </div>
        ${(() => {
          const entAnim = this.getWbScene()?.getEntityAnimator(selEnt.id) ?? null;
          if (!entAnim) return '';
          const cap = entAnim.getRigCapabilityReport();
          const curSem = entAnim.getState();
          const curLod = entAnim.getAnimationLod();
          const scrubPct = Math.round(entAnim.getNormalizedTime() * 100);
          return `
          <div style="margin-top:6px;padding-top:6px;border-top:1px solid #1e293b;display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
              <span style="font-size:10px;font-weight:700;color:#38bdf8;letter-spacing:0.06em;text-transform:uppercase;">Living Articulation</span>
              <span style="font-size:10px;color:#94a3b8;">${escapeHtml(cap.animationSource)} · ${cap.articulatedNodeCount} nodes</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">
              <button id="wb-anim-toggle" class="wb-b" type="button" style="min-height:36px;">${entAnim.getPlaying() ? 'Pause' : 'Play'}</button>
              <button id="wb-anim-restart" class="wb-b" type="button" style="min-height:36px;">Restart</button>
              <button id="wb-anim-rest" class="wb-b" type="button" style="min-height:36px;">Rest Pose</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <label>Behavior State
                <select id="wb-anim-state" class="wb-in">
                  ${ALL_SEMANTIC_STATES.map((s) => `<option value="${s}" ${s === curSem ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </label>
              <label>Anim LOD
                <select id="wb-anim-lod" class="wb-in">
                  <option value="high_fidelity" ${curLod === 'high_fidelity' ? 'selected' : ''}>High Fidelity</option>
                  <option value="balanced" ${curLod === 'balanced' ? 'selected' : ''}>Balanced</option>
                  <option value="low_resource" ${curLod === 'low_resource' ? 'selected' : ''}>Low Resource</option>
                </select>
              </label>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;align-items:center;">
              <label>Speed (${entAnim.getSpeed().toFixed(2)}x)
                <input id="wb-anim-speed" type="range" min="0.25" max="2.5" step="0.25" value="${entAnim.getSpeed()}" style="width:100%;" />
              </label>
              <label>Scrub (${scrubPct}%)
                <input id="wb-anim-scrub" type="range" min="0" max="100" step="1" value="${scrubPct}" style="width:100%;" />
              </label>
            </div>
            ${cap.knownLimitations[0] ? `<div style="font-size:10px;color:#94a3b8;line-height:1.35;">${escapeHtml(cap.knownLimitations[0])}</div>` : ''}
          </div>`;
        })()}
      </div>` : ''}

      <div class="wb-sec">
        <div class="wb-h">Production Director (${this.activeProduction.shots.length} Shots)</div>
        <div style="display:flex;gap:4px;">
          <select id="wb-shot-aspect" class="wb-in" style="flex:1;">
            ${(['16:9', '4:3', '9:16', '1:1'] as ShotAspectRatio[]).map((r) => `<option value="${r}">Aspect: ${r}</option>`).join('')}
          </select>
          <button id="wb-shot-add" class="wb-b">+ Capture Shot</button>
        </div>
        <div style="max-height:95px;overflow-y:auto;display:flex;flex-direction:column;gap:3px;">
          ${this.activeProduction.shots.map((sh) => `
            <button class="wb-shot-jump wb-b" data-sid="${sh.id}" type="button" style="text-align:left;">
              ${sh.title} (${sh.aspectRatio})
            </button>
          `).join('')}
        </div>
        <div style="display:flex;gap:4px;">
          <button id="wb-prod-export" class="wb-b">Export Production</button>
          <button id="wb-cam-mode-btn" class="wb-b">Play Sequence</button>
        </div>
      </div>
      ` : ''}
      ${renderCartographerSectionHtml(
        this.activeSystem,
        this.store.list(),
        this.selectedId,
        this.cgState,
        this.layerManager,
        this.navHistory,
        this.fieldbook,
        this.extensions,
        this.renderGovernor,
      )}
    `;

    this.editPanelEl.querySelectorAll('.wb-sec').forEach((s) => {
      (s as HTMLElement).style.cssText = 'border:1px solid #1e293b;border-radius:6px;padding:8px;background:#070b12;display:flex;flex-direction:column;gap:6px;';
    });
    this.editPanelEl.querySelectorAll('.wb-h').forEach((h) => {
      (h as HTMLElement).style.cssText = 'font-size:11px;font-weight:700;text-transform:uppercase;color:#7dd3fc;letter-spacing:0.06em;';
    });
    this.editPanelEl.querySelectorAll('.wb-in').forEach((i) => {
      (i as HTMLElement).style.cssText += 'width:100%;background:#0b101b;color:#e2e8f0;border:1px solid #263244;border-radius:4px;padding:4px 6px;font-size:11px;';
    });
    this.editPanelEl.querySelectorAll('.wb-b').forEach((b) => {
      (b as HTMLElement).style.cssText += 'background:#111827;color:#e2e8f0;border:1px solid #263244;border-radius:4px;padding:4px 8px;font-size:11px;cursor:pointer;';
    });

    this.bindEditEvents();
    this.bindCartographerEvents();
  }

  private bindCartographerEvents(): void {
    const el = this.editPanelEl;
    const wb = this.getWbScene();

    el.querySelectorAll('.cg-ws-btn').forEach((b) => {
      b.addEventListener('click', () => {
        this.cgState.workspace = (b as HTMLElement).dataset.ws as WorkspaceModeId;
        this.renderEditPanel();
      });
    });

    el.querySelector('#cg-lens-sel')?.addEventListener('change', (e) => {
      const lensId = (e.target as HTMLSelectElement).value as SpatialLensId;
      this.applySpatialLens(lensId);
    });

    el.querySelector('#cg-rep-sel')?.addEventListener('change', (e) => {
      this.cgState.representation = (e.target as HTMLSelectElement).value as MapRepresentationId;
      this.showToast(`Representation: ${this.cgState.representation}`);
    });

    el.querySelector('#cg-nav-back')?.addEventListener('click', () => {
      const wp = this.navHistory.back();
      if (wp) {
        this.callbacks.onSelectSystem(wp.systemId);
        this.showToast(`Back to ${wp.label}`);
      }
    });

    el.querySelector('#cg-nav-fwd')?.addEventListener('click', () => {
      const wp = this.navHistory.forward();
      if (wp) {
        this.callbacks.onSelectSystem(wp.systemId);
        this.showToast(`Forward to ${wp.label}`);
      }
    });

    el.querySelector('#cg-search-in')?.addEventListener('input', (e) => {
      this.cgState.searchQuery = (e.target as HTMLInputElement).value;
      this.renderEditPanel();
      const inp = el.querySelector('#cg-search-in') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    el.querySelectorAll('.cg-search-hit').forEach((b) => {
      b.addEventListener('click', () => {
        this.selectedId = (b as HTMLElement).dataset.id!;
        wb?.selectObject(this.selectedId);
        this.renderEditPanel();
      });
    });

    el.querySelectorAll('.cg-layer-chk').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const lid = (chk as HTMLElement).dataset.lid!;
        this.layerManager.setLayerVisibility(lid, (e.target as HTMLInputElement).checked);
      });
    });

    el.querySelector('#cg-layer-save-preset')?.addEventListener('click', () => {
      const preset = this.layerManager.savePreset(`${this.activeSystem.name} Layers`);
      this.showToast(`Saved layer preset "${preset.name}"`);
    });

    el.querySelector('#cg-meas-dist')?.addEventListener('click', () => {
      const ent = this.activeSystem.entities.find((x) => x.id === this.selectedId);
      const targetPos: [number, number, number] = ent ? ent.position : [18, 0, 12];
      const meas = measureDistance([0, 0, 0], targetPos, 'compressed_visual');
      this.cgState.measurements.push(meas);
      this.showToast(`Measured ${meas.value} ${meas.unit}`);
      this.renderEditPanel();
    });

    el.querySelector('#cg-stylus-toggle')?.addEventListener('click', () => {
      this.setStylusMode(!this.cgState.stylusMode);
    });

    el.querySelector('#cg-add-note')?.addEventListener('click', () => {
      this.cgState.annotations.push({
        id: `ann_${Date.now()}`,
        title: `Survey Note #${this.cgState.annotations.length + 1}`,
        kind: 'point',
        inputSource: 'touch',
        points: [[0, 0, 0]],
        colorHex: '#38bdf8',
        note: `Recorded in ${this.activeSystem.name}`,
        createdAt: new Date().toISOString(),
      });
      this.showToast('Added spatial survey annotation');
      this.syncAnnotationOverlays();
      this.renderEditPanel();
    });

    el.querySelector('#cg-fb-save')?.addEventListener('click', () => {
      const pos: [number, number, number] = wb
        ? [wb.camera.position.x, wb.camera.position.y, wb.camera.position.z]
        : [0, 75, 130];
      const tgt: [number, number, number] = wb
        ? [wb.controls.target.x, wb.controls.target.y, wb.controls.target.z]
        : [0, 0, 0];
      const saved = this.fieldbook.saveEntry({
        title: `${this.activeSystem.name} Survey`,
        systemId: this.activeSystem.id,
        contextNodeId: `ctx_sys_${this.activeSystem.id}`,
        historicalYear: this.cgState.historicalYear,
        cameraPosition: pos,
        cameraTarget: tgt,
        selectedEntityId: this.selectedId,
        activeLens: this.cgState.activeLens,
        visibleLayerIds: this.layerManager.listLayers().filter((l) => l.visible).map((l) => l.id),
        annotations: this.cgState.annotations,
        measurements: this.cgState.measurements,
        sourceRefs: [this.activeSystem.isCanon ? 'Starsilk Canon Baseline' : 'Working Map'],
        notes: 'Saved from Cartographer Edition',
      });
      this.showToast(`Fieldbook saved: ${saved.title}`);
      this.renderEditPanel();
    });

    el.querySelectorAll('.cg-fb-load').forEach((b) => {
      b.addEventListener('click', () => {
        const entry = this.fieldbook.get((b as HTMLElement).dataset.fid!);
        if (!entry) return;
        this.cgState.historicalYear = entry.historicalYear;
        this.applySpatialLens(entry.activeLens);
        if (wb) {
          wb.camera.position.set(...entry.cameraPosition);
          wb.controls.target.set(...entry.cameraTarget);
        }
        this.cgState.annotations = entry.annotations.map((a) => ({
          ...a,
          points: a.points.map((p) => [...p] as [number, number, number]),
          pressures: a.pressures ? [...a.pressures] : undefined,
        }));
        this.cgState.measurements = entry.measurements.map((m) => ({ ...m, points: m.points.map((p) => [...p] as [number, number, number]) }));
        this.syncAnnotationOverlays();
        this.showToast(`Restored Fieldbook "${entry.title}"`);
      });
    });

    el.querySelector('#cg-crosshair-btn')?.addEventListener('click', () => {
      this.setPrecisionCrosshair(!this.cgState.precisionCrosshair);
      this.renderEditPanel();
    });

    el.querySelector('#cg-snap-in')?.addEventListener('change', (e) => {
      this.cgState.snapGridSize = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
    });

    el.querySelector('#cg-regen-unlocked')?.addEventListener('click', () => {
      if (this.activeSystem.isCanon) return;
      const res = regenerateUnlockedSystemComponents(this.activeSystem, Date.now() % 100000);
      this.activeSystem = res.updated as LivingAllExtendedSystem;
      this.callbacks.onSystemMutated(this.activeSystem);
      this.showToast(`Regenerated ${res.regeneratedCount} bodies (${res.preservedLockedCount} locked kept)`);
      this.renderEditPanel();
    });

    el.querySelector('#cg-ext-file')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const res = this.extensions.registerPackage(JSON.parse(await file.text()));
        if (res.ok && res.pkg) {
          this.showToast(`Loaded extension "${res.pkg.name}"`);
          this.renderEditPanel();
        } else {
          this.showToast(res.errors[0] || 'Invalid extension');
        }
      } catch {
        this.showToast('Failed to parse extension JSON');
      }
    });

    el.querySelectorAll('.cg-ext-place').forEach((b) => {
      b.addEventListener('click', () => {
        if (this.activeSystem.isCanon) return;
        const cat = this.extensions.listCategories().find((c) => c.id === (b as HTMLElement).dataset.cid);
        if (!cat) return;
        const snapped = snapPositionToGrid([12, 2, -10], this.cgState.snapGridSize);
        this.activeSystem.entities.push({
          id: `ext_${cat.id}_${Date.now()}`,
          name: cat.label,
          kind: cat.baseKind,
          assetId: cat.baseKind === 'platform' ? 'starsilk_platform_anchor' : 'starsilk_cruiser',
          coordFrame: 'world',
          position: snapped,
          rotationDeg: [0, 0, 0],
          scale: cat.defaultScale,
          effectEnabled: false,
          effectIntensity: 1,
          effectReach: 1,
          visible: true,
          locked: false,
        });
        this.callbacks.onSystemMutated(this.activeSystem);
        this.showToast(`Placed ${cat.label}`);
        this.renderEditPanel();
      });
    });

    el.querySelector('#cg-hist-year')?.addEventListener('input', (e) => {
      this.cgState.historicalYear = Number((e.target as HTMLInputElement).value);
      this.renderEditPanel();
    });

    el.querySelector('#cg-cmp-sys')?.addEventListener('change', (e) => {
      this.cgState.compareTargetId = (e.target as HTMLSelectElement).value;
      this.renderEditPanel();
    });

    el.querySelector('#cg-qual-sel')?.addEventListener('change', (e) => {
      const q = (e.target as HTMLSelectElement).value as QualityPresetId;
      this.renderGovernor.setPreset(q, { userInitiated: true, nowMs: performance.now() });
      this.showToast(`Quality preset: ${q}`);
      this.renderEditPanel();
    });

    el.querySelector('#cg-qual-auto')?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.renderGovernor.setAutoAdapt(on);
      this.showToast(`Auto-adapt ${on ? 'on' : 'off'}`);
    });

    el.querySelector('#cg-interchange-exp')?.addEventListener('click', () => {
      const pkg = exportSpatialInterchange(
        this.activeSystem,
        this.cgState.explicitRoutes,
        this.fieldbook.list(this.activeSystem.id),
        loadProductions(),
      );
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.activeSystem.id}.interchange.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast('Exported Spatial Interchange v1');
    });

    el.querySelector('#cg-atlas-pub-exp')?.addEventListener('click', () => {
      const html = exportStandaloneAtlasHtml({
        system: this.activeSystem,
        title: `${this.activeSystem.name} — Portable Atlas`,
        authorNote: 'Read-only portable atlas exported from Starsilk: The Living All — Cartographer Edition.',
        annotations: this.cgState.annotations,
        historicalRecords: CANON_FALLENSTAR_ERAS,
      });
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.activeSystem.id}.atlas.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast('Exported Read-Only Atlas (.html)');
    });

    el.querySelector('#cg-interchange-imp')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const res = validateAndImportSpatialInterchange(JSON.parse(await file.text()));
        if (res.ok && res.pkg) {
          const imported = this.store.importPackage({
            schema: 'starsilk-scene-package/1',
            exportedAt: res.pkg.exportedAt,
            system: res.pkg.system,
          });
          if (imported.ok && imported.system) {
            this.callbacks.onSelectSystem(imported.system.id);
            this.showToast(`Imported interchange "${imported.system.name}"`);
          }
        } else {
          this.showToast(res.errors[0] || 'Invalid interchange package');
        }
      } catch {
        this.showToast('Failed to parse interchange JSON');
      }
    });
  }

  private registerCartographerCommands(): void {
    this.commandRegistry.registerAll([
      {
        id: 'toggle_studio',
        label: 'Toggle Studio',
        shortLabel: 'Studio',
        category: 'workspace',
        shortcut: 'E',
        execute: () => this.setEditOpen(!this.isEditOpen),
      },
      {
        id: 'ws_survey',
        label: 'Survey Workspace',
        shortLabel: 'Survey',
        category: 'workspace',
        execute: () => {
          this.cgState.workspace = 'survey';
          this.setEditOpen(true);
        },
      },
      {
        id: 'ws_construct',
        label: 'Construct Workspace',
        shortLabel: 'Construct',
        category: 'workspace',
        execute: () => {
          this.cgState.workspace = 'construct';
          this.setEditOpen(true);
        },
      },
      {
        id: 'ws_inspect',
        label: 'Inspect Workspace',
        shortLabel: 'Inspect',
        category: 'workspace',
        execute: () => {
          this.cgState.workspace = 'inspect';
          this.setEditOpen(true);
        },
      },
      {
        id: 'ws_produce',
        label: 'Produce Workspace',
        shortLabel: 'Produce',
        category: 'workspace',
        execute: () => {
          this.cgState.workspace = 'produce';
          this.setEditOpen(true);
        },
      },
      {
        id: 'toggle_measure',
        label: 'Crosshair Place',
        shortLabel: 'Crosshair',
        category: 'tool',
        execute: () => this.setPrecisionCrosshair(!this.cgState.precisionCrosshair),
      },
      {
        id: 'toggle_fieldbook',
        label: 'Fieldbook Survey',
        shortLabel: 'Fieldbook',
        category: 'tool',
        execute: () => {
          this.cgState.workspace = 'survey';
          this.setEditOpen(true);
        },
      },
      {
        id: 'toggle_secondary_view',
        label: '2nd Viewport',
        shortLabel: '2nd View',
        category: 'view',
        execute: () => {
          if (this.isSecondaryOpen) this.interfaceController.closeTool('secondary_view');
          else this.interfaceController.openTool('secondary_view');
        },
      },
      {
        id: 'toggle_emergency_2d',
        label: 'Emergency 2D Map',
        shortLabel: '2D Map',
        category: 'view',
        execute: () => {
          if (this.isEmergency2DOpen) this.interfaceController.closeTool('emergency_2d');
          else this.interfaceController.openTool('emergency_2d');
        },
      },
      {
        id: 'pure_observation',
        label: 'Pure Observation',
        shortLabel: 'Pure View',
        category: 'view',
        execute: () => this.interfaceController.hideHud(),
      },
      {
        id: 'fork_map',
        label: 'Fork Map',
        shortLabel: 'Fork',
        category: 'map',
        execute: () => {
          const { fork } = createMapFork(this.activeSystem, `${this.activeSystem.name} [Fork]`);
          this.store.save(fork);
          this.callbacks.onSelectSystem(fork.id);
          this.showToast(`Forked "${fork.name}"`);
        },
      },
    ]);
  }

  private applySpatialLens(lensId: SpatialLensId): void {
    this.cgState.activeLens = lensId;
    const spec = SPATIAL_LENSES[lensId];
    for (const layer of this.layerManager.listLayers()) {
      this.layerManager.setLayerVisibility(layer.id, spec.visibleLayerIds.includes(layer.id));
    }
    this.cgState.representation = spec.preferredRepresentation;
    this.showToast(`Lens: ${spec.label} (data unchanged)`);
    if (this.isEditOpen) this.renderEditPanel();
  }

  private setPrecisionCrosshair(enabled: boolean): void {
    this.cgState.precisionCrosshair = enabled;
    this.touchEngine.setPrecisionPlacementMode(enabled);
    const wb = this.getWbScene();
    if (!enabled) {
      this.pendingPlacement = null;
      wb?.setPlacementMarker(null);
      this.setElementActive(this.crosshairEl, false, 'flex');
      this.crosshairEl.innerHTML = '';
      return;
    }
    this.interfaceController.openTool('crosshair');
    const start = wb?.viewportCenterOnEcliptic() ?? [10, 0, 10];
    this.pendingPlacement = snapPositionToGrid(start, this.cgState.snapGridSize);
    this.placementFromTap = false;
    this.setElementActive(this.crosshairEl, true, 'flex');
    this.renderCrosshairBar();
  }

  /** Precision placement target chosen by tapping the canvas (R29). */
  public handlePlacementTap(pos: [number, number, number]): void {
    if (!this.cgState.precisionCrosshair) return;
    this.pendingPlacement = snapPositionToGrid(pos, this.cgState.snapGridSize);
    this.placementFromTap = true;
    this.renderCrosshairBar();
  }

  /** Pen stroke drawn on the canvas while Stylus Annotate is on (R31). */
  public handleStylusStroke(points: [number, number, number][], pressures: number[]): void {
    if (!this.cgState.stylusMode || points.length < 2) return;
    this.cgState.annotations.push({
      id: `ann_${Date.now()}`,
      title: `Pen Stroke #${this.cgState.annotations.length + 1}`,
      kind: 'polyline',
      inputSource: 'pen',
      points,
      pressures,
      colorHex: '#7bf4ff',
      note: `Drawn in ${this.activeSystem.name} (${points.length} samples)`,
      createdAt: new Date().toISOString(),
    });
    this.syncAnnotationOverlays();
    this.showToast(`Pen stroke saved (${points.length} points)`);
    if (this.isEditOpen) this.renderEditPanel();
  }

  /**
   * R30/R31: on phone-width screens the Studio covers the map, so enabling the pen
   * collapses back to the floating bar (which shows a "Pen: ON" off-switch).
   */
  private setStylusMode(enabled: boolean): void {
    this.cgState.stylusMode = enabled;
    this.touchEngine.setStylusDrawingMode(enabled);
    const narrow = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches;
    if (enabled && narrow) {
      this.interfaceController.closeTool('studio');
      this.showToast('Pen on: draw on the map with your stylus; fingers still pan');
    } else {
      this.showToast(enabled ? 'Pen on: draw on the map with your stylus' : 'Pen off');
    }
    this.renderFloatingBar();
    if (this.isEditOpen) this.renderEditPanel();
  }

  private syncAnnotationOverlays(): void {
    this.getWbScene()?.setAnnotationOverlays(this.cgState.annotations);
  }

  private renderCrosshairBar(): void {
    const p = this.pendingPlacement ?? [0, 0, 0];
    const step = this.cgState.snapGridSize > 0 ? this.cgState.snapGridSize : 1;
    this.getWbScene()?.setPlacementMarker(p);
    this.crosshairEl.innerHTML = `
      ${this.placementFromTap ? '' : '<div class="cg-reticle">+</div>'}
      <div class="cg-crosshair-bar">
        <span>Tap the map to aim · Snap(${this.cgState.snapGridSize}): [${p.join(', ')}]</span>
        <span class="cg-nudge" role="group" aria-label="Nudge placement">
          <button class="wb-bar-btn" type="button" data-nudge="-x" aria-label="Nudge -X">−X</button>
          <button class="wb-bar-btn" type="button" data-nudge="+x" aria-label="Nudge +X">+X</button>
          <button class="wb-bar-btn" type="button" data-nudge="-z" aria-label="Nudge -Z">−Z</button>
          <button class="wb-bar-btn" type="button" data-nudge="+z" aria-label="Nudge +Z">+Z</button>
        </span>
        <button id="cg-ch-confirm" class="wb-bar-btn" type="button" ${this.activeSystem.isCanon ? 'disabled' : ''}>Confirm Place</button>
        <button id="cg-ch-cancel" class="wb-bar-btn" type="button">Cancel</button>
      </div>
    `;
    this.crosshairEl.querySelectorAll<HTMLButtonElement>('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.pendingPlacement) return;
        const n = btn.dataset.nudge || '';
        const idx = n.endsWith('x') ? 0 : 2;
        const next: [number, number, number] = [...this.pendingPlacement];
        next[idx] = Number((next[idx] + (n.startsWith('-') ? -step : step)).toFixed(2));
        this.pendingPlacement = next;
        this.renderCrosshairBar();
      });
    });
    this.crosshairEl.querySelector('#cg-ch-confirm')?.addEventListener('click', () => {
      if (this.activeSystem.isCanon || !this.pendingPlacement) return;
      const placed: [number, number, number] = [...this.pendingPlacement];
      this.activeSystem.entities.push({
        id: `ent_ch_${Date.now()}`,
        name: 'Survey Marker',
        kind: 'platform',
        assetId: 'starsilk_platform_anchor',
        coordFrame: 'world',
        position: placed,
        rotationDeg: [0, 0, 0],
        scale: 1,
        effectEnabled: false,
        effectIntensity: 1,
        effectReach: 1,
        visible: true,
        locked: false,
      });
      this.callbacks.onSystemMutated(this.activeSystem);
      this.showToast(`Placed marker at [${placed.join(', ')}]`);
      this.setPrecisionCrosshair(false);
      // Restore the prior HUD mode; leaving the tool open stranded touch users with no HUD.
      this.interfaceController.closeTool('crosshair');
    });
    this.crosshairEl.querySelector('#cg-ch-cancel')?.addEventListener('click', () => {
      this.setPrecisionCrosshair(false);
      this.interfaceController.closeTool('crosshair');
    });
  }

  private renderSecondaryViewport(): void {
    if (!this.isSecondaryOpen) {
      this.secondaryViewportEl.innerHTML = '';
      return;
    }
    this.secondaryViewportEl.innerHTML = renderSecondaryViewportHtml(
      this.activeSystem,
      this.store.list(),
      this.selectedId,
      this.cgState,
    );
    this.secondaryViewportEl.querySelector('#cg-sv-close')?.addEventListener('click', () => {
      this.interfaceController.closeTool('secondary_view');
    });
    this.secondaryViewportEl.querySelector('#cg-sv-mode')?.addEventListener('click', () => {
      this.cgState.secondaryViewMode =
        this.cgState.secondaryViewMode === 'overhead' ? 'sector' : 'overhead';
      this.renderSecondaryViewport();
    });
  }

  private renderEmergency2DMap(): void {
    if (!this.isEmergency2DOpen) {
      this.emergencyMapEl.innerHTML = '';
      return;
    }
    this.emergencyMapEl.innerHTML = renderEmergency2DMapHtml(
      this.activeSystem,
      this.selectedId,
      this.cgState.annotations,
      this.cgState.explicitRoutes,
    );
    this.emergencyMapEl.querySelector('#cg-emg-restore3d')?.addEventListener('click', () => {
      this.interfaceController.closeTool('emergency_2d');
      this.showToast('Restored 3D Viewport');
    });
    this.emergencyMapEl.querySelector('#cg-emg-save')?.addEventListener('click', () => {
      const res = this.store.save(this.activeSystem);
      if (res.ok) this.showToast(`Saved "${this.activeSystem.name}"`);
      else this.showToast(res.errors?.[0] || 'Canon map protected');
    });
    this.emergencyMapEl.querySelector('#cg-emg-note')?.addEventListener('click', () => {
      this.cgState.annotations.push({
        id: `emg_ann_${Date.now()}`,
        title: `2D Note #${this.cgState.annotations.length + 1}`,
        kind: 'point',
        inputSource: 'touch',
        points: [[0, 0, 0]],
        colorHex: '#fbbf24',
        note: 'Added in Emergency 2D Cartographic Mode',
        createdAt: new Date().toISOString(),
      });
      this.syncAnnotationOverlays();
      this.renderEmergency2DMap();
    });
    this.emergencyMapEl.querySelectorAll('.cg-emg-pick').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedId = (el as HTMLElement).dataset.id!;
        this.renderEmergency2DMap();
      });
    });
  }

  private bindEditEvents(): void {
    const el = this.editPanelEl;
    const wb = this.getWbScene();

    el.querySelector('#wb-close-edit')?.addEventListener('click', () => this.setEditOpen(false));
    el.querySelector('#wb-undo')?.addEventListener('click', () => { this.undoStack.undo(); this.renderEditPanel(); });
    el.querySelector('#wb-redo')?.addEventListener('click', () => { this.undoStack.redo(); this.renderEditPanel(); });

    el.querySelector('#wb-sys-select')?.addEventListener('change', (e) => {
      this.callbacks.onSelectSystem((e.target as HTMLSelectElement).value);
    });
    el.querySelector('#wb-new-sys')?.addEventListener('click', () => {
      const tpl = (el.querySelector('#wb-tpl-select') as HTMLSelectElement).value as StarSystemTemplateId;
      const created = this.store.createFromTemplate(tpl);
      this.callbacks.onSelectSystem(created.id);
      this.showToast(`Created & opened "${created.name}"`);
    });
    el.querySelector('#wb-dup-sys')?.addEventListener('click', () => {
      const copy = this.store.duplicate(this.activeSystem.id);
      if (copy) this.callbacks.onSelectSystem(copy.id);
    });
    el.querySelector('#wb-fork-diff')?.addEventListener('click', () => {
      const fork = this.store.duplicate(this.activeSystem.id, `${this.activeSystem.name} [Fork]`);
      if (fork) {
        const diff = computeCausalDiff(this.activeSystem, fork);
        this.lastForkDiffSummary = `Forked: ${diff.summary}`;
        this.callbacks.onSelectSystem(fork.id);
      }
    });
    el.querySelector('#wb-atlas-btn')?.addEventListener('click', () => this.setAtlasOpen(!this.isAtlasOpen));
    el.querySelector('#wb-sound-btn')?.addEventListener('click', () => {
      this.audio.toggle();
      this.renderEditPanel();
    });
    el.querySelector('#wb-save-sys')?.addEventListener('click', () => {
      const res = this.store.save(this.activeSystem);
      if (res.ok) this.showToast(`Saved "${this.activeSystem.name}"`);
    });
    el.querySelector('#wb-saveas-sys')?.addEventListener('click', () => {
      const row = el.querySelector('#wb-saveas-row') as HTMLElement | null;
      if (row) row.style.display = row.style.display === 'flex' ? 'none' : 'flex';
    });
    el.querySelector('#wb-saveas-ok')?.addEventListener('click', () => {
      const nameInput = el.querySelector('#wb-saveas-name') as HTMLInputElement | null;
      const saved = this.store.saveAs(this.activeSystem, nameInput?.value || `${this.activeSystem.name} Saved`);
      this.callbacks.onSelectSystem(saved.id);
      this.showToast(`Saved as "${saved.name}"`);
    });
    el.querySelector('#wb-reload-sys')?.addEventListener('click', () => {
      this.callbacks.onReloadSavedSystem();
    });
    el.querySelector('#wb-close-sys')?.addEventListener('click', () => {
      this.callbacks.onCloseSystem();
    });
    el.querySelector('#wb-del-sys')?.addEventListener('click', () => {
      if (this.store.remove(this.activeSystem.id)) {
        this.callbacks.onCloseSystem();
      }
    });
    el.querySelector('#wb-exp-sys')?.addEventListener('click', () => {
      const pkg = this.store.exportPackage(this.activeSystem.id);
      if (!pkg) return;
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.activeSystem.id}.starsilk.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    el.querySelector('#wb-imp-sys')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const res = this.store.importPackage(JSON.parse(await file.text()));
        if (res.ok && res.system) this.callbacks.onSelectSystem(res.system.id);
      } catch (err) {
        console.error('Import failed', err);
      }
    });
    el.querySelector('#wb-render-prof')?.addEventListener('change', (e) => {
      wb?.setRenderProfile((e.target as HTMLSelectElement).value as LivingAllRenderProfileId);
    });

    if (this.activeSystem.isCanon) return;

    el.querySelector('#wb-starknife-btn')?.addEventListener('click', () => {
      this.openStarKnifePrompt(this.activeSystem.stars[0]?.id || 'star_primary');
    });

    el.querySelector('#wb-hookshot-trav')?.addEventListener('click', () => {
      const gate = this.activeSystem.locationMeta?.zipGates[0];
      const ent = this.activeSystem.entities[0];
      if (gate && ent && wb) {
        const res = wb.traverseEntityThroughGate(ent.id, gate.id);
        if (res.ok) this.audio.playHookshotChime();
      }
    });

    el.querySelectorAll('.wb-sel-btn').forEach((b) => {
      b.addEventListener('click', () => {
        this.selectedId = (b as HTMLElement).dataset.id!;
        wb?.selectObject(this.selectedId);
        this.renderEditPanel();
      });
    });

    el.querySelector('#wb-add-planet')?.addEventListener('click', () => {
      const idx = this.activeSystem.bodies.length + 1;
      const body: CelestialBodyConfig = {
        id: `planet_${Date.now()}`,
        name: `World-${idx}`,
        kind: 'planet',
        planetType: 'terrestrial',
        seed: 1000 + idx * 77,
        radius: 5.5,
        axialTiltDeg: 10,
        rotationSpeed: 0.14,
        atmosphereDensity: 0.8,
        atmosphereColor: '#38bdf8',
        cloudCoverage: 0.45,
        oceanCoverage: 0.5,
        iceCoverage: 0.15,
        primaryColor: '#3b6e52',
        secondaryColor: '#7c6548',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: this.activeSystem.stars[0]?.id || 'star_primary', semiMajorAxis: 34 + idx * 22, eccentricity: 0.02, inclinationDeg: 2, orbitalSpeed: 0.04, phaseRad: idx * 0.9 },
      };
      this.undoStack.pushAndExecute({
        label: `Add ${body.name}`,
        execute: () => { this.activeSystem.bodies.push(body); this.callbacks.onReloadCurrentSystem(); },
        undo: () => { this.activeSystem.bodies = this.activeSystem.bodies.filter((b) => b.id !== body.id); this.callbacks.onReloadCurrentSystem(); },
      });
      this.selectedId = body.id;
      this.renderEditPanel();
    });

    el.querySelector('#wb-add-moon')?.addEventListener('click', () => {
      const host = this.activeSystem.bodies.find((b) => b.kind === 'planet');
      if (!host) return;
      const moon: CelestialBodyConfig = {
        id: `moon_${Date.now()}`,
        name: `Moon-${this.activeSystem.bodies.length + 1}`,
        kind: 'moon',
        planetType: 'cryo_ice',
        seed: 3030,
        radius: 1.5,
        axialTiltDeg: 4,
        rotationSpeed: 0.2,
        atmosphereDensity: 0.1,
        atmosphereColor: '#7dd3fc',
        cloudCoverage: 0,
        oceanCoverage: 0,
        iceCoverage: 0.85,
        primaryColor: '#7ca3ba',
        secondaryColor: '#e2e8f0',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: host.id, semiMajorAxis: host.radius + 7, eccentricity: 0.01, inclinationDeg: 5, orbitalSpeed: 0.25, phaseRad: 0.4 },
      };
      this.undoStack.pushAndExecute({
        label: `Add ${moon.name}`,
        execute: () => { this.activeSystem.bodies.push(moon); this.callbacks.onReloadCurrentSystem(); },
        undo: () => { this.activeSystem.bodies = this.activeSystem.bodies.filter((b) => b.id !== moon.id); this.callbacks.onReloadCurrentSystem(); },
      });
      this.selectedId = moon.id;
      this.renderEditPanel();
    });

    el.querySelector('#wb-add-gate')?.addEventListener('click', () => {
      const gate: ZipGateConfig = {
        id: `gate_${Date.now()}`,
        name: `Zip Gate ${(this.activeSystem.locationMeta?.zipGates.length || 0) + 1}`,
        position: [18, 2, -12],
        rotationDeg: [0, 20, 0],
        scale: 1.2,
        state: 'active',
        linkedGateId: this.activeSystem.locationMeta?.zipGates[0]?.id ?? null,
        destinationLabel: 'Linked Relay',
      };
      wb?.addZipGate(gate);
      this.store.save(this.activeSystem);
      this.selectedId = gate.id;
      this.renderEditPanel();
    });

    const addEntity = (kind: SceneEntityConfig['kind'], assetId: string, name: string) => {
      const host = this.activeSystem.bodies[0];
      const ent: SceneEntityConfig = {
        id: `${kind}_${Date.now()}`,
        name,
        kind,
        assetId,
        coordFrame: host ? 'orbital' : 'world',
        parentId: host?.id,
        position: host ? [host.radius + 4, 1, 0] : [20, 0, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.0,
        orbitalRadius: host ? host.radius + 4 : undefined,
        orbitalSpeed: 0.22,
        orbitalPhase: Math.random() * Math.PI * 2,
        animationState: 'action',
        effectEnabled: true,
        effectIntensity: 1.0,
        effectReach: 1.0,
        visible: true,
        locked: false,
      };
      this.undoStack.pushAndExecute({
        label: `Add ${name}`,
        execute: () => { this.activeSystem.entities.push(ent); this.callbacks.onReloadCurrentSystem(); },
        undo: () => { this.activeSystem.entities = this.activeSystem.entities.filter((x) => x.id !== ent.id); this.callbacks.onReloadCurrentSystem(); },
      });
      this.selectedId = ent.id;
      this.renderEditPanel();
    };

    el.querySelector('#wb-add-drk')?.addEventListener('click', () => {
      const id = (el.querySelector('#wb-drk-pick') as HTMLSelectElement).value;
      const d = DRAXIS_REGISTRY.find((x) => x.id === id);
      addEntity('drakken', id, d ? `${d.code} ${d.name}` : id);
    });
    el.querySelector('#wb-add-ship')?.addEventListener('click', () => addEntity('spacecraft', 'adm_bastion_cruiser', 'Admin Bastion Cruiser'));
    el.querySelector('#wb-add-plat')?.addEventListener('click', () => addEntity('platform', 'orb_defense_bastion', 'Orbital Defense Bastion'));
    el.querySelector('#wb-add-shard')?.addEventListener('click', () => addEntity('spacecraft', 'char_shardling_archivist', 'Shardling Archivist'));

    el.querySelector('#wb-imp-glb')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file || !wb) return;
      const key = `ext_${Date.now()}_${file.name}`;
      const emb = await encodeGlbFileToBase64(file, key);
      if (!this.activeSystem.locationMeta) {
        this.activeSystem.locationMeta = {
          schema: 'starsilk-location/1',
          locationScale: 'set_interior',
          starsilkEnabled: true,
          starCollapsed: false,
          zipGates: [],
          embeddedAssets: [],
        };
      }
      this.activeSystem.locationMeta.embeddedAssets.push(emb);
      const ent: SceneEntityConfig = {
        id: `ext_${Date.now()}`,
        name: file.name,
        kind: 'drakken',
        assetId: 'external_glb',
        externalGlbName: key,
        coordFrame: 'world',
        position: [12, 0, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.0,
        effectEnabled: false,
        effectIntensity: 1,
        effectReach: 1,
        visible: true,
        locked: false,
      };
      this.activeSystem.entities.push(ent);
      this.callbacks.onReloadCurrentSystem();
      this.selectedId = ent.id;
      this.renderEditPanel();
    });

    el.querySelector('#wb-star-cls')?.addEventListener('change', (e) => {
      const star = this.activeSystem.stars.find((s) => s.id === this.selectedId);
      if (!star) return;
      star.spectralClass = (e.target as HTMLSelectElement).value as StarSpectralClass;
      const colors: Record<StarSpectralClass, string> = {
        Unfallen: '#ffd28e', O: '#9bbcff', B: '#b5ceff', A: '#e4eeff', F: '#fff8e8', G: '#ffe4a8', K: '#ffb067', M: '#ff6f47',
      };
      star.colorHex = colors[star.spectralClass];
      this.callbacks.onReloadCurrentSystem();
    });
    el.querySelector('#wb-star-rad')?.addEventListener('change', (e) => {
      const star = this.activeSystem.stars.find((s) => s.id === this.selectedId);
      if (!star) return;
      star.radius = Math.max(2, Number((e.target as HTMLInputElement).value) || 10);
      this.callbacks.onReloadCurrentSystem();
    });
    el.querySelector('#wb-body-type')?.addEventListener('change', (e) => {
      const body = this.activeSystem.bodies.find((b) => b.id === this.selectedId);
      if (!body) return;
      body.planetType = (e.target as HTMLSelectElement).value as PlanetTemplateType;
      this.callbacks.onSystemMutated(this.activeSystem);
    });
    el.querySelector('#wb-body-scar')?.addEventListener('change', (e) => {
      const body = this.activeSystem.bodies.find((b) => b.id === this.selectedId);
      if (!body) return;
      body.scarLevel = Math.max(0, Math.min(1, Number((e.target as HTMLInputElement).value) || 0));
      this.callbacks.onSystemMutated(this.activeSystem);
    });

    el.querySelectorAll('.wb-gizmo').forEach((b) => {
      b.addEventListener('click', () => wb?.setGizmoMode((b as HTMLElement).dataset.g as 'translate' | 'rotate' | 'scale'));
    });

    const updateEntityFromInputs = () => {
      const ent = this.activeSystem.entities.find((x) => x.id === this.selectedId);
      if (!ent) return;
      const prev = JSON.parse(JSON.stringify(ent)) as SceneEntityConfig;
      const frame = (el.querySelector('#wb-ent-frame') as HTMLSelectElement).value as WorldbuilderCoordFrame;
      const px = Number((el.querySelector('#wb-px') as HTMLInputElement).value) || 0;
      const py = Number((el.querySelector('#wb-py') as HTMLInputElement).value) || 0;
      const pz = Number((el.querySelector('#wb-pz') as HTMLInputElement).value) || 0;
      const sc = Math.max(0.05, Number((el.querySelector('#wb-escale') as HTMLInputElement).value) || 1);
      const fx = Math.max(0, Number((el.querySelector('#wb-efx') as HTMLInputElement).value) || 1);

      this.undoStack.pushAndExecute({
        label: `Edit ${ent.name}`,
        execute: () => {
          ent.coordFrame = frame;
          ent.position = [px, py, pz];
          ent.scale = sc;
          ent.effectIntensity = fx;
          this.callbacks.onSystemMutated(this.activeSystem);
        },
        undo: () => {
          Object.assign(ent, prev);
          this.callbacks.onSystemMutated(this.activeSystem);
        },
      });
    };

    ['#wb-ent-frame', '#wb-px', '#wb-py', '#wb-pz', '#wb-escale', '#wb-efx'].forEach((sel) => {
      el.querySelector(sel)?.addEventListener('change', updateEntityFromInputs);
    });

    el.querySelector('#wb-anim-toggle')?.addEventListener('click', () => {
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (!anim) return;
      anim.setPlaying(!anim.getPlaying());
      this.renderEditPanel();
    });

    el.querySelector('#wb-anim-restart')?.addEventListener('click', () => {
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (!anim) return;
      anim.restart();
      this.renderEditPanel();
    });

    el.querySelector('#wb-anim-rest')?.addEventListener('click', () => {
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (!anim) return;
      anim.setPlaying(false);
      anim.resetToRestPose();
      this.renderEditPanel();
    });

    el.querySelector('#wb-anim-state')?.addEventListener('change', (ev) => {
      const sem = (ev.target as HTMLSelectElement).value as DraxisSemanticAnimation;
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (anim) anim.selectSemantic(sem);
      const ent = this.activeSystem.entities.find((x) => x.id === this.selectedId);
      if (ent) {
        ent.animationState = sem;
        this.callbacks.onSystemMutated(this.activeSystem);
      }
    });

    el.querySelector('#wb-anim-lod')?.addEventListener('change', (ev) => {
      const lod = (ev.target as HTMLSelectElement).value as AnimationLodTier;
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (anim) anim.setAnimationLod(lod);
      this.getWbScene()?.setAnimationLod(lod);
    });

    el.querySelector('#wb-anim-speed')?.addEventListener('input', (ev) => {
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (!anim) return;
      anim.setSpeed(Number((ev.target as HTMLInputElement).value) || 1);
    });

    el.querySelector('#wb-anim-scrub')?.addEventListener('input', (ev) => {
      const anim = this.selectedId ? this.getWbScene()?.getEntityAnimator(this.selectedId) : null;
      if (!anim) return;
      anim.setPlaying(false);
      anim.scrub((Number((ev.target as HTMLInputElement).value) || 0) / 100);
    });

    el.querySelector('#wb-dup-obj')?.addEventListener('click', () => {
      const ent = this.activeSystem.entities.find((x) => x.id === this.selectedId);
      if (!ent) return;
      const copy: SceneEntityConfig = JSON.parse(JSON.stringify(ent));
      copy.id = `${ent.kind}_${Date.now()}`;
      copy.name = `${ent.name} Copy`;
      copy.position = [copy.position[0] + 3, copy.position[1], copy.position[2] + 3];
      this.activeSystem.entities.push(copy);
      this.callbacks.onReloadCurrentSystem();
      this.selectedId = copy.id;
      this.renderEditPanel();
    });

    el.querySelector('#wb-del-obj')?.addEventListener('click', () => {
      const id = this.selectedId;
      if (!id) return;
      this.activeSystem.bodies = this.activeSystem.bodies.filter((b) => b.id !== id);
      this.activeSystem.entities = this.activeSystem.entities.filter((e) => e.id !== id);
      this.selectedId = null;
      this.callbacks.onReloadCurrentSystem();
      this.renderEditPanel();
    });

    // Production Director bindings
    el.querySelector('#wb-shot-aspect')?.addEventListener('change', (e) => {
      const r = (e.target as HTMLSelectElement).value as ShotAspectRatio;
      const dims: Record<ShotAspectRatio, [string, string]> = {
        '16:9': ['80vw', '45vw'],
        '4:3': ['72vw', '54vw'],
        '9:16': ['36vh', '64vh'],
        '1:1': ['60vh', '60vh'],
      };
      this.aspectFrameEl.style.display = 'block';
      this.aspectFrameEl.style.width = dims[r][0];
      this.aspectFrameEl.style.height = dims[r][1];
    });

    el.querySelector('#wb-shot-add')?.addEventListener('click', () => {
      if (!wb) return;
      const aspect = (el.querySelector('#wb-shot-aspect') as HTMLSelectElement).value as ShotAspectRatio;
      this.activeProduction.shots.push({
        id: `shot_${Date.now()}`,
        title: `Shot ${this.activeProduction.shots.length + 1}`,
        locationId: this.activeSystem.id,
        aspectRatio: aspect,
        position: [wb.camera.position.x, wb.camera.position.y, wb.camera.position.z],
        target: [wb.controls.target.x, wb.controls.target.y, wb.controls.target.z],
        fov: wb.camera.fov,
        simTimestamp: wb.getPlayback().simTime,
        note: 'Authored in studio',
      });
      saveProduction(this.activeProduction);
      this.renderEditPanel();
    });

    el.querySelectorAll('.wb-shot-jump').forEach((b) => {
      b.addEventListener('click', async () => {
        const sid = (b as HTMLElement).dataset.sid!;
        const shot = this.activeProduction.shots.find((s) => s.id === sid);
        if (!shot) return;
        if (shot.locationId !== this.activeSystem.id) {
          this.callbacks.onSelectSystem(shot.locationId);
        }
        setTimeout(() => {
          const w = this.getWbScene();
          if (w) {
            w.camera.position.set(...shot.position);
            w.controls.target.set(...shot.target);
            w.camera.fov = shot.fov;
            w.camera.updateProjectionMatrix();
          }
        }, 60);
      });
    });

    el.querySelector('#wb-prod-export')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(this.activeProduction, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.activeProduction.id}.production.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    el.querySelector('#wb-cam-mode-btn')?.addEventListener('click', () => {
      const seq = this.activeSystem.sequences[0];
      if (seq && wb) wb.cameraDirector.playSequence(seq);
    });
  }

  private renderAtlasModal(): void {
    const graph = buildSectorGraph(this.store.list());
    const st = this.ledger.state;

    this.atlasModalEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <strong style="color:#7dd3fc;letter-spacing:0.08em;">SECTOR ATLAS &amp; DESTRUCTION LEDGER</strong>
        <button id="at-close" type="button" style="background:#111827;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:3px 9px;cursor:pointer;">Esc</button>
      </div>
      <svg viewBox="0 0 320 240" width="100%" height="180" style="background:#04060c;border:1px solid #1e293b;border-radius:6px;margin-bottom:10px;">
        ${graph.edges.map((e) => {
          const a = graph.nodes.find((n) => n.systemId === e.fromSystemId);
          const b = graph.nodes.find((n) => n.systemId === e.toSystemId);
          if (!a || !b) return '';
          return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${e.severed ? '#ef4444' : '#38bdf8'}" stroke-width="1.5" stroke-dasharray="${e.severed ? '4,4' : ''}" opacity="0.7" />`;
        }).join('')}
        ${graph.nodes.map((n) => `
          <g>
            <circle cx="${n.x}" cy="${n.y}" r="${n.isCanon ? 10 : 8}" fill="${n.collapsed ? '#000000' : n.isCanon ? '#fbbf24' : '#38bdf8'}" stroke="${n.collapsed ? '#ef4444' : '#e2e8f0'}" stroke-width="1.5" />
            <text x="${n.x}" y="${n.y + 18}" text-anchor="middle" fill="#cbd5e1" font-size="8" font-family="monospace">${n.name.slice(0, 18)}</text>
          </g>
        `).join('')}
      </svg>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px;text-align:center;">
        <div style="background:#0b1120;border:1px solid #1e293b;padding:6px;border-radius:4px;"><div style="font-size:16px;font-weight:700;color:#f43f5e;">${st.starsCollapsed}</div><div style="font-size:10px;color:#94a3b8;">Stars Collapsed</div></div>
        <div style="background:#0b1120;border:1px solid #1e293b;padding:6px;border-radius:4px;"><div style="font-size:16px;font-weight:700;color:#fb923c;">${st.bodiesConsumed}</div><div style="font-size:10px;color:#94a3b8;">Bodies Lost</div></div>
        <div style="background:#0b1120;border:1px solid #1e293b;padding:6px;border-radius:4px;"><div style="font-size:16px;font-weight:700;color:#fbbf24;">${st.entitiesConsumed}</div><div style="font-size:10px;color:#94a3b8;">Entities Lost</div></div>
        <div style="background:#0b1120;border:1px solid #1e293b;padding:6px;border-radius:4px;"><div style="font-size:16px;font-weight:700;color:#38bdf8;">${st.gatesSevered}</div><div style="font-size:10px;color:#94a3b8;">Gates Severed</div></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;max-height:140px;overflow-y:auto;margin-bottom:8px;">
        ${graph.nodes.map((n) => `
          <button class="at-jump" data-id="${n.systemId}" type="button" style="text-align:left;background:#0b1120;color:#e2e8f0;border:1px solid #1e293b;border-radius:4px;padding:5px 8px;cursor:pointer;">
            ${n.name} <span style="float:right;font-size:10px;color:${n.collapsed ? '#ef4444' : '#34d399'}">${n.collapsed ? 'SINGULARITY' : `${n.bodyCount}B / ${n.entityCount}E / ${n.gateCount}G`}</span>
          </button>
        `).join('')}
      </div>
      ${st.log.length > 0 ? `<div style="font-family:monospace;font-size:10px;color:#94a3b8;max-height:70px;overflow-y:auto;">${st.log.join('<br/>')}</div>` : ''}
    `;

    this.atlasModalEl.querySelector('#at-close')?.addEventListener('click', () => this.setAtlasOpen(false));
    this.atlasModalEl.querySelectorAll('.at-jump').forEach((b) => {
      b.addEventListener('click', () => {
        this.setAtlasOpen(false);
        this.callbacks.onSelectSystem((b as HTMLElement).dataset.id!);
      });
    });
  }
}
