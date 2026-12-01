import { StarSystemStore } from './starSystemStore';
import { WorldbuilderScene } from './worldbuilderScene';
import { WorldbuilderEditorOverlay } from './editorOverlay';
import type { StarSystemDefinition } from './types';

/**
 * Bridges the canonical Fallenstar Prime simulator (OrbitalScene) with
 * the reusable Starsilk Worldbuilder runtime (WorldbuilderScene), keeping
 * all editing UI hidden by default.
 */
export class WorldbuilderController {
  public readonly store = new StarSystemStore();
  private wbScene: WorldbuilderScene | null = null;
  private editor: WorldbuilderEditorOverlay;
  private activeSystem: StarSystemDefinition;
  private isCanonActive = true;

  constructor(
    private readonly canvasHost: HTMLElement,
    private readonly onSetCanonVisible: (visible: boolean) => void,
    private readonly onToggleCanonHud: () => void,
    private readonly onHideCanonHud: () => void,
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
      },
    );
  }

  public async switchSystem(systemId: string): Promise<void> {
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
      this.wbScene = new WorldbuilderScene(this.canvasHost);
      this.wbScene.setOnTransformCommitted((id, pos, rotDeg, scale) => {
        const ent = this.activeSystem.entities.find((e) => e.id === id);
        if (ent) {
          ent.position = pos;
          ent.rotationDeg = rotDeg;
          ent.scale = scale;
          this.store.save(this.activeSystem);
        }
      });
      this.wbScene.setOnStarLongPress((starId) => {
        this.editor.openStarKnifePrompt(starId);
      });
    }
    this.wbScene.mount();
    this.wbScene.setEditMode(this.editor.getIsEditOpen());
    await this.wbScene.loadSystem(sys);
  }

  public isRunningCanon(): boolean {
    return this.isCanonActive;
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
