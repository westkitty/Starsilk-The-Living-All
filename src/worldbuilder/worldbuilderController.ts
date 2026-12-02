import { StarSystemStore } from './starSystemStore';
import { WorldbuilderScene } from './worldbuilderScene';
import { WorldbuilderEditorOverlay } from './editorOverlay';
import { MapScopedUndoManager } from './commandStack';
import type { StarSystemDefinition } from './types';
import type { WorkspaceModeId, SpatialLensId } from '../cartographer/commandRegistry';
import type { CartographerFieldbookStore } from '../cartographer/fieldbook';
import type { QualityPresetId } from '../cartographer/renderGovernor';
import { InterfaceController } from '../cartographer/interfaceController';

export interface WorldbuilderControllerOptions {
  interfaceController?: InterfaceController;
  getCanonPlayback?: () => { playing: boolean; speed: number };
  onToggleCanonPlay?: () => void;
  onSetCanonSpeed?: (speed: number) => void;
  onRestartCanon?: () => void;
  onCanonOverview?: () => void;
  onSetTelemetryVisible?: (visible: boolean) => void;
}

/**
 * Bridges the canonical Fallenstar Prime simulator (OrbitalScene) with
 * the reusable Starsilk Worldbuilder runtime (WorldbuilderScene), keeping
 * all editing UI hidden by default.
 */
export class WorldbuilderController {
  public readonly store = new StarSystemStore();
  public readonly scopedUndo = new MapScopedUndoManager();
  private wbScene: WorldbuilderScene | null = null;
  private editor: WorldbuilderEditorOverlay;
  private activeSystem: StarSystemDefinition;
  private isCanonActive = true;
  private switchGeneration = 0;

  constructor(
    private readonly canvasHost: HTMLElement,
    private readonly onSetCanonVisible: (visible: boolean) => void,
    private readonly onToggleCanonHud: () => void,
    private readonly onHideCanonHud: () => void,
    private readonly onReturnToMenu?: () => void,
    options: WorldbuilderControllerOptions = {},
  ) {
    this.activeSystem = this.store.get('fallenstar_prime_canon')!;
    this.editor = new WorldbuilderEditorOverlay(
      document.body,
      this.store,
      () => this.wbScene,
      this.activeSystem,
      {
        onSelectSystem: (id) => this.switchSystem(id),
        onSystemMutated: (sys) => {
          this.wbScene?.syncSystemConfigs(sys);
          this.store.save(sys);
        },
        onReloadCurrentSystem: () => {
          if (this.wbScene && !this.isCanonActive) {
            this.wbScene.loadSystem(this.activeSystem);
            this.store.save(this.activeSystem);
          }
        },
        onReloadSavedSystem: () => {
          if (this.isCanonActive) return;
          const saved = this.store.reloadSaved(this.activeSystem.id);
          if (saved) {
            this.activeSystem = saved;
            this.editor.setActiveSystem(saved);
            this.wbScene?.loadSystem(saved);
          }
        },
        onCloseSystem: () => {
          this.wbScene?.clearSystem();
          void this.switchSystem('fallenstar_prime_canon');
        },
        onToggleFallenstarHud: () => this.onToggleCanonHud(),
        onCloseAllUi: () => this.onHideCanonHud(),
        onReturnToMenu: () => this.onReturnToMenu?.(),
        getCanonPlayback: options.getCanonPlayback,
        onToggleCanonPlay: options.onToggleCanonPlay,
        onSetCanonSpeed: options.onSetCanonSpeed,
        onRestartCanon: options.onRestartCanon,
        onCanonOverview: options.onCanonOverview,
        onSetTelemetryVisible: options.onSetTelemetryVisible,
      },
      options.interfaceController,
    );
  }

  public async switchSystem(systemId: string): Promise<void> {
    const gen = ++this.switchGeneration;
    const sys = this.store.get(systemId);
    if (!sys) return;
    this.activeSystem = sys;
    this.editor.setActiveSystem(sys);

    if (sys.id === 'fallenstar_prime_canon') {
      this.isCanonActive = true;
      this.wbScene?.unmount();
      this.onSetCanonVisible(true);
      return;
    }

    this.isCanonActive = false;
    this.onSetCanonVisible(false);
    if (!this.wbScene) {
      this.wbScene = new WorldbuilderScene(this.canvasHost, this.editor.touchEngine);
      this.wbScene.setOnTransformCommitted((id, pos, rotDeg, scale) => {
        const targetSys = this.activeSystem;
        const ent = targetSys.entities.find((e) => e.id === id);
        if (!ent || targetSys.isCanon) return;
        const prevPos: [number, number, number] = [...ent.position];
        const prevRot: [number, number, number] = [...ent.rotationDeg];
        const prevScale = ent.scale;
        this.scopedUndo.pushAndExecute(targetSys.id, targetSys.isCanon, {
          label: `Transform ${ent.name}`,
          mapId: targetSys.id,
          targetEntityId: id,
          execute: () => {
            ent.position = [...pos];
            ent.rotationDeg = [...rotDeg];
            ent.scale = scale;
            this.wbScene?.syncSystemConfigs(targetSys);
            this.store.save(targetSys);
          },
          undo: () => {
            ent.position = [...prevPos];
            ent.rotationDeg = [...prevRot];
            ent.scale = prevScale;
            this.wbScene?.syncSystemConfigs(targetSys);
            this.store.save(targetSys);
          },
        });
      });
      this.wbScene.setOnStarLongPress((starId) => {
        this.editor.openStarKnifePrompt(starId);
      });
      this.wbScene.setOnPlacementTap((pos) => this.editor.handlePlacementTap(pos));
      this.wbScene.setOnStylusStroke((pts, pressures) => this.editor.handleStylusStroke(pts, pressures));
      this.wbScene.setOnEntitySpawned((entityId) => {
        this.editor.notifyEntitySpawned(entityId);
      });
      this.wbScene.setOnClearSelection(() => {
        this.editor.clearSelection();
      });
    }
    this.wbScene.applyQuality(this.editor.renderGovernor.getPreset());
    this.wbScene.mount();
    this.wbScene.setEditMode(this.editor.getIsEditOpen());
    await this.wbScene.loadSystem(sys);
    if (gen !== this.switchGeneration) return;
  }

  public isRunningCanon(): boolean {
    return this.isCanonActive;
  }

  public getActiveSystem(): StarSystemDefinition {
    return this.activeSystem;
  }

  public getFieldbookStore(): CartographerFieldbookStore {
    return this.editor.fieldbook;
  }

  public openWorkspace(ws: WorkspaceModeId, openStudio = true): void {
    this.editor.openWorkspace(ws, openStudio);
  }

  public openNewMapPrompt(): void {
    this.editor.openNewMapPrompt();
  }

  public dismissWorkspaceOverlays(): void {
    this.editor.dismissAll();
  }

  public getSessionMeta(): { workspace: WorkspaceModeId; activeLens: SpatialLensId; historicalYear: number } {
    return this.editor.getSessionMeta();
  }

  public applyThresholdPreferences(prefs: {
    qualityPreset: QualityPresetId;
    leftHanded: boolean;
    audioEnabled: boolean;
  }): void {
    this.editor.applyThresholdPreferences(prefs);
  }

  public get renderGovernor() {
    return this.editor.renderGovernor;
  }

  /** The renderer currently presenting the non-canon workspace, if any. */
  public getWorldbuilderRenderer() {
    return this.wbScene?.renderer ?? null;
  }

  /** Applies a quality preset to the worldbuilder scene (canon scene is handled by main). */
  public applyQuality(spec: { pixelRatioCap: number; bloomEnabled: boolean }): void {
    this.wbScene?.applyQuality(spec);
  }

  public notify(message: string): void {
    this.editor.showToast(message);
  }

  public update(dt: number): void {
    if (!this.isCanonActive && this.wbScene) {
      this.wbScene.update(dt);
    }
  }

  public resize(): void {
    this.wbScene?.resize();
  }
}
