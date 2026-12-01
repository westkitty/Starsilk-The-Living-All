import type { SpatialLensId } from './commandRegistry';
import type { MapRepresentationId } from './cartographicLayers';
import type { LivingAllRenderProfileId } from '../livingAll/renderProfiles';

export interface SpatialLensSpec {
  id: SpatialLensId;
  label: string;
  description: string;
  visibleLayerIds: string[];
  preferredRepresentation: MapRepresentationId;
  recommendedRenderProfile: LivingAllRenderProfileId;
  emphasizeProvenance: boolean;
}

export const SPATIAL_LENSES: Record<SpatialLensId, SpatialLensSpec> = {
  geographic: {
    id: 'geographic',
    label: 'Geographic',
    description: 'Planetary bodies, terrain, oceans, and natural orbital geometry.',
    visibleLayerIds: ['layer_stars', 'layer_bodies', 'layer_orbits', 'layer_annotations'],
    preferredRepresentation: 'immersive_3d',
    recommendedRenderProfile: 'astronomical_realism',
    emphasizeProvenance: false,
  },
  historical: {
    id: 'historical',
    label: 'Historical',
    description: 'Temporal eras, territorial changes, and documented campaign transitions.',
    visibleLayerIds: ['layer_stars', 'layer_bodies', 'layer_entities', 'layer_territories', 'layer_annotations'],
    preferredRepresentation: 'planar_overhead',
    recommendedRenderProfile: 'asset_inspection',
    emphasizeProvenance: true,
  },
  tactical: {
    id: 'tactical',
    label: 'Tactical',
    description: 'Drakken forces, Starsilk fleet vectors, hazard zones, and orbital threats.',
    visibleLayerIds: ['layer_stars', 'layer_bodies', 'layer_orbits', 'layer_entities', 'layer_territories'],
    preferredRepresentation: 'tactical',
    recommendedRenderProfile: 'hazard_defense_annex',
    emphasizeProvenance: false,
  },
  infrastructure: {
    id: 'infrastructure',
    label: 'Infrastructure',
    description: 'Zip Gates, explicit Hookshot routes, platforms, and Blood Ring conduits.',
    visibleLayerIds: ['layer_stars', 'layer_bodies', 'layer_routes', 'layer_entities'],
    preferredRepresentation: 'schematic_network',
    recommendedRenderProfile: 'hazard_containment_lattice',
    emphasizeProvenance: false,
  },
  canon: {
    id: 'canon',
    label: 'Canon',
    description: 'Highlights canon-locked records vs provisional, draft, and unmapped unknowns.',
    visibleLayerIds: ['layer_stars', 'layer_bodies', 'layer_entities', 'layer_routes', 'layer_annotations'],
    preferredRepresentation: 'orbital',
    recommendedRenderProfile: 'cel_shaded_starsilk',
    emphasizeProvenance: true,
  },
  production: {
    id: 'production',
    label: 'Production',
    description: 'Camera bookmarks, aspect-ratio framing, shot sequences, and staging.',
    visibleLayerIds: ['layer_stars', 'layer_bodies', 'layer_entities'],
    preferredRepresentation: 'immersive_3d',
    recommendedRenderProfile: 'cinematic_contrast',
    emphasizeProvenance: false,
  },
};

export function listSpatialLenses(): SpatialLensSpec[] {
  return Object.values(SPATIAL_LENSES);
}
