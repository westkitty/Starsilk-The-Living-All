import type { StarSystemDefinition } from '../worldbuilder/types';

export type LocationScaleLevel =
  | 'universe'
  | 'star_system'
  | 'orbital_region'
  | 'planetary_surface'
  | 'station'
  | 'set_interior'
  | 'stellar_interior'
  | 'black_hole_aftermath'
  | 'hookshot_node';

export type ZipGateState =
  | 'inactive'
  | 'preparing'
  | 'activating'
  | 'active'
  | 'traversal'
  | 'deactivating'
  | 'unavailable';

export interface ZipGateConfig {
  id: string;
  name: string;
  parentId?: string;
  position: [number, number, number];
  rotationDeg: [number, number, number];
  scale: number;
  state: ZipGateState;
  linkedGateId: string | null;
  destinationLabel: string;
}

export interface EmbeddedAssetBlob {
  assetKey: string;
  filename: string;
  base64Glb: string;
}

export interface LivingAllLocationExtensions {
  schema: 'starsilk-location/1';
  locationScale: LocationScaleLevel;
  starsilkEnabled: boolean;
  starCollapsed: boolean;
  zipGates: ZipGateConfig[];
  embeddedAssets: EmbeddedAssetBlob[];
}

export interface LivingAllExtendedSystem extends StarSystemDefinition {
  locationMeta?: LivingAllLocationExtensions;
}
