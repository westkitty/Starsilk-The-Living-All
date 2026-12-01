import { describe, expect, it } from 'vitest';
import { InterfaceController } from '../src/cartographer/interfaceController';

describe('Pure Observation — Single Interface Consolidation', () => {
  it('starts in menu + hidden and enters ordinary workspaces in Pure Observation (hidden)', () => {
    const ui = new InterfaceController(false);
    expect(ui.getState().foreground).toBe('menu');
    expect(ui.getState().mode).toBe('hidden');

    ui.enterOrdinaryWorkspace();
    expect(ui.getState().foreground).toBe('workspace');
    expect(ui.getState().mode).toBe('hidden');
    expect(ui.getState().activeTool).toBeNull();
  });

  it('toggles cleanly between Pure Observation (hidden) and Minimalist HUD (minimal)', () => {
    const ui = new InterfaceController(false);
    ui.enterOrdinaryWorkspace();

    ui.showHud();
    expect(ui.getState().mode).toBe('minimal');

    ui.hideHud();
    expect(ui.getState().mode).toBe('hidden');

    ui.toggleHud();
    expect(ui.getState().mode).toBe('minimal');
    ui.toggleHud();
    expect(ui.getState().mode).toBe('hidden');
  });

  it('restores exact prior mode (hidden vs minimal) when contextual tools or modals close', () => {
    const ui = new InterfaceController(false);
    ui.enterOrdinaryWorkspace();

    // Opened from Pure Observation -> closing returns to hidden
    ui.openTool('studio');
    expect(ui.getState().mode).toBe('contextual_tool');
    expect(ui.getState().activeTool).toBe('studio');
    ui.closeTool('studio');
    expect(ui.getState().mode).toBe('hidden');

    // Opened from Minimalist HUD -> closing returns to minimal
    ui.showHud();
    ui.openTool('telemetry');
    expect(ui.getState().mode).toBe('contextual_tool');
    ui.openModal('star_knife');
    expect(ui.getState().mode).toBe('required_modal');
    ui.closeModal();
    expect(ui.getState().mode).toBe('contextual_tool');
    ui.closeTool('telemetry');
    expect(ui.getState().mode).toBe('minimal');

    // Escape steps down minimal -> hidden
    ui.handleEscape();
    expect(ui.getState().mode).toBe('hidden');
  });

  it('is idempotent across 50 rapid show/hide/navigation cycles without state drift', () => {
    const ui = new InterfaceController(false);
    let notifications = 0;
    ui.subscribe(() => {
      notifications++;
    });

    ui.enterOrdinaryWorkspace();
    for (let i = 0; i < 50; i++) {
      ui.showHud();
      ui.showHud(); // duplicate call must not re-notify
      expect(ui.getState().mode).toBe('minimal');
      ui.hideHud();
      ui.hideHud(); // duplicate call must not re-notify
      expect(ui.getState().mode).toBe('hidden');
    }

    // 1 enterOrdinaryWorkspace + 50 show + 50 hide = 101 transitions
    expect(notifications).toBe(101);

    ui.enterMenu();
    expect(ui.getState().foreground).toBe('menu');
    expect(ui.getState().mode).toBe('hidden');
  });

  it('ignores workspace HUD/tool transitions while The Threshold menu is active', () => {
    const ui = new InterfaceController(false);
    expect(ui.getState().foreground).toBe('menu');

    ui.showHud();
    ui.openTool('studio');
    ui.openModal('star_knife');
    expect(ui.getState().foreground).toBe('menu');
    expect(ui.getState().mode).toBe('hidden');
    expect(ui.getState().activeTool).toBeNull();
    expect(ui.getState().activeModal).toBeNull();
  });
});
