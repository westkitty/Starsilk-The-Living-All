export type MapRepresentationId =
  | 'immersive_3d'
  | 'planar_overhead'
  | 'orbital'
  | 'tactical'
  | 'schematic_network'
  | 'sectional';

export interface RepresentationSupportInfo {
  id: MapRepresentationId;
  label: string;
  supported: boolean;
  reasonIfUnsupported?: string;
}

export interface CartographicLayerConfig {
  id: string;
  name: string;
  visible: boolean;
  order: number;
  opacity: number;
  kindFilter?: string[];
  minYear?: number;
  maxYear?: number;
  styleAccentHex?: string;
}

export interface LayerPreset {
  id: string;
  name: string;
  layers: CartographicLayerConfig[];
}

const LAYER_PRESETS_KEY = 'starsilk_cartographer_layer_presets_v1';

export const DEFAULT_CARTOGRAPHIC_LAYERS: CartographicLayerConfig[] = [
  { id: 'layer_stars', name: 'Stars & Singularities', visible: true, order: 0, opacity: 1.0, kindFilter: ['star'] },
  { id: 'layer_bodies', name: 'Planets & Moons', visible: true, order: 1, opacity: 1.0, kindFilter: ['planet', 'moon'] },
  { id: 'layer_orbits', name: 'Orbital Paths', visible: true, order: 2, opacity: 0.75 },
  { id: 'layer_entities', name: 'Drakken, Fleet & Platforms', visible: true, order: 3, opacity: 1.0, kindFilter: ['drakken', 'spacecraft', 'platform'] },
  { id: 'layer_routes', name: 'Zip Gates & Explicit Routes', visible: true, order: 4, opacity: 0.9 },
  { id: 'layer_territories', name: 'Territorial Volumes', visible: true, order: 5, opacity: 0.55 },
  { id: 'layer_annotations', name: 'Stylus Annotations & Measurements', visible: true, order: 6, opacity: 1.0 },
];

export function getRepresentationSupport(hasSectionalSubject: boolean): RepresentationSupportInfo[] {
  return [
    { id: 'immersive_3d', label: 'Immersive 3D', supported: true },
    { id: 'planar_overhead', label: 'Planar Overhead', supported: true },
    { id: 'orbital', label: 'Orbital Mechanics', supported: true },
    { id: 'tactical', label: 'Tactical Grid', supported: true },
    { id: 'schematic_network', label: 'Schematic Network', supported: true },
    {
      id: 'sectional',
      label: 'Sectional / Interior',
      supported: hasSectionalSubject,
      reasonIfUnsupported: hasSectionalSubject
        ? undefined
        : 'Sectional view requires Fallenstar Prime Blood Ring or a mapped interior structure.',
    },
  ];
}

export class CartographicLayerManager {
  private layers: CartographicLayerConfig[];
  private presets: LayerPreset[];

  constructor(initialLayers?: CartographicLayerConfig[]) {
    this.layers = (initialLayers || DEFAULT_CARTOGRAPHIC_LAYERS).map((l) => ({ ...l }));
    this.presets = this.loadPresets();
  }

  public listLayers(): CartographicLayerConfig[] {
    return [...this.layers].sort((a, b) => a.order - b.order);
  }

  public setLayerVisibility(id: string, visible: boolean): void {
    const layer = this.layers.find((l) => l.id === id);
    if (layer) layer.visible = visible;
  }

  public setLayerOpacity(id: string, opacity: number): void {
    const layer = this.layers.find((l) => l.id === id);
    if (layer) layer.opacity = Math.max(0, Math.min(1, opacity));
  }

  public addCustomLayer(layer: CartographicLayerConfig): void {
    this.layers = this.layers.filter((l) => l.id !== layer.id);
    this.layers.push({ ...layer });
  }

  public isLayerVisibleAtYear(id: string, year: number): boolean {
    const l = this.layers.find((x) => x.id === id);
    if (!l || !l.visible) return false;
    if (l.minYear !== undefined && year < l.minYear) return false;
    if (l.maxYear !== undefined && year > l.maxYear) return false;
    return true;
  }

  public savePreset(name: string): LayerPreset {
    const preset: LayerPreset = {
      id: `lp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim() || 'Custom Layer Preset',
      layers: this.listLayers().map((l) => ({ ...l })),
    };
    this.presets.push(preset);
    this.persistPresets();
    return preset;
  }

  public applyPreset(presetId: string): boolean {
    const p = this.presets.find((x) => x.id === presetId);
    if (!p) return false;
    this.layers = p.layers.map((l) => ({ ...l }));
    return true;
  }

  public listPresets(): LayerPreset[] {
    return [...this.presets];
  }

  private loadPresets(): LayerPreset[] {
    try {
      const raw = globalThis.localStorage?.getItem(LAYER_PRESETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  }

  private persistPresets(): void {
    try {
      globalThis.localStorage?.setItem(LAYER_PRESETS_KEY, JSON.stringify(this.presets));
    } catch {
      // Ignore storage quota errors
    }
  }
}
