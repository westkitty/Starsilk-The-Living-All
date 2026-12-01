export type AppForeground = 'menu' | 'workspace' | 'loading' | 'recovery';

export type InterfaceMode =
  | 'hidden'
  | 'minimal'
  | 'contextual_tool'
  | 'required_modal';

export type ContextualToolId =
  | 'studio'
  | 'palette'
  | 'atlas'
  | 'maps'
  | 'telemetry'
  | 'emergency_2d'
  | 'secondary_view'
  | 'crosshair';

export type RequiredModalId = 'star_knife' | 'confirm';

export interface InterfaceStateSnapshot {
  foreground: AppForeground;
  mode: InterfaceMode;
  activeTool: ContextualToolId | null;
  activeModal: RequiredModalId | null;
  previousMode: 'hidden' | 'minimal';
  navigationGeneration: number;
}

export type InterfaceStateListener = (state: Readonly<InterfaceStateSnapshot>) => void;

/**
 * Single authoritative application-wide UI visibility & progression owner.
 *
 * Permanent Invariant:
 * - Every fresh launch starts in foreground='menu', mode='hidden'.
 * - Entering an ordinary workspace always starts in mode='hidden' (Pure Observation),
 *   showing ONLY the single bottom-centered `Show HUD` button.
 * - Minimalist HUD (`mode='minimal'`) is revealed only on deliberate user request.
 * - Contextual tools (`mode='contextual_tool'`) and required modals (`mode='required_modal'`)
 *   restore `previousMode` ('hidden' or 'minimal') when dismissed.
 */
export class InterfaceController {
  private state: InterfaceStateSnapshot = {
    foreground: 'menu',
    mode: 'hidden',
    activeTool: null,
    activeModal: null,
    previousMode: 'hidden',
    navigationGeneration: 0,
  };

  private listeners = new Set<InterfaceStateListener>();

  constructor(private readonly syncDom = typeof document !== 'undefined') {
    this.syncBodyAttributes();
  }

  public getState(): Readonly<InterfaceStateSnapshot> {
    return { ...this.state };
  }

  public subscribe(listener: InterfaceStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public enterMenu(): void {
    this.state = {
      foreground: 'menu',
      mode: 'hidden',
      activeTool: null,
      activeModal: null,
      previousMode: 'hidden',
      navigationGeneration: this.state.navigationGeneration + 1,
    };
    this.notify();
  }

  public enterOrdinaryWorkspace(): void {
    this.state = {
      foreground: 'workspace',
      mode: 'hidden',
      activeTool: null,
      activeModal: null,
      previousMode: 'hidden',
      navigationGeneration: this.state.navigationGeneration + 1,
    };
    this.notify();
  }

  public showHud(): void {
    if (this.state.foreground !== 'workspace') return;
    if (this.state.mode === 'minimal' && !this.state.activeTool && !this.state.activeModal) {
      return;
    }
    this.state = {
      ...this.state,
      mode: 'minimal',
      activeTool: null,
      activeModal: null,
      previousMode: 'minimal',
    };
    this.notify();
  }

  public hideHud(): void {
    if (this.state.foreground !== 'workspace') return;
    if (this.state.mode === 'hidden' && !this.state.activeTool && !this.state.activeModal) {
      return;
    }
    this.state = {
      ...this.state,
      mode: 'hidden',
      activeTool: null,
      activeModal: null,
      previousMode: 'hidden',
    };
    this.notify();
  }

  public toggleHud(): void {
    if (this.state.foreground !== 'workspace') return;
    if (this.state.mode === 'hidden') {
      this.showHud();
    } else if (this.state.mode === 'minimal') {
      this.hideHud();
    } else {
      // If a tool/modal is open, toggling HUD closes it to minimal HUD
      this.showHud();
    }
  }

  public openTool(toolId: ContextualToolId): void {
    if (this.state.foreground !== 'workspace') return;
    const baseMode: 'hidden' | 'minimal' =
      this.state.mode === 'minimal'
        ? 'minimal'
        : this.state.mode === 'hidden'
        ? 'hidden'
        : this.state.previousMode;
    if (this.state.mode === 'contextual_tool' && this.state.activeTool === toolId) {
      return;
    }
    this.state = {
      ...this.state,
      mode: 'contextual_tool',
      activeTool: toolId,
      activeModal: null,
      previousMode: baseMode,
    };
    this.notify();
  }

  public closeTool(expectedToolId?: ContextualToolId): void {
    if (this.state.foreground !== 'workspace') return;
    if (expectedToolId && this.state.activeTool !== expectedToolId) return;
    if (this.state.mode !== 'contextual_tool') return;
    this.state = {
      ...this.state,
      mode: this.state.previousMode,
      activeTool: null,
    };
    this.notify();
  }

  public openModal(modalId: RequiredModalId): void {
    if (this.state.foreground !== 'workspace') return;
    const baseMode: 'hidden' | 'minimal' =
      this.state.mode === 'minimal'
        ? 'minimal'
        : this.state.mode === 'hidden'
        ? 'hidden'
        : this.state.previousMode;
    this.state = {
      ...this.state,
      mode: 'required_modal',
      activeModal: modalId,
      previousMode: baseMode,
    };
    this.notify();
  }

  public closeModal(): void {
    if (this.state.foreground !== 'workspace') return;
    if (this.state.mode !== 'required_modal') return;
    if (this.state.activeTool) {
      this.state = {
        ...this.state,
        mode: 'contextual_tool',
        activeModal: null,
      };
    } else {
      this.state = {
        ...this.state,
        mode: this.state.previousMode,
        activeModal: null,
      };
    }
    this.notify();
  }

  /**
   * Step-down dismissal:
   * required_modal -> contextual_tool/previousMode -> minimal -> hidden
   */
  public handleEscape(): void {
    if (this.state.foreground !== 'workspace') return;
    if (this.state.mode === 'required_modal') {
      this.closeModal();
    } else if (this.state.mode === 'contextual_tool') {
      this.closeTool();
    } else if (this.state.mode === 'minimal') {
      this.hideHud();
    }
  }

  private notify(): void {
    this.syncBodyAttributes();
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private syncBodyAttributes(): void {
    if (!this.syncDom || typeof document === 'undefined' || !document.body) return;
    document.body.dataset.uiForeground = this.state.foreground;
    document.body.dataset.uiMode = this.state.mode;
    document.body.classList.toggle('threshold-active', this.state.foreground === 'menu');
    document.body.classList.toggle(
      'wb-studio-open',
      this.state.foreground === 'workspace' &&
        this.state.mode === 'contextual_tool' &&
        this.state.activeTool === 'studio',
    );
    (window as unknown as Record<string, unknown>).__STARSILK_UI_STATE__ = this.getState();
  }
}
