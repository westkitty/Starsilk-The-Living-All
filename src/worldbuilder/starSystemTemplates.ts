import type { StarSpectralClass, StarSystemDefinition } from './types';

export type StarSystemTemplateId =
  | 'fallenstar_prime_canon'
  | 'empty_system'
  | 'inhabited_frontier'
  | 'gas_giant_nursery'
  | 'rocky_belt'
  | 'drakken_observation'
  | 'orbital_infrastructure'
  | 'experimental_blood_ring'
  | 'cinematic_showcase';

export interface StarSystemTemplateMeta {
  id: StarSystemTemplateId;
  label: string;
  description: string;
  isCanon: boolean;
}

export const STAR_SYSTEM_TEMPLATES: StarSystemTemplateMeta[] = [
  { id: 'fallenstar_prime_canon', label: 'Fallenstar Prime (Canon Campaign)', description: 'Locked canonical Blood Eclipse Year 3 simulator.', isCanon: true },
  { id: 'empty_system', label: 'Empty Star System', description: 'Minimal single-star sandbox ready for custom worlds.', isCanon: false },
  { id: 'inhabited_frontier', label: 'Inhabited Frontier System', description: 'G-class star with inhabited world, moon, civilian liner, and defense bastion.', isCanon: false },
  { id: 'gas_giant_nursery', label: 'Gas Giant & Cryo Moons', description: 'K-class star with banded gas giant, cryo moons, and 008 Aerokarst.', isCanon: false },
  { id: 'rocky_belt', label: 'Rocky Tectonic Belt', description: 'M-class red dwarf with volcanic & rocky worlds and 003 Fault-Tongue.', isCanon: false },
  { id: 'drakken_observation', label: 'Drakken Observation Sector', description: 'Multi-strain observation orbit with 005 Tremorhound & 032 Lyriboris.', isCanon: false },
  { id: 'orbital_infrastructure', label: 'Orbital Infrastructure Hub', description: 'Transit relays, defense bastions, and Administration picket patrol.', isCanon: false },
  { id: 'experimental_blood_ring', label: 'Experimental Blood Ring Lab', description: 'Non-canonical Gorevault + Ringthroat orbital testbed.', isCanon: false },
  { id: 'cinematic_showcase', label: 'Cinematic Binary Showcase', description: 'A-class star with oceanic world, orbital wyrms, and pre-authored flyby.', isCanon: false },
];

function seededRand(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createStarSystemFromTemplate(
  templateId: StarSystemTemplateId,
  customName?: string,
  seed = Math.floor(Math.random() * 900000) + 100000,
): StarSystemDefinition {
  const now = new Date().toISOString();
  const rng = seededRand(seed);
  const uid = templateId === 'fallenstar_prime_canon'
    ? 'fallenstar_prime_canon'
    : `sys_${templateId}_${seed}`;

  const spectralByTemplate: Record<StarSystemTemplateId, { cls: StarSpectralClass; color: string; radius: number }> = {
    fallenstar_prime_canon: { cls: 'Unfallen', color: '#ffd28e', radius: 14 },
    empty_system: { cls: 'G', color: '#ffe4a8', radius: 11 },
    inhabited_frontier: { cls: 'G', color: '#ffe0a3', radius: 12 },
    gas_giant_nursery: { cls: 'K', color: '#ffb067', radius: 10 },
    rocky_belt: { cls: 'M', color: '#ff6f47', radius: 8.5 },
    drakken_observation: { cls: 'F', color: '#f3f7ff', radius: 13 },
    orbital_infrastructure: { cls: 'A', color: '#c4dcff', radius: 14 },
    experimental_blood_ring: { cls: 'K', color: '#ff965a', radius: 12 },
    cinematic_showcase: { cls: 'B', color: '#9ec5ff', radius: 15 },
  };

  const starSpec = spectralByTemplate[templateId];
  const base: StarSystemDefinition = {
    schema: 'starsilk-star-system/1',
    id: uid,
    name: customName || STAR_SYSTEM_TEMPLATES.find((t) => t.id === templateId)?.label || 'Custom Star System',
    isCanon: templateId === 'fallenstar_prime_canon',
    templateId,
    seed,
    createdAt: now,
    updatedAt: now,
    stars: [
      {
        id: 'star_primary',
        name: templateId === 'fallenstar_prime_canon' ? 'The Unfallen Star' : `Star-${seed % 997}`,
        spectralClass: starSpec.cls,
        radius: starSpec.radius,
        coronaIntensity: 1.15,
        granulationSpeed: 1.0,
        colorHex: starSpec.color,
        position: [0, 0, 0],
      },
    ],
    bodies: [],
    entities: [],
    bookmarks: [
      {
        id: 'bm_overview',
        name: 'System Overview',
        position: [0, 75, 130],
        target: [0, 0, 0],
        fov: 45,
        simTime: 0,
      },
    ],
    sequences: [],
    events: [],
  };

  if (templateId === 'empty_system') {
    return base;
  }

  if (templateId === 'fallenstar_prime_canon') {
    base.bodies.push(
      {
        id: 'inner_rocky_world',
        name: 'Inner Rocky World',
        kind: 'planet',
        planetType: 'rocky',
        seed: 101,
        radius: 6.2,
        axialTiltDeg: 4,
        rotationSpeed: 0.12,
        atmosphereDensity: 0.08,
        atmosphereColor: '#94a3b8',
        cloudCoverage: 0,
        oceanCoverage: 0,
        iceCoverage: 0,
        primaryColor: '#57534e',
        secondaryColor: '#78716c',
        inhabitedLights: false,
        scarLevel: 0.15,
        orbit: { parentId: 'star_primary', semiMajorAxis: 78, eccentricity: 0.01, inclinationDeg: 0.8, orbitalSpeed: 0.032, phaseRad: 2.3 },
      },
      {
        id: 'fallenstar_prime',
        name: 'Fallenstar Prime',
        kind: 'planet',
        planetType: 'inhabited',
        seed: 303,
        radius: 10.2,
        axialTiltDeg: 18,
        rotationSpeed: 0.18,
        atmosphereDensity: 0.9,
        atmosphereColor: '#4da6ff',
        cloudCoverage: 0.52,
        oceanCoverage: 0.62,
        iceCoverage: 0.12,
        primaryColor: '#1f4f6b',
        secondaryColor: '#3f6e4b',
        inhabitedLights: true,
        scarLevel: 0.2,
        orbit: { parentId: 'star_primary', semiMajorAxis: 118, eccentricity: 0.01, inclinationDeg: 0, orbitalSpeed: 0.022, phaseRad: 0.6 },
      },
      {
        id: 'donor_gas_giant',
        name: 'Donor Gas Giant',
        kind: 'planet',
        planetType: 'gas_giant',
        seed: 404,
        radius: 16.5,
        axialTiltDeg: 8,
        rotationSpeed: 0.25,
        atmosphereDensity: 1.0,
        atmosphereColor: '#93c5fd',
        cloudCoverage: 0.88,
        oceanCoverage: 0,
        iceCoverage: 0,
        primaryColor: '#475569',
        secondaryColor: '#94a3b8',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: 'star_primary', semiMajorAxis: 175, eccentricity: 0.02, inclinationDeg: 1.2, orbitalSpeed: 0.013, phaseRad: 4.1 },
      },
      {
        id: 'surviving_gas_giant',
        name: 'Surviving Gas Giant',
        kind: 'planet',
        planetType: 'gas_giant',
        seed: 505,
        radius: 14.0,
        axialTiltDeg: 6,
        rotationSpeed: 0.22,
        atmosphereDensity: 1.0,
        atmosphereColor: '#fde68a',
        cloudCoverage: 0.82,
        oceanCoverage: 0,
        iceCoverage: 0,
        primaryColor: '#785a3c',
        secondaryColor: '#c29b6e',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: 'star_primary', semiMajorAxis: 230, eccentricity: 0.02, inclinationDeg: 1.5, orbitalSpeed: 0.008, phaseRad: 1.4 },
      },
      {
        id: 'outer_cryo_world',
        name: 'Outer Cryo World',
        kind: 'planet',
        planetType: 'cryo_ice',
        seed: 606,
        radius: 7.4,
        axialTiltDeg: 22,
        rotationSpeed: 0.1,
        atmosphereDensity: 0.25,
        atmosphereColor: '#bae6fd',
        cloudCoverage: 0.15,
        oceanCoverage: 0,
        iceCoverage: 0.92,
        primaryColor: '#cbd5e1',
        secondaryColor: '#64748b',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: 'star_primary', semiMajorAxis: 285, eccentricity: 0.03, inclinationDeg: 2.4, orbitalSpeed: 0.005, phaseRad: 5.5 },
      },
    );
    return base;
  }

  if (templateId === 'inhabited_frontier' || templateId === 'cinematic_showcase') {
    base.bodies.push(
      {
        id: 'planet_prime',
        name: templateId === 'cinematic_showcase' ? 'Aurelia Pelagic' : `Frontier-${seed % 100}`,
        kind: 'planet',
        planetType: templateId === 'cinematic_showcase' ? 'oceanic' : 'inhabited',
        seed,
        radius: 6.2,
        axialTiltDeg: 14,
        rotationSpeed: 0.14,
        atmosphereDensity: 0.85,
        atmosphereColor: '#4da6ff',
        cloudCoverage: 0.48,
        oceanCoverage: 0.65,
        iceCoverage: 0.12,
        primaryColor: '#1f4f6b',
        secondaryColor: '#3f6e4b',
        inhabitedLights: templateId === 'inhabited_frontier',
        scarLevel: 0,
        orbit: { parentId: 'star_primary', semiMajorAxis: 58, eccentricity: 0.02, inclinationDeg: 1.5, orbitalSpeed: 0.04, phaseRad: rng() * Math.PI * 2 },
      },
      {
        id: 'moon_1',
        name: 'Ashward Moon',
        kind: 'moon',
        planetType: 'rocky',
        seed: seed + 17,
        radius: 1.6,
        axialTiltDeg: 3,
        rotationSpeed: 0.2,
        atmosphereDensity: 0.05,
        atmosphereColor: '#94a3b8',
        cloudCoverage: 0,
        oceanCoverage: 0,
        iceCoverage: 0.08,
        primaryColor: '#57534e',
        secondaryColor: '#78716c',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: 'planet_prime', semiMajorAxis: 14, eccentricity: 0.03, inclinationDeg: 6, orbitalSpeed: 0.25, phaseRad: 1.1 },
      },
    );
    base.entities.push(
      {
        id: 'ship_frontier_liner',
        name: 'Starliner Meridian',
        kind: 'spacecraft',
        assetId: 'civ_evac_liner',
        coordFrame: 'orbital',
        parentId: 'planet_prime',
        position: [11, 1.5, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.0,
        orbitalRadius: 11,
        orbitalSpeed: 0.32,
        orbitalPhase: 0.5,
        effectEnabled: true,
        effectIntensity: 1.0,
        effectReach: 1.0,
        visible: true,
        locked: false,
      },
      {
        id: 'plat_frontier_bastion',
        name: 'Orbital Bastion',
        kind: 'platform',
        assetId: 'orb_defense_bastion',
        coordFrame: 'orbital',
        parentId: 'planet_prime',
        position: [9.2, -0.8, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.0,
        orbitalRadius: 9.2,
        orbitalSpeed: -0.18,
        orbitalPhase: 2.2,
        effectEnabled: true,
        effectIntensity: 1.0,
        effectReach: 1.0,
        visible: true,
        locked: false,
      },
    );
    if (templateId === 'cinematic_showcase') {
      base.entities.push({
        id: 'drk_showcase_wyrm',
        name: '032 LYRIBORIS',
        kind: 'drakken',
        assetId: '032_lyriboris',
        coordFrame: 'orbital',
        parentId: 'planet_prime',
        position: [10.5, 2.2, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.2,
        orbitalRadius: 10.5,
        orbitalSpeed: 0.22,
        orbitalPhase: 3.1,
        animationState: 'action',
        effectEnabled: true,
        effectIntensity: 1.2,
        effectReach: 1.2,
        visible: true,
        locked: false,
      });
      base.sequences.push({
        id: 'seq_showcase_flyby',
        name: 'Pelagic Flyby',
        loop: false,
        keyframes: [
          { id: 'kf1', durationSec: 3.0, holdSec: 0.5, position: [0, 55, 115], target: [0, 0, 0], fov: 45 },
          { id: 'kf2', durationSec: 4.0, holdSec: 1.0, position: [58, 12, 22], target: [58, 0, 0], aimId: 'planet_prime', fov: 40 },
          { id: 'kf3', durationSec: 4.0, holdSec: 1.0, position: [72, 6, -14], target: [58, 0, 0], aimId: 'planet_prime', fov: 36 },
        ],
      });
    }
    return base;
  }

  if (templateId === 'gas_giant_nursery') {
    base.bodies.push(
      {
        id: 'planet_giant',
        name: 'Vespera Giant',
        kind: 'planet',
        planetType: 'gas_giant',
        seed,
        radius: 10.5,
        axialTiltDeg: 9,
        rotationSpeed: 0.22,
        atmosphereDensity: 0.95,
        atmosphereColor: '#e09f67',
        cloudCoverage: 0.9,
        oceanCoverage: 0,
        iceCoverage: 0,
        primaryColor: '#8c5a3c',
        secondaryColor: '#d9a477',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: 'star_primary', semiMajorAxis: 70, eccentricity: 0.01, inclinationDeg: 1, orbitalSpeed: 0.025, phaseRad: 0.4 },
      },
      {
        id: 'moon_cryo',
        name: 'Rime Shelf',
        kind: 'moon',
        planetType: 'cryo_ice',
        seed: seed + 33,
        radius: 2.1,
        axialTiltDeg: 5,
        rotationSpeed: 0.12,
        atmosphereDensity: 0.2,
        atmosphereColor: '#7dd3fc',
        cloudCoverage: 0.15,
        oceanCoverage: 0.1,
        iceCoverage: 0.92,
        primaryColor: '#8ecae6',
        secondaryColor: '#e0f2fe',
        inhabitedLights: false,
        scarLevel: 0,
        orbit: { parentId: 'planet_giant', semiMajorAxis: 20, eccentricity: 0.02, inclinationDeg: 4, orbitalSpeed: 0.22, phaseRad: 1.8 },
      },
    );
    base.entities.push({
      id: 'drk_aerokarst_exp',
      name: '008 AEROKARST',
      kind: 'drakken',
      assetId: '008_aerokarst',
      coordFrame: 'orbital',
      parentId: 'planet_giant',
      position: [14.5, 2.5, 0],
      rotationDeg: [0, 0, 0],
      scale: 1.3,
      orbitalRadius: 14.5,
      orbitalSpeed: 0.18,
      orbitalPhase: 0.9,
      animationState: 'action',
      effectEnabled: true,
      effectIntensity: 1.2,
      effectReach: 1.3,
      visible: true,
      locked: false,
    });
    return base;
  }

  // Remaining templates: rocky_belt, drakken_observation, orbital_infrastructure, experimental_blood_ring
  const pType = templateId === 'rocky_belt' ? 'volcanic' : templateId === 'experimental_blood_ring' ? 'terrestrial' : 'rocky';
  base.bodies.push({
    id: 'planet_target',
    name: templateId === 'experimental_blood_ring' ? 'Testbed World' : `Sector-${seed % 500}`,
    kind: 'planet',
    planetType: pType,
    seed,
    radius: 6.5,
    axialTiltDeg: 12,
    rotationSpeed: 0.15,
    atmosphereDensity: 0.65,
    atmosphereColor: pType === 'volcanic' ? '#f97316' : '#60a5fa',
    cloudCoverage: 0.35,
    oceanCoverage: pType === 'terrestrial' ? 0.35 : 0,
    iceCoverage: 0.05,
    primaryColor: pType === 'volcanic' ? '#3b1c17' : '#4a433d',
    secondaryColor: pType === 'volcanic' ? '#ea580c' : '#78716c',
    inhabitedLights: false,
    scarLevel: templateId === 'experimental_blood_ring' ? 0.35 : 0,
    orbit: { parentId: 'star_primary', semiMajorAxis: 56, eccentricity: 0.02, inclinationDeg: 2, orbitalSpeed: 0.035, phaseRad: 0.2 },
  });

  if (templateId === 'experimental_blood_ring') {
    base.entities.push(
      {
        id: 'drk_exp_gorevault',
        name: '044 GOREVAULT',
        kind: 'drakken',
        assetId: '044_gorevault',
        coordFrame: 'surface-latlon',
        parentId: 'planet_target',
        position: [12, 40, 0.8],
        rotationDeg: [0, 0, 0],
        scale: 1.0,
        animationState: 'action',
        effectEnabled: true,
        effectIntensity: 1.2,
        effectReach: 1.2,
        visible: true,
        locked: false,
      },
      {
        id: 'drk_exp_ringthroat',
        name: '029 RINGTHROAT',
        kind: 'drakken',
        assetId: '029_ringthroat',
        coordFrame: 'surface-latlon',
        parentId: 'planet_target',
        position: [-8, 120, 1.0],
        rotationDeg: [0, 0, 0],
        scale: 1.1,
        animationState: 'action',
        effectEnabled: true,
        effectIntensity: 1.3,
        effectReach: 1.4,
        visible: true,
        locked: false,
      },
    );
  } else if (templateId === 'orbital_infrastructure') {
    base.entities.push(
      {
        id: 'plat_relay_01',
        name: 'High-Orbit Transit Relay',
        kind: 'platform',
        assetId: 'orb_transit_relay',
        coordFrame: 'orbital',
        parentId: 'planet_target',
        position: [10, 0, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.1,
        orbitalRadius: 10,
        orbitalSpeed: 0.2,
        orbitalPhase: 0.3,
        effectEnabled: true,
        effectIntensity: 1.0,
        effectReach: 1.0,
        visible: true,
        locked: false,
      },
      {
        id: 'ship_cruiser_01',
        name: 'Admin Bastion Cruiser',
        kind: 'spacecraft',
        assetId: 'adm_bastion_cruiser',
        coordFrame: 'orbital',
        parentId: 'planet_target',
        position: [12, 1.5, 0],
        rotationDeg: [0, 0, 0],
        scale: 1.0,
        orbitalRadius: 12,
        orbitalSpeed: -0.24,
        orbitalPhase: 2.1,
        effectEnabled: true,
        effectIntensity: 1.0,
        effectReach: 1.0,
        visible: true,
        locked: false,
      },
    );
  } else {
    base.entities.push({
      id: 'drk_obs_01',
      name: templateId === 'rocky_belt' ? '003 FAULT-TONGUE' : '005 TREMORHOUND',
      kind: 'drakken',
      assetId: templateId === 'rocky_belt' ? '003_fault_tongue' : '005_tremorhound',
      coordFrame: 'surface-latlon',
      parentId: 'planet_target',
      position: [10, 30, 0.7],
      rotationDeg: [0, 0, 0],
      scale: 1.0,
      animationState: 'action',
      effectEnabled: true,
      effectIntensity: 1.1,
      effectReach: 1.2,
      visible: true,
      locked: false,
    });
  }

  return base;
}
