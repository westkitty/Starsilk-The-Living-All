export interface EditorCommand {
  label: string;
  mapId?: string;
  revision?: string;
  targetEntityId?: string;
  execute(): void;
  undo(): void;
}

/**
 * Bounded reversible command stack for Undo / Redo in Worldbuilder Edit Mode.
 */
export class UndoRedoStack {
  private undoStack: EditorCommand[] = [];
  private redoStack: EditorCommand[] = [];

  constructor(private readonly maxDepth = 100) {}

  public pushAndExecute(cmd: EditorCommand): void {
    cmd.execute();
    this.undoStack.push(cmd);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  public undo(): EditorCommand | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    cmd.undo();
    this.redoStack.push(cmd);
    return cmd;
  }

  public redo(): EditorCommand | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    cmd.execute();
    this.undoStack.push(cmd);
    return cmd;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

/**
 * C02 — Map-Scoped Editing History: isolates undo/redo stacks per mapId
 * and rejects commands targeting protected canonical systems.
 */
export class MapScopedUndoManager {
  private stacks = new Map<string, UndoRedoStack>();

  public getStack(mapId: string): UndoRedoStack {
    let stack = this.stacks.get(mapId);
    if (!stack) {
      stack = new UndoRedoStack();
      this.stacks.set(mapId, stack);
    }
    return stack;
  }

  public pushAndExecute(
    mapId: string,
    isCanon: boolean,
    cmd: EditorCommand,
  ): { ok: boolean; reason?: string } {
    if (isCanon) {
      return { ok: false, reason: 'Canonical map cannot be mutated via command history.' };
    }
    if (cmd.mapId && cmd.mapId !== mapId) {
      return { ok: false, reason: `Stale command for map ${cmd.mapId} rejected on ${mapId}.` };
    }
    this.getStack(mapId).pushAndExecute({ ...cmd, mapId });
    return { ok: true };
  }

  public undo(mapId: string, isCanon = false): EditorCommand | null {
    if (isCanon) return null;
    return this.getStack(mapId).undo();
  }

  public redo(mapId: string, isCanon = false): EditorCommand | null {
    if (isCanon) return null;
    return this.getStack(mapId).redo();
  }

  public clearMap(mapId: string): void {
    this.stacks.delete(mapId);
  }
}
