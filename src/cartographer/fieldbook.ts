import type { SpatialLensId } from './commandRegistry';
import type { SpatialMeasurement, StylusAnnotation } from './measurementAndStylus';

export interface FieldbookEntry {
  id: string;
  title: string;
  systemId: string;
  contextNodeId: string;
  historicalYear: number;
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
  selectedEntityId: string | null;
  activeLens: SpatialLensId;
  visibleLayerIds: string[];
  annotations: StylusAnnotation[];
  measurements: SpatialMeasurement[];
  sourceRefs: string[];
  notes: string;
  branchParentId?: string;
  createdAt: string;
  updatedAt: string;
}

const FIELDBOOK_STORAGE_KEY = 'starsilk_cartographer_fieldbook_v1';

/**
 * Cartographer's Fieldbook (S03): durable survey records referencing spatial
 * entities, viewpoints, lenses, layers, annotations, and measurements.
 */
export class CartographerFieldbookStore {
  private entries: FieldbookEntry[] = [];

  constructor() {
    this.load();
  }

  public list(systemId?: string): FieldbookEntry[] {
    if (!systemId) return [...this.entries];
    return this.entries.filter((e) => e.systemId === systemId);
  }

  public get(id: string): FieldbookEntry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  public saveEntry(entry: Omit<FieldbookEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): FieldbookEntry {
    const now = new Date().toISOString();
    const full: FieldbookEntry = {
      ...entry,
      id: entry.id || `fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      cameraPosition: [...entry.cameraPosition],
      cameraTarget: [...entry.cameraTarget],
      visibleLayerIds: [...entry.visibleLayerIds],
      annotations: entry.annotations.map((a) => ({ ...a, points: a.points.map((p) => [...p] as [number, number, number]) })),
      measurements: entry.measurements.map((m) => ({ ...m, points: m.points.map((p) => [...p] as [number, number, number]) })),
      sourceRefs: [...entry.sourceRefs],
      createdAt: entry.id ? this.get(entry.id)?.createdAt || now : now,
      updatedAt: now,
    };
    this.entries = this.entries.filter((e) => e.id !== full.id);
    this.entries.unshift(full);
    this.persist();
    return full;
  }

  public removeEntry(id: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== id);
    if (this.entries.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  private load(): void {
    try {
      const raw = globalThis.localStorage?.getItem(FIELDBOOK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) this.entries = parsed;
      }
    } catch {
      this.entries = [];
    }
  }

  private persist(): void {
    try {
      globalThis.localStorage?.setItem(FIELDBOOK_STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // Ignore quota errors
    }
  }
}
