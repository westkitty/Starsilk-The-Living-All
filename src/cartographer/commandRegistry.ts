export type WorkspaceModeId = 'survey' | 'construct' | 'inspect' | 'produce';

export type SpatialLensId =
  | 'geographic'
  | 'historical'
  | 'tactical'
  | 'infrastructure'
  | 'canon'
  | 'production';

export type CommandCategory = 'map' | 'workspace' | 'lens' | 'edit' | 'view' | 'tool';

export interface CartographerCommand {
  id: string;
  label: string;
  shortLabel: string;
  category: CommandCategory;
  shortcut?: string;
  requiresWritable?: boolean;
  defaultFavorite?: boolean;
  execute: () => void;
}

const FAVORITES_STORAGE_KEY = 'starsilk_cartographer_favorite_cmds_v1';

const DEFAULT_FAVORITES = [
  'toggle_studio',
  'ws_survey',
  'ws_construct',
  'ws_inspect',
  'ws_produce',
  'toggle_measure',
  'toggle_fieldbook',
  'toggle_secondary_view',
  'toggle_emergency_2d',
  'pure_observation',
];

/**
 * Unified command registry so touch dock buttons, context menus, command palette,
 * and keyboard shortcuts all invoke the exact same domain actions.
 */
export class CartographerCommandRegistry {
  private commands = new Map<string, CartographerCommand>();
  private favorites: Set<string>;

  constructor() {
    this.favorites = this.loadFavorites();
  }

  public register(cmd: CartographerCommand): void {
    this.commands.set(cmd.id, cmd);
  }

  public registerAll(cmds: CartographerCommand[]): void {
    for (const c of cmds) this.register(c);
  }

  public get(id: string): CartographerCommand | undefined {
    return this.commands.get(id);
  }

  public list(): CartographerCommand[] {
    return Array.from(this.commands.values());
  }

  public listFavorites(): CartographerCommand[] {
    const out: CartographerCommand[] = [];
    for (const id of this.favorites) {
      const c = this.commands.get(id);
      if (c) out.push(c);
    }
    return out;
  }

  public isFavorite(id: string): boolean {
    return this.favorites.has(id);
  }

  public toggleFavorite(id: string): boolean {
    if (this.favorites.has(id)) {
      this.favorites.delete(id);
    } else {
      this.favorites.add(id);
    }
    this.persistFavorites();
    return this.favorites.has(id);
  }

  public execute(id: string, isCanonProtected = false): boolean {
    const cmd = this.commands.get(id);
    if (!cmd) return false;
    if (cmd.requiresWritable && isCanonProtected) return false;
    cmd.execute();
    return true;
  }

  private loadFavorites(): Set<string> {
    try {
      const raw = globalThis.localStorage?.getItem(FAVORITES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return new Set(parsed.filter((x) => typeof x === 'string'));
        }
      }
    } catch {
      // Ignore storage errors and fall back to defaults
    }
    return new Set(DEFAULT_FAVORITES);
  }

  private persistFavorites(): void {
    try {
      globalThis.localStorage?.setItem(
        FAVORITES_STORAGE_KEY,
        JSON.stringify(Array.from(this.favorites)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}
