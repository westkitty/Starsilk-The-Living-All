export interface NavigationWaypoint {
  systemId: string;
  contextNodeId: string;
  label: string;
  depthLabel: string;
  selectedId: string | null;
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
  timestampMs: number;
}

/**
 * Infinite Survey & Navigation History manager (R32, S02).
 * Tracks back/forward history and breadcrumb stacks with camera pose + selection recovery.
 */
export class NavigationHistoryManager {
  private stack: NavigationWaypoint[] = [];
  private cursor = -1;

  public push(wp: NavigationWaypoint): void {
    // Discard forward branch if navigating from an earlier point
    if (this.cursor < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.cursor + 1);
    }
    this.stack.push({
      ...wp,
      cameraPosition: [...wp.cameraPosition],
      cameraTarget: [...wp.cameraTarget],
    });
    this.cursor = this.stack.length - 1;
  }

  public canGoBack(): boolean {
    return this.cursor > 0;
  }

  public canGoForward(): boolean {
    return this.cursor >= 0 && this.cursor < this.stack.length - 1;
  }

  public back(): NavigationWaypoint | null {
    if (!this.canGoBack()) return null;
    this.cursor -= 1;
    return this.current();
  }

  public forward(): NavigationWaypoint | null {
    if (!this.canGoForward()) return null;
    this.cursor += 1;
    return this.current();
  }

  public current(): NavigationWaypoint | null {
    if (this.cursor < 0 || this.cursor >= this.stack.length) return null;
    return this.stack[this.cursor];
  }

  public getBreadcrumbs(): NavigationWaypoint[] {
    if (this.cursor < 0) return [];
    return this.stack.slice(0, this.cursor + 1);
  }
}
