import { createStarSystemFromTemplate } from '../worldbuilder/starSystemTemplates';
import type { LivingAllExtendedSystem } from './locationTypes';

export type ShowcaseLocationId =
  | 'showcase_the_network'
  | 'showcase_the_witness'
  | 'showcase_the_last_light'
  | 'showcase_the_set'
  | 'showcase_the_all';

export interface ShowcaseMeta {
  id: ShowcaseLocationId;
  title: string;
  subtitle: string;
}

export const SHOWCASE_LOCATIONS: ShowcaseMeta[] = [
  { id: 'showcase_the_network', title: 'THE NETWORK', subtitle: 'Orbital Zip Gates, Hookshot traffic & Administration infrastructure' },
  { id: 'showcase_the_witness', title: 'THE WITNESS', subtitle: 'Living Drakken operations & causal planetary consequences' },
  { id: 'showcase_the_last_light', title: 'THE LAST LIGHT', subtitle: 'Experimental Starsilk inward flow & Star Knife collapse testbed' },
  { id: 'showcase_the_set', title: 'THE SET', subtitle: 'Station & planetary set composition for multi-angle shot authoring' },
  { id: 'showcase_the_all', title: 'THE ALL', subtitle: 'Multi-location Starsilk showcase with full cosmological & fleet ensemble' },
];

export function buildShowcaseLocation(id: ShowcaseLocationId): LivingAllExtendedSystem {
  if (id === 'showcase_the_network') {
    const sys = createStarSystemFromTemplate('orbital_infrastructure', 'THE NETWORK [Showcase]', 5101) as LivingAllExtendedSystem;
    sys.id = id;
    sys.locationMeta = {
      schema: 'starsilk-location/1',
      locationScale: 'hookshot_node',
      starsilkEnabled: true,
      starCollapsed: false,
      zipGates: [
        {
          id: 'gate_meridian_alpha',
          name: 'Zip Gate Alpha-01',
          parentId: sys.bodies[0]?.id,
          position: [15, 2, 0],
          rotationDeg: [0, 25, 0],
          scale: 1.2,
          state: 'active',
          linkedGateId: 'gate_outer_beta',
          destinationLabel: 'Outer Relay Beta-02',
        },
        {
          id: 'gate_outer_beta',
          name: 'Zip Gate Beta-02',
          position: [-38, 6, 26],
          rotationDeg: [0, -45, 0],
          scale: 1.2,
          state: 'active',
          linkedGateId: 'gate_meridian_alpha',
          destinationLabel: 'Zip Gate Alpha-01',
        },
      ],
      embeddedAssets: [],
    };
    return sys;
  }

  if (id === 'showcase_the_witness') {
    const sys = createStarSystemFromTemplate('drakken_observation', 'THE WITNESS [Showcase]', 5202) as LivingAllExtendedSystem;
    sys.id = id;
    sys.entities.push({
      id: 'drk_witness_vortenbray',
      name: '012 VORTENBRAY',
      kind: 'drakken',
      assetId: '012_vortenbray',
      coordFrame: 'orbital',
      parentId: sys.bodies[0]?.id,
      position: [11, 2.5, 0],
      rotationDeg: [0, 0, 0],
      scale: 1.25,
      orbitalRadius: 11,
      orbitalSpeed: 0.2,
      orbitalPhase: 1.2,
      animationState: 'action',
      effectEnabled: true,
      effectIntensity: 1.25,
      effectReach: 1.3,
      visible: true,
      locked: false,
    });
    sys.locationMeta = {
      schema: 'starsilk-location/1',
      locationScale: 'planetary_surface',
      starsilkEnabled: true,
      starCollapsed: false,
      zipGates: [],
      embeddedAssets: [],
    };
    return sys;
  }

  if (id === 'showcase_the_last_light') {
    const sys = createStarSystemFromTemplate('inhabited_frontier', 'THE LAST LIGHT [Showcase]', 5303) as LivingAllExtendedSystem;
    sys.id = id;
    sys.stars[0].spectralClass = 'K';
    sys.stars[0].colorHex = '#ffaa5e';
    sys.locationMeta = {
      schema: 'starsilk-location/1',
      locationScale: 'stellar_interior',
      starsilkEnabled: true,
      starCollapsed: false,
      zipGates: [
        {
          id: 'gate_last_light',
          name: 'Last Light Evacuation Gate',
          position: [28, 3, -14],
          rotationDeg: [0, 15, 0],
          scale: 1.15,
          state: 'active',
          linkedGateId: null,
          destinationLabel: 'Outer Coreward Line',
        },
      ],
      embeddedAssets: [],
    };
    return sys;
  }

  if (id === 'showcase_the_set') {
    const sys = createStarSystemFromTemplate('cinematic_showcase', 'THE SET [Showcase]', 5404) as LivingAllExtendedSystem;
    sys.id = id;
    sys.locationMeta = {
      schema: 'starsilk-location/1',
      locationScale: 'station',
      starsilkEnabled: true,
      starCollapsed: false,
      zipGates: [],
      embeddedAssets: [],
    };
    return sys;
  }

  // THE ALL
  const sys = createStarSystemFromTemplate('experimental_blood_ring', 'THE ALL [Showcase]', 5505) as LivingAllExtendedSystem;
  sys.id = id;
  sys.locationMeta = {
    schema: 'starsilk-location/1',
    locationScale: 'star_system',
    starsilkEnabled: true,
    starCollapsed: false,
    zipGates: [
      {
        id: 'gate_all_nexus',
        name: 'All-Nexus Zip Gate',
        position: [32, 4, 18],
        rotationDeg: [0, -30, 0],
        scale: 1.3,
        state: 'active',
        linkedGateId: null,
        destinationLabel: 'Coreward Network',
      },
    ],
    embeddedAssets: [],
  };
  return sys;
}
