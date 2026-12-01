/**
 * Pure deterministic simulation of the FALLENSTAR — DRAKKEN FORCE COMPOSITION.
 * Strictly independent of Three.js and DOM APIs.
 *
 * Canonical vs. Provisional / Project-Specific Notes:
 * - 14 of the 15 strains are canon (core-35 / locked-expansion).
 * - 043 HARBORHEX is catalogStatus: 'provisional' (documented project selection).
 * - 086 GALE-LORD is an unapproved archival alternative and is NOT used; 008 AEROKARST is active.
 * - All Group 1 scouts physically approach from deep space (no Hookshot/instant entry).
 * - 031 NULLTHORN is mobile across planetary engagements, does NOT build the Blood Ring,
 *   and does NOT destroy the host star.
 * - Only Fallenstar Prime receives a Blood Ring.
 */

import {
  SpacecraftUnitState,
  createInitialSpacecraftState,
  stepSpacecraftState,
} from './spacecraft';

export const RINGTHROAT_ARRIVAL_START_TIME = 122.0;
export const RINGTHROAT_APPROACH_DURATION = 14.0;
export const RINGTHROAT_ANCHOR_TIME = RINGTHROAT_ARRIVAL_START_TIME + RINGTHROAT_APPROACH_DURATION;

export type SystemBodyId =
  | 'fallenstar_prime'
  | 'donor_gas_giant'
  | 'surviving_gas_giant'
  | 'inner_rocky_world'
  | 'outer_cryo_world';

export type SystemBodyKind =
  | 'terrestrial_inhabited'
  | 'gas_giant_donor'
  | 'gas_giant_surviving'
  | 'rocky_arid'
  | 'cryo_moons';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SystemBodyState {
  id: SystemBodyId;
  name: string;
  kind: SystemBodyKind;
  provisionalName: boolean;
  orbitRadius: number;
  orbitSpeed: number;
  orbitAngle: number;
  position: Vec3;
  radius: number;
  hasOceans: boolean;
  hasBloodRing: boolean;
  atmosphericMassRatio: number; // 1.0 -> 0.18 on donor_gas_giant; >=0.92 on surviving_gas_giant
  atmosphereConverted: number; // 0..1
  tectonicScarring: number; // 0..1
  hydrologicalShift: number; // 0..1
  biosphereHarvestedRatio: number; // 0..0.995 (~0.5% surviving)
  orbitalDefenseIntegrity: number; // 1 -> 0
}

export type DrakkenStrainId =
  | '005_tremorhound'
  | '007_quarrymind'
  | '032_lyriboris'
  | '033_helionth'
  | '012_vortenbray'
  | '003_fault_tongue'
  | '009_cloudmaw'
  | '031_nullthorn'
  | '008_aerokarst'
  | '001_magma_pleuron'
  | '010_atmantid'
  | '024_currenthalo'
  | '043_harborhex'
  | '044_gorevault'
  | '029_ringthroat';

export type DrakkenFamily =
  | 'Crust-Binder'
  | 'Orbital-Wyrm'
  | 'Atmos-Engine'
  | 'Fluxborne'
  | 'Civiformer';

export type DrakkenActivityState =
  | 'deep_space_staging'
  | 'approaching_deep_space'
  | 'active'
  | 'transiting'
  | 'transferring'
  | 'departing';

export interface DrakkenUnitState {
  id: DrakkenStrainId;
  code: string;
  name: string;
  family: DrakkenFamily;
  arrivalGroup: 1 | 2 | 3 | 4;
  catalogStatus: 'canon' | 'provisional';
  bodyTopology: string;
  assignedFunction: string;
  departureBehavior: string;
  dependencies: DrakkenStrainId[];
  activityState: DrakkenActivityState;
  targetBodyId: SystemBodyId;
  originBodyId: SystemBodyId | null;
  position: Vec3;
  heading: Vec3;
  approachProgress: number; // 0..1 (physical deep-space transit)
  operationProgress: number; // 0..1
  environmentalConsequence: string;
  wreckageArmorCount?: number;
}

export interface GasTransferStreamState {
  active: boolean;
  rate: number;
  cumulativeTransferred: number;
  fromBodyId: 'donor_gas_giant';
  toBodyId: 'fallenstar_prime';
}

export interface DrakkenCampaignState {
  starName: string;
  starPosition: Vec3;
  activeGroup: 1 | 2 | 3 | 4;
  bodies: Record<SystemBodyId, SystemBodyState>;
  units: DrakkenUnitState[];
  fleet: SpacecraftUnitState[];
  gasTransfer: GasTransferStreamState;
  archivalNotes: {
    unapprovedAlternative: string;
  };
}

interface UnitBlueprint {
  id: DrakkenStrainId;
  code: string;
  name: string;
  family: DrakkenFamily;
  arrivalGroup: 1 | 2 | 3 | 4;
  catalogStatus: 'canon' | 'provisional';
  bodyTopology: string;
  assignedFunction: string;
  departureBehavior: string;
  dependencies: DrakkenStrainId[];
  initialTarget: SystemBodyId;
  deepSpaceOrigin: Vec3;
  arrivalStartTime: number;
  approachDuration: number;
  initialConsequence: string;
}

const UNIT_BLUEPRINTS: UnitBlueprint[] = [
  // GROUP 1 — RECONNAISSANCE (staggered deep-space arrival, no Hookshot/instant entry)
  {
    id: '005_tremorhound',
    code: '005',
    name: 'TREMORHOUND',
    family: 'Crust-Binder',
    arrivalGroup: 1,
    catalogStatus: 'canon',
    bodyTopology: 'Low wolf-like obsidian quadruped, cyan brow seismic glyph, blue-lit claws, pulse-wave ripples',
    assignedFunction: 'Geological reconnaissance and localized seismic surveying',
    departureBehavior: 'Withdraws to orbital transport after fault-map handoff to Fault-Tongue',
    dependencies: [],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: -340, y: 74, z: -220 },
    arrivalStartTime: 14.0,
    approachDuration: 18.0,
    initialConsequence: 'Deep-space approach toward Fallenstar Prime seismic survey',
  },
  {
    id: '007_quarrymind',
    code: '007',
    name: 'QUARRYMIND',
    family: 'Crust-Binder',
    arrivalGroup: 1,
    catalogStatus: 'canon',
    bodyTopology: 'Mineralized quadruped with hexagonal dorsal quarry and orbiting brainstone drones',
    assignedFunction: 'Mineralogical reconnaissance via drone sampling (no large-scale extraction)',
    departureBehavior: 'Recalls brainstone drones and yields crust sites to Group 4 specialists',
    dependencies: [],
    initialTarget: 'outer_cryo_world',
    deepSpaceOrigin: { x: 320, y: -62, z: -250 },
    arrivalStartTime: 18.0,
    approachDuration: 18.0,
    initialConsequence: 'Deep-space approach toward outer cryo substrates & Prime mineral check',
  },
  {
    id: '032_lyriboris',
    code: '032',
    name: 'LYRIBORIS',
    family: 'Orbital-Wyrm',
    arrivalGroup: 1,
    catalogStatus: 'canon',
    bodyTopology: 'Silver-indigo ribbon wyrm with golden-tipped antennae, vibrating ridges, harmonic gold dust',
    assignedFunction: 'Signal reconnaissance and Administration communication interference',
    departureBehavior: 'Maintains outer system resonance picket until final Blood Ring vitrification',
    dependencies: [],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: -290, y: -54, z: 280 },
    arrivalStartTime: 8.0,
    approachDuration: 16.0,
    initialConsequence: 'Deep-space approach; passive Administration signal sweep',
  },
  {
    id: '033_helionth',
    code: '033',
    name: 'HELIONTH',
    family: 'Orbital-Wyrm',
    arrivalGroup: 1,
    catalogStatus: 'canon',
    bodyTopology: 'Geometrically symmetrical mirrored prism wyrm with dual beam-horns and refractive lattice',
    assignedFunction: 'Orbital reconnaissance support and housing/deployment of terrestrial scouts (project interpretation)',
    departureBehavior: 'Relocates to high Lagrange relay post once Harborhex intake stabilizes',
    dependencies: [],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: 285, y: 88, z: 270 },
    arrivalStartTime: 4.0,
    approachDuration: 16.0,
    initialConsequence: 'Deep-space approach; establishing orbital reconnaissance relay',
  },

  // GROUP 2 — PRINCIPAL INVASION
  {
    id: '012_vortenbray',
    code: '012',
    name: 'VORTENBRAY',
    family: 'Atmos-Engine',
    arrivalGroup: 2,
    catalogStatus: 'canon',
    bodyTopology: 'Swirling dark fractal-helix vortex column studded with cyan octahedral pressure cores',
    assignedFunction: 'Atmospheric warfare, aerial defense suppression, and operational coordination',
    departureBehavior: 'Dissipates vortex corridors and hands aerial grid to Atmantid',
    dependencies: ['032_lyriboris', '033_helionth'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: -350, y: 110, z: 195 },
    arrivalStartTime: 38.0,
    approachDuration: 16.0,
    initialConsequence: 'Inbound from outer staging to suppress Prime aerial resistance',
  },
  {
    id: '003_fault_tongue',
    code: '003',
    name: 'FAULT-TONGUE',
    family: 'Crust-Binder',
    arrivalGroup: 2,
    catalogStatus: 'canon',
    bodyTopology: 'Heavy metallic segmented serpent with barcode band inscriptions and cyan harmonic mouth plates',
    assignedFunction: 'Tectonic displacement and geological destabilization leaving persistent scars',
    departureBehavior: 'Withdraws from fractured plates once Magma Pleuron assumes deep core work',
    dependencies: ['005_tremorhound'],
    initialTarget: 'inner_rocky_world',
    deepSpaceOrigin: { x: 370, y: 45, z: -165 },
    arrivalStartTime: 46.0,
    approachDuration: 16.0,
    initialConsequence: 'Inbound to fracture strata across Inner Rocky World and Prime',
  },
  {
    id: '009_cloudmaw',
    code: '009',
    name: 'CLOUDMAW',
    family: 'Atmos-Engine',
    arrivalGroup: 2,
    catalogStatus: 'canon',
    bodyTopology: 'Boiling storm-cloud serpent with glowing golden cyclone eyes/jaws, lightning, rain veil',
    assignedFunction: 'Large-scale hydrological and storm-track transformation on suitable bodies',
    departureBehavior: 'Yields oceanic currents to CurrentHalo and disperses residual storm cells',
    dependencies: ['012_vortenbray'],
    initialTarget: 'surviving_gas_giant',
    deepSpaceOrigin: { x: -215, y: 130, z: -340 },
    arrivalStartTime: 54.0,
    approachDuration: 16.0,
    initialConsequence: 'Inbound for storm-band restructuring on Surviving Gas Giant and Prime',
  },

  // GROUP 3 — THE LARGE TITAN
  {
    id: '031_nullthorn',
    code: '031',
    name: 'NULLTHORN',
    family: 'Orbital-Wyrm',
    arrivalGroup: 3,
    catalogStatus: 'canon',
    bodyTopology: 'Enormous jagged skeletal wyrm with organ singularities, 5 rotating orbital ribs, wreckage armor, tail singularity',
    assignedFunction: 'Principal mobile orbital combat Titan engaging defenses across planetary bodies (not Ring builder)',
    departureBehavior: 'Cruises outer system perimeter after neutralizing Administration orbital cohesion',
    dependencies: ['032_lyriboris', '012_vortenbray'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: 390, y: 120, z: 235 },
    arrivalStartTime: 70.0,
    approachDuration: 20.0,
    initialConsequence: 'Titan approach vector locked on Administration orbital defense grid',
  },

  // GROUP 4 — MEDIUM SPECIALISTS
  {
    id: '008_aerokarst',
    code: '008',
    name: 'AEROKARST',
    family: 'Atmos-Engine',
    arrivalGroup: 4,
    catalogStatus: 'canon',
    bodyTopology: 'Headless vertical floating column of nested obsidian-gold spheres with detached crescent ribs',
    assignedFunction: 'Donor gas giant dismantling and atmospheric mass transfer to Fallenstar Prime',
    departureBehavior: 'Seals depleted donor gas core and enters dormant drift',
    dependencies: ['031_nullthorn'],
    initialTarget: 'donor_gas_giant',
    deepSpaceOrigin: { x: -375, y: 38, z: -245 },
    arrivalStartTime: 92.0,
    approachDuration: 16.0,
    initialConsequence: 'Inbound to Donor Gas Giant for atmospheric dismantling',
  },
  {
    id: '001_magma_pleuron',
    code: '001',
    name: 'MAGMA PLEURON',
    family: 'Crust-Binder',
    arrivalGroup: 4,
    catalogStatus: 'canon',
    bodyTopology: 'Segmented dark basalt centipede with molten-orange magma seams and bright azure barcode ribbons',
    assignedFunction: 'Deep geological & crustal adjustment on Fallenstar Prime (project-specific assignment)',
    departureBehavior: 'Cools crustal conduits and submerges after Ringthroat anchor lock',
    dependencies: ['003_fault_tongue'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: 265, y: -96, z: -310 },
    arrivalStartTime: 98.0,
    approachDuration: 16.0,
    initialConsequence: 'Inbound to Prime deep crust for thermal-tectonic realignment',
  },
  {
    id: '010_atmantid',
    code: '010',
    name: 'ATMANTID',
    family: 'Atmos-Engine',
    arrivalGroup: 4,
    catalogStatus: 'canon',
    bodyTopology: 'Translucent 4-winged insectile organism with cyan resonance chambers and green waveform rings',
    assignedFunction: 'Prime atmospheric conversion integrating gas giant material transferred by Aerokarst',
    departureBehavior: 'Stabilizes vitrification-compatible atmosphere and ascends to upper stratosphere',
    dependencies: ['008_aerokarst', '012_vortenbray'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: -305, y: 84, z: 265 },
    arrivalStartTime: 104.0,
    approachDuration: 16.0,
    initialConsequence: 'Awaiting Aerokarst gas stream to convert Prime atmosphere',
  },
  {
    id: '024_currenthalo',
    code: '024',
    name: 'CURRENTHALO',
    family: 'Fluxborne',
    arrivalGroup: 4,
    catalogStatus: 'canon',
    bodyTopology: 'Interlocking translucent blue-teal ring-serpent surrounded by rotating hydrological halos',
    assignedFunction: 'Planetary hydrological restructuring on Fallenstar Prime',
    departureBehavior: 'Releases oceanic gyre locks once Gorevault completes coastal harvest',
    dependencies: ['009_cloudmaw'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: 205, y: -115, z: 325 },
    arrivalStartTime: 108.0,
    approachDuration: 16.0,
    initialConsequence: 'Inbound to Prime oceanic basins for current restructuring',
  },
  {
    id: '043_harborhex',
    code: '043',
    name: 'HARBORHEX',
    family: 'Civiformer',
    arrivalGroup: 4,
    catalogStatus: 'provisional',
    bodyTopology: 'Wide ribbed amphibious gantry-intake hull with hexagonal transfer ports and conduits',
    assignedFunction: 'Material intake, staging, and transfer infrastructure (provisional selection)',
    departureBehavior: 'Decommissions surface intake manifolds after Ringthroat final seam',
    dependencies: ['031_nullthorn', '033_helionth'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: -175, y: -88, z: -345 },
    arrivalStartTime: 112.0,
    approachDuration: 14.0,
    initialConsequence: 'Inbound to establish Prime atmospheric & orbital intake hub',
  },
  {
    id: '044_gorevault',
    code: '044',
    name: 'GOREVAULT',
    family: 'Civiformer',
    arrivalGroup: 4,
    catalogStatus: 'canon',
    bodyTopology: 'Colossal stepped basalt citadel-backed furnace beast with molten seams and reservoir sacs',
    assignedFunction: 'Planetary biological feedstock acquisition (~99.5% harvested, ~0.5% surviving) supplying Ringthroat',
    departureBehavior: 'Seals depleted reservoir vaults after transferring final feedstock mass',
    dependencies: ['031_nullthorn', '012_vortenbray', '043_harborhex'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: 335, y: -38, z: 225 },
    arrivalStartTime: 118.0,
    approachDuration: 14.0,
    initialConsequence: 'Inbound to Prime surface to initiate biological feedstock rendering',
  },
  {
    id: '029_ringthroat',
    code: '029',
    name: 'RINGTHROAT',
    family: 'Fluxborne',
    arrivalGroup: 4,
    catalogStatus: 'canon',
    bodyTopology: 'Slender surface-anchored flexing organic extrusion column reaching from Prime to Blood Ring orbit',
    assignedFunction: 'Blood Ring orbital extrusion, braiding, compression, and stabilization around Fallenstar Prime',
    departureBehavior: 'Retracts orbital maw and enters dormancy once all 72 Blood Ring seams weld shut',
    dependencies: ['044_gorevault', '043_harborhex'],
    initialTarget: 'fallenstar_prime',
    deepSpaceOrigin: { x: 265, y: 92, z: -295 },
    arrivalStartTime: RINGTHROAT_ARRIVAL_START_TIME,
    approachDuration: RINGTHROAT_APPROACH_DURATION,
    initialConsequence: 'Deep-space staging; awaiting Gorevault & Harborhex surface preparation',
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cloneVec3(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export function cloneCampaignState(src: DrakkenCampaignState): DrakkenCampaignState {
  const bodies = {} as Record<SystemBodyId, SystemBodyState>;
  for (const key of Object.keys(src.bodies) as SystemBodyId[]) {
    const b = src.bodies[key];
    bodies[key] = { ...b, position: cloneVec3(b.position) };
  }
  return {
    starName: src.starName,
    starPosition: cloneVec3(src.starPosition),
    activeGroup: src.activeGroup,
    bodies,
    units: src.units.map((u) => ({
      ...u,
      dependencies: [...u.dependencies],
      position: cloneVec3(u.position),
      heading: cloneVec3(u.heading),
    })),
    fleet: src.fleet.map((f) => ({
      ...f,
      position: cloneVec3(f.position),
      heading: cloneVec3(f.heading),
    })),
    gasTransfer: { ...src.gasTransfer },
    archivalNotes: { ...src.archivalNotes },
  };
}

function orbitPosition(radius: number, angle: number, yTilt = 0): Vec3 {
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * yTilt,
    z: Math.sin(angle) * radius,
  };
}

export function createInitialCampaignState(): DrakkenCampaignState {
  const bodies: Record<SystemBodyId, SystemBodyState> = {
    inner_rocky_world: {
      id: 'inner_rocky_world',
      name: 'Inner Arid Planet (Provisional)',
      kind: 'rocky_arid',
      provisionalName: true,
      orbitRadius: 58,
      orbitSpeed: 0.032,
      orbitAngle: 0.7,
      position: orbitPosition(58, 0.7, 2.5),
      radius: 6.2,
      hasOceans: false,
      hasBloodRing: false,
      atmosphericMassRatio: 0.25,
      atmosphereConverted: 0,
      tectonicScarring: 0,
      hydrologicalShift: 0,
      biosphereHarvestedRatio: 0,
      orbitalDefenseIntegrity: 0.85,
    },
    fallenstar_prime: {
      id: 'fallenstar_prime',
      name: 'Fallenstar Prime',
      kind: 'terrestrial_inhabited',
      provisionalName: false,
      orbitRadius: 105,
      orbitSpeed: 0.018,
      orbitAngle: 0.35,
      position: orbitPosition(105, 0.35, 0),
      radius: 10.0,
      hasOceans: true,
      hasBloodRing: true,
      atmosphericMassRatio: 1.0,
      atmosphereConverted: 0,
      tectonicScarring: 0,
      hydrologicalShift: 0,
      biosphereHarvestedRatio: 0,
      orbitalDefenseIntegrity: 1.0,
    },
    donor_gas_giant: {
      id: 'donor_gas_giant',
      name: 'Donor Gas Giant (Provisional)',
      kind: 'gas_giant_donor',
      provisionalName: true,
      orbitRadius: 165,
      orbitSpeed: 0.011,
      orbitAngle: 2.45,
      position: orbitPosition(165, 2.45, 5.0),
      radius: 16.5,
      hasOceans: false,
      hasBloodRing: false,
      atmosphericMassRatio: 1.0,
      atmosphereConverted: 0,
      tectonicScarring: 0,
      hydrologicalShift: 0,
      biosphereHarvestedRatio: 0,
      orbitalDefenseIntegrity: 0.75,
    },
    surviving_gas_giant: {
      id: 'surviving_gas_giant',
      name: 'Surviving Gas Giant (Provisional)',
      kind: 'gas_giant_surviving',
      provisionalName: true,
      orbitRadius: 225,
      orbitSpeed: 0.0075,
      orbitAngle: 4.65,
      position: orbitPosition(225, 4.65, -6.0),
      radius: 15.0,
      hasOceans: false,
      hasBloodRing: false,
      atmosphericMassRatio: 1.0,
      atmosphereConverted: 0,
      tectonicScarring: 0,
      hydrologicalShift: 0,
      biosphereHarvestedRatio: 0,
      orbitalDefenseIntegrity: 0.6,
    },
    outer_cryo_world: {
      id: 'outer_cryo_world',
      name: 'Outer Cryo World & Moons (Provisional)',
      kind: 'cryo_moons',
      provisionalName: true,
      orbitRadius: 285,
      orbitSpeed: 0.005,
      orbitAngle: 5.5,
      position: orbitPosition(285, 5.5, 4.0),
      radius: 7.4,
      hasOceans: false,
      hasBloodRing: false,
      atmosphericMassRatio: 0.4,
      atmosphereConverted: 0,
      tectonicScarring: 0,
      hydrologicalShift: 0,
      biosphereHarvestedRatio: 0,
      orbitalDefenseIntegrity: 0.65,
    },
  };

  const units: DrakkenUnitState[] = UNIT_BLUEPRINTS.map((bp) => {
    const targetPos = bodies[bp.initialTarget].position;
    return {
      id: bp.id,
      code: bp.code,
      name: bp.name,
      family: bp.family,
      arrivalGroup: bp.arrivalGroup,
      catalogStatus: bp.catalogStatus,
      bodyTopology: bp.bodyTopology,
      assignedFunction: bp.assignedFunction,
      departureBehavior: bp.departureBehavior,
      dependencies: [...bp.dependencies],
      activityState: 'deep_space_staging',
      targetBodyId: bp.initialTarget,
      originBodyId: null,
      position: cloneVec3(bp.deepSpaceOrigin),
      heading: normalizeVec3({
        x: targetPos.x - bp.deepSpaceOrigin.x,
        y: targetPos.y - bp.deepSpaceOrigin.y,
        z: targetPos.z - bp.deepSpaceOrigin.z,
      }),
      approachProgress: 0,
      operationProgress: 0,
      environmentalConsequence: bp.initialConsequence,
      ...(bp.id === '031_nullthorn' ? { wreckageArmorCount: 0 } : {}),
    };
  });

  return {
    starName: 'The Unfallen Star',
    starPosition: { x: 0, y: 0, z: 0 },
    activeGroup: 1,
    bodies,
    units,
    fleet: createInitialSpacecraftState(bodies),
    gasTransfer: {
      active: false,
      rate: 0,
      cumulativeTransferred: 0,
      fromBodyId: 'donor_gas_giant',
      toBodyId: 'fallenstar_prime',
    },
    archivalNotes: {
      unapprovedAlternative:
        '086 GALE-LORD (unapproved archival alternative — not used; 008 AEROKARST is active)',
    },
  };
}

const BLUEPRINT_MAP: Record<DrakkenStrainId, UnitBlueprint> = Object.fromEntries(
  UNIT_BLUEPRINTS.map((bp) => [bp.id, bp]),
) as Record<DrakkenStrainId, UnitBlueprint>;

function getBlueprint(id: DrakkenStrainId): UnitBlueprint {
  return BLUEPRINT_MAP[id];
}

function computeOrbitOffset(
  bodyRadius: number,
  orbitRadiusMult: number,
  angle: number,
  yBob: number,
): Vec3 {
  const r = bodyRadius * orbitRadiusMult;
  return {
    x: Math.cos(angle) * r,
    y: yBob,
    z: Math.sin(angle) * r,
  };
}

export function stepCampaignState(
  state: DrakkenCampaignState,
  dt: number,
  timeElapsed: number,
  ringCompletionRatio: number,
  preparedFeedstockRatio: number,
  activePacketCount: number,
  planetRotationAngle: number,
): void {
  if (dt <= 0) return;

  const prime = state.bodies.fallenstar_prime;
  const donor = state.bodies.donor_gas_giant;
  const surviving = state.bodies.surviving_gas_giant;
  const rocky = state.bodies.inner_rocky_world;
  const cryo = state.bodies.outer_cryo_world;

  // Advance heliocentric orbits around The Unfallen Star at (0, 0, 0)
  for (const body of [rocky, prime, donor, surviving, cryo]) {
    body.orbitAngle = (body.orbitAngle + body.orbitSpeed * dt) % (Math.PI * 2);
    const yTilt =
      body.id === 'donor_gas_giant'
        ? 5.0
        : body.id === 'surviving_gas_giant'
          ? -6.0
          : body.id === 'inner_rocky_world'
            ? 2.5
            : body.id === 'outer_cryo_world'
              ? 4.0
              : 0;
    body.position = orbitPosition(body.orbitRadius, body.orbitAngle, yTilt);
  }

  // Determine highest active arrival group (paced arrival)
  if (timeElapsed >= 92.0) {
    state.activeGroup = 4;
  } else if (timeElapsed >= 70.0) {
    state.activeGroup = 3;
  } else if (timeElapsed >= 38.0) {
    state.activeGroup = 2;
  } else {
    state.activeGroup = 1;
  }

  // Track gas transfer state driven by 008 AEROKARST
  let aerokarstActive = false;

  for (const unit of state.units) {
    const bp = getBlueprint(unit.id);

    // Physical deep-space approach (NO Hookshot or instantaneous entry)
    const forceRingthroatAnchored =
      unit.id === '029_ringthroat' && (ringCompletionRatio > 0.001 || activePacketCount > 0);

    if (!forceRingthroatAnchored && timeElapsed < bp.arrivalStartTime) {
      unit.activityState = 'deep_space_staging';
      unit.approachProgress = 0;
      unit.position = cloneVec3(bp.deepSpaceOrigin);
      continue;
    }

    if (forceRingthroatAnchored) {
      unit.approachProgress = 1;
    } else if (unit.approachProgress < 1) {
      unit.activityState = 'approaching_deep_space';
      unit.approachProgress = clamp01(unit.approachProgress + dt / bp.approachDuration);
      const ease = 1 - Math.pow(1 - unit.approachProgress, 2.2);
      const destBody = state.bodies[unit.targetBodyId];
      const destPos =
        unit.id === '029_ringthroat'
          ? {
              x: destBody.position.x + Math.cos(-planetRotationAngle) * destBody.radius * 0.98,
              y: destBody.position.y + 0.4,
              z: destBody.position.z + Math.sin(-planetRotationAngle) * destBody.radius * 0.98,
            }
          : {
              x: destBody.position.x + destBody.radius * 0.95,
              y: destBody.position.y + 0.5,
              z: destBody.position.z + destBody.radius * 0.65,
            };
      const nextPos = {
        x: lerp(bp.deepSpaceOrigin.x, destPos.x, ease),
        y: lerp(bp.deepSpaceOrigin.y, destPos.y, ease),
        z: lerp(bp.deepSpaceOrigin.z, destPos.z, ease),
      };
      unit.heading = normalizeVec3({
        x: nextPos.x - unit.position.x,
        y: nextPos.y - unit.position.y,
        z: nextPos.z - unit.position.z,
      });
      unit.position = nextPos;
      if (unit.approachProgress < 1) {
        if (unit.id === '029_ringthroat') {
          unit.environmentalConsequence = 'Inbound from deep space to anchor on Gorevault caldera';
        }
        continue;
      }
    }

    // Active / mobile operational behaviors by strain
    switch (unit.id) {
      case '029_ringthroat': {
        unit.targetBodyId = 'fallenstar_prime';
        const worldAngle = -planetRotationAngle;
        const nx = Math.cos(worldAngle);
        const nz = Math.sin(worldAngle);
        unit.position = {
          x: prime.position.x + nx * (prime.radius * 0.98),
          y: prime.position.y + 0.4,
          z: prime.position.z + nz * (prime.radius * 0.98),
        };
        unit.heading = { x: nx, y: 0, z: nz };
        unit.operationProgress = clamp01(ringCompletionRatio);
        if (ringCompletionRatio >= 0.995 && activePacketCount === 0) {
          unit.activityState = 'departing';
          unit.environmentalConsequence =
            'Blood Ring closed & stabilized (72/72 seams); retracting orbital extrusion maw';
        } else {
          unit.activityState = 'active';
          unit.environmentalConsequence =
            activePacketCount > 0
              ? `Extruding vitrification slurry (${activePacketCount} packets in transit)`
              : 'Anchored on Gorevault; holding orbital compression & cooling alignment';
        }
        break;
      }

      case '005_tremorhound': {
        unit.targetBodyId = timeElapsed > 28 && timeElapsed < 48 ? 'inner_rocky_world' : 'fallenstar_prime';
        const body = state.bodies[unit.targetBodyId];
        const ang = timeElapsed * 0.35 + 0.4;
        const depthFactor = 0.86 + Math.sin(timeElapsed * 1.4) * 0.08;
        const off = computeOrbitOffset(body.radius, depthFactor, ang, Math.sin(timeElapsed * 1.4) * 1.2);
        const nextPos = { x: body.position.x + off.x, y: body.position.y + off.y, z: body.position.z + off.z };
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = nextPos;
        unit.operationProgress = clamp01((timeElapsed - 7.5) / 28);
        unit.activityState = ringCompletionRatio > 0.92 ? 'departing' : 'active';
        unit.environmentalConsequence = `Sub-crustal seismic burrowing on ${body.name}`;
        break;
      }

      case '007_quarrymind': {
        unit.targetBodyId = timeElapsed > 24 ? 'fallenstar_prime' : 'outer_cryo_world';
        const body = state.bodies[unit.targetBodyId];
        const ang = timeElapsed * 0.28 + 2.2;
        const depthFactor = 0.88 + Math.sin(timeElapsed * 1.1 + 0.8) * 0.08;
        const off = computeOrbitOffset(body.radius, depthFactor, ang, Math.cos(timeElapsed * 0.9) * 1.4);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = { x: body.position.x + off.x, y: body.position.y + off.y, z: body.position.z + off.z };
        unit.operationProgress = clamp01((timeElapsed - 8.5) / 30);
        unit.activityState = ringCompletionRatio > 0.9 ? 'departing' : 'active';
        unit.environmentalConsequence = `Brainstone drone mineralogical sampling on ${body.name} (non-extractive)`;
        break;
      }

      case '032_lyriboris': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = timeElapsed * 0.42 + 1.1;
        const off = computeOrbitOffset(prime.radius, 2.35, ang, Math.sin(timeElapsed * 0.8) * 3.8);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0.1, z: Math.cos(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };
        prime.orbitalDefenseIntegrity = Math.max(0, prime.orbitalDefenseIntegrity - 0.012 * dt);
        unit.operationProgress = clamp01((timeElapsed - 6.5) / 35);
        unit.activityState = ringCompletionRatio > 0.98 ? 'departing' : 'active';
        unit.environmentalConsequence = 'Harmonic interference disrupting Administration orbital comms';
        break;
      }

      case '033_helionth': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = -timeElapsed * 0.25 + 3.8;
        const off = computeOrbitOffset(prime.radius, 2.65, ang, 5.2 + Math.sin(timeElapsed * 0.5) * 1.5);
        unit.heading = normalizeVec3({ x: Math.sin(ang), y: 0, z: -Math.cos(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };
        unit.operationProgress = clamp01((timeElapsed - 6.0) / 30);
        unit.activityState = ringCompletionRatio > 0.96 ? 'departing' : 'active';
        unit.environmentalConsequence = 'Orbital refractive relay & scout deployment infrastructure active';
        break;
      }

      case '012_vortenbray': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = timeElapsed * 0.55 + 0.7;
        const depthFactor = 0.95 + Math.sin(timeElapsed * 1.5) * 0.05;
        const off = computeOrbitOffset(prime.radius, depthFactor, ang, Math.sin(timeElapsed * 1.1) * 1.8);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0.15, z: Math.cos(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };
        prime.orbitalDefenseIntegrity = Math.max(0, prime.orbitalDefenseIntegrity - 0.018 * dt);
        unit.operationProgress = clamp01((timeElapsed - 15.0) / 32);
        unit.activityState = ringCompletionRatio > 0.95 ? 'departing' : 'active';
        unit.environmentalConsequence = 'Fractal pressure vortices suppressing Prime aerial resistance';
        break;
      }

      case '003_fault_tongue': {
        // Alternates between Inner Rocky World and Fallenstar Prime
        const onPrime = timeElapsed > 64;
        unit.targetBodyId = onPrime ? 'fallenstar_prime' : 'inner_rocky_world';
        const body = state.bodies[unit.targetBodyId];
        const ang = timeElapsed * 0.32 + 2.7;
        const depthFactor = 0.82 + Math.sin(timeElapsed * 1.6 + 1.5) * 0.12;
        const off = computeOrbitOffset(body.radius, depthFactor, ang, Math.cos(timeElapsed * 1.2) * 1.2);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = { x: body.position.x + off.x, y: body.position.y + off.y, z: body.position.z + off.z };
        body.tectonicScarring = clamp01(body.tectonicScarring + 0.024 * dt);
        unit.operationProgress = body.tectonicScarring;
        unit.activityState = ringCompletionRatio > 0.92 ? 'departing' : 'active';
        unit.environmentalConsequence = `Persistent tectonic fractures carved across ${body.name}`;
        break;
      }

      case '009_cloudmaw': {
        // Distributes weather transformation across Surviving Gas Giant and Prime
        const onPrime = timeElapsed > 74;
        unit.targetBodyId = onPrime ? 'fallenstar_prime' : 'surviving_gas_giant';
        const body = state.bodies[unit.targetBodyId];
        const ang = timeElapsed * 0.36 + 4.4;
        const depthFactor = 0.96 + Math.sin(timeElapsed * 1.2 + 0.5) * 0.05;
        const off = computeOrbitOffset(body.radius, depthFactor, ang, Math.sin(timeElapsed * 0.9) * 1.6);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = { x: body.position.x + off.x, y: body.position.y + off.y, z: body.position.z + off.z };
        if (body.hasOceans) {
          body.hydrologicalShift = clamp01(body.hydrologicalShift + 0.015 * dt);
        } else {
          surviving.atmosphericMassRatio = Math.max(0.94, surviving.atmosphericMassRatio - 0.002 * dt);
        }
        unit.operationProgress = clamp01((timeElapsed - 17.5) / 36);
        unit.activityState = ringCompletionRatio > 0.94 ? 'departing' : 'active';
        unit.environmentalConsequence = body.hasOceans
          ? 'Redirecting Prime jet streams & cyclone evaporation belts'
          : 'Perturbing Surviving Gas Giant upper storm bands (body remains coherent)';
        break;
      }

      case '031_nullthorn': {
        // Mobile Titan: continuously patrols & engages across planetary bodies (NEVER stationary)
        const route: SystemBodyId[] = [
          'fallenstar_prime',
          'inner_rocky_world',
          'outer_cryo_world',
          'donor_gas_giant',
        ];
        const legDuration = 14.0;
        const cyclePos = Math.max(0, timeElapsed - 90.0) / legDuration;
        const legIdx = Math.floor(cyclePos) % route.length;
        const nextIdx = (legIdx + 1) % route.length;
        const legT = cyclePos - Math.floor(cyclePos);
        const smoothT = legT * legT * (3 - 2 * legT);

        const fromBody = state.bodies[route[legIdx]];
        const toBody = state.bodies[route[nextIdx]];
        unit.originBodyId = fromBody.id;
        unit.targetBodyId = toBody.id;

        const orbitAng = timeElapsed * 0.38;
        const fromPt = {
          x: fromBody.position.x + Math.cos(orbitAng) * (fromBody.radius * 2.8 + 8),
          y: fromBody.position.y + 7.5,
          z: fromBody.position.z + Math.sin(orbitAng) * (fromBody.radius * 2.8 + 8),
        };
        const toPt = {
          x: toBody.position.x + Math.cos(orbitAng + 0.8) * (toBody.radius * 2.8 + 8),
          y: toBody.position.y + 7.5,
          z: toBody.position.z + Math.sin(orbitAng + 0.8) * (toBody.radius * 2.8 + 8),
        };

        const nextPos = {
          x: lerp(fromPt.x, toPt.x, smoothT),
          y: lerp(fromPt.y, toPt.y, smoothT) + Math.sin(timeElapsed * 0.7) * 2.4,
          z: lerp(fromPt.z, toPt.z, smoothT),
        };
        unit.heading = normalizeVec3({
          x: nextPos.x - unit.position.x,
          y: nextPos.y - unit.position.y,
          z: nextPos.z - unit.position.z,
        });
        unit.position = nextPos;
        unit.activityState = legT > 0.2 && legT < 0.8 ? 'transiting' : 'active';

        // Disrupts orbital defenses & incorporates acquired wreckage armor
        toBody.orbitalDefenseIntegrity = Math.max(0, toBody.orbitalDefenseIntegrity - 0.035 * dt);
        const targetArmor = Math.min(24, Math.max(1, Math.floor((timeElapsed - 88.0) * 0.4)));
        unit.wreckageArmorCount = Math.max(unit.wreckageArmorCount ?? 0, targetArmor);
        unit.operationProgress = clamp01(1 - prime.orbitalDefenseIntegrity);
        unit.environmentalConsequence = `Mobile orbital engagement (${fromBody.name} → ${toBody.name}); ${unit.wreckageArmorCount} wreckage plates grafted`;
        break;
      }

      case '008_aerokarst': {
        unit.targetBodyId = 'donor_gas_giant';
        const ang = timeElapsed * 0.26;
        const depthFactor = 0.84 + Math.sin(timeElapsed * 0.9 + 1.1) * 0.10;
        const off = computeOrbitOffset(donor.radius, depthFactor, ang, Math.sin(timeElapsed * 0.8) * 2.0);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = { x: donor.position.x + off.x, y: donor.position.y + off.y, z: donor.position.z + off.z };

        if (donor.atmosphericMassRatio > 0.18) {
          aerokarstActive = true;
          const drain = 0.022 * dt;
          donor.atmosphericMassRatio = Math.max(0.18, donor.atmosphericMassRatio - drain);
          state.gasTransfer.active = true;
          state.gasTransfer.rate = 1.0;
          state.gasTransfer.cumulativeTransferred += drain;
          unit.activityState = 'transferring';
          unit.environmentalConsequence = `Dismantling Donor Gas Giant (${Math.round(donor.atmosphericMassRatio * 100)}% mass left) → transferring gas to Prime`;
        } else {
          unit.activityState = 'departing';
          unit.environmentalConsequence = 'Donor Gas Giant dismantled to remnant core; transfer complete';
        }
        unit.operationProgress = clamp01((1.0 - donor.atmosphericMassRatio) / 0.82);
        break;
      }

      case '001_magma_pleuron': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = timeElapsed * 0.24 + 5.1;
        const depthFactor = 0.76 + Math.sin(timeElapsed * 1.3 + 2.1) * 0.14;
        const off = computeOrbitOffset(prime.radius, depthFactor, ang, -1.2 + Math.sin(timeElapsed * 1.1) * 1.0);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };
        prime.tectonicScarring = clamp01(prime.tectonicScarring + 0.016 * dt);
        unit.operationProgress = prime.tectonicScarring;
        unit.activityState = ringCompletionRatio > 0.96 ? 'departing' : 'active';
        unit.environmentalConsequence = 'Deep geological & crustal thermal realignment on Prime';
        break;
      }

      case '010_atmantid': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = -timeElapsed * 0.34 + 1.9;
        const depthFactor = 0.94 + Math.sin(timeElapsed * 1.1 + 1.8) * 0.06;
        const off = computeOrbitOffset(prime.radius, depthFactor, ang, 1.8 + Math.cos(timeElapsed * 1.3) * 1.0);
        unit.heading = normalizeVec3({ x: Math.sin(ang), y: 0, z: -Math.cos(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };

        // Depends on Aerokarst gas transfer
        if (state.gasTransfer.cumulativeTransferred > 0.01) {
          prime.atmosphereConverted = clamp01(
            Math.min(
              state.gasTransfer.cumulativeTransferred * 1.25,
              prime.atmosphereConverted + 0.022 * dt,
            ),
          );
          unit.activityState = ringCompletionRatio > 0.96 ? 'departing' : 'active';
          unit.environmentalConsequence = `Converting Prime atmosphere with Donor Gas Giant stream (${Math.round(prime.atmosphereConverted * 100)}%)`;
        } else {
          unit.activityState = 'transiting';
          unit.environmentalConsequence = 'Holding stratospheric station pending Aerokarst gas transfer';
        }
        unit.operationProgress = prime.atmosphereConverted;
        break;
      }

      case '024_currenthalo': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = timeElapsed * 0.29 + 3.1;
        const depthFactor = 0.90 + Math.sin(timeElapsed * 1.3 + 2.4) * 0.07;
        const off = computeOrbitOffset(prime.radius, depthFactor, ang, -1.8 + Math.cos(timeElapsed * 0.9) * 0.9);
        unit.heading = normalizeVec3({ x: -Math.sin(ang), y: 0, z: Math.cos(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };
        prime.hydrologicalShift = clamp01(prime.hydrologicalShift + 0.018 * dt);
        unit.operationProgress = prime.hydrologicalShift;
        unit.activityState = ringCompletionRatio > 0.96 ? 'departing' : 'active';
        unit.environmentalConsequence = `Hydrological basin restructuring (${Math.round(prime.hydrologicalShift * 100)}%)`;
        break;
      }

      case '043_harborhex': {
        unit.targetBodyId = 'fallenstar_prime';
        const ang = -planetRotationAngle + 0.35;
        const depthFactor = 0.94 + Math.sin(timeElapsed * 0.6) * 0.03;
        const off = computeOrbitOffset(prime.radius, depthFactor, ang, 1.2);
        unit.heading = normalizeVec3({ x: Math.cos(ang), y: 0, z: Math.sin(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };
        unit.operationProgress = clamp01((timeElapsed - 126.0) / 30);
        unit.activityState = ringCompletionRatio > 0.98 ? 'departing' : 'transferring';
        unit.environmentalConsequence = 'Provisional intake/transfer hub routing gas & biomass feedstock';
        break;
      }

      case '044_gorevault': {
        unit.targetBodyId = 'fallenstar_prime';
        // Positioned near Gorevault base beneath Ringthroat
        const ang = -planetRotationAngle - 0.14;
        const depthFactor = 0.92 + Math.sin(timeElapsed * 0.5 + 0.4) * 0.03;
        const off = computeOrbitOffset(prime.radius, depthFactor, ang, -0.4);
        unit.heading = normalizeVec3({ x: Math.cos(ang), y: 0, z: Math.sin(ang) });
        unit.position = { x: prime.position.x + off.x, y: prime.position.y + off.y, z: prime.position.z + off.z };

        // Coupled to Blood Ring feedstock consumption: max 0.995 (~0.5% surviving)
        const consumedFraction = clamp01(1 - preparedFeedstockRatio);
        const targetHarvest = Math.min(0.995, Math.max(prime.biosphereHarvestedRatio, consumedFraction * 0.995));
        prime.biosphereHarvestedRatio = Math.min(
          0.995,
          Math.max(prime.biosphereHarvestedRatio, lerp(prime.biosphereHarvestedRatio, targetHarvest, clamp01(dt * 1.5))),
        );
        unit.operationProgress = clamp01(prime.biosphereHarvestedRatio / 0.995);
        unit.activityState =
          prime.biosphereHarvestedRatio >= 0.994 && ringCompletionRatio > 0.95 ? 'departing' : 'transferring';
        unit.environmentalConsequence = `Biological feedstock rendering: ${(prime.biosphereHarvestedRatio * 100).toFixed(1)}% harvested (~${((1 - prime.biosphereHarvestedRatio) * 100).toFixed(2)}% surviving)`;
        break;
      }
    }
  }

  if (!aerokarstActive) {
    state.gasTransfer.active = false;
    state.gasTransfer.rate = 0;
  }

  // Keep Cryo world slightly scarred from Group 1/3 passes without inventing Blood Rings
  cryo.tectonicScarring = Math.min(0.35, cryo.tectonicScarring + 0.003 * dt);
  rocky.tectonicScarring = Math.min(0.85, rocky.tectonicScarring);

  stepSpacecraftState(state.fleet, state.bodies, state.activeGroup, dt, timeElapsed);
}
