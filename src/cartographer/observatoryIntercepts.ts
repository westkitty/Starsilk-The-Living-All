import type { OrbitalConstructionEngine } from '../sim/engine';

export type InterceptLayerNum = 1 | 2 | 3;

export interface InterceptLayer {
  title: string;
  body: string;
  implicationQuestion?: string;
}

export interface ObservatoryIntercept {
  id: string;
  designation: string;
  classification: string;
  scaleComparison: {
    label: string;
    ratioText: string;
    barFraction: number;
  };
  layers: [InterceptLayer, InterceptLayer, InterceptLayer];
}

export type AcousticPhase = 'stillness' | 'arrival' | 'siphon' | 'extrusion' | 'sealed';

export interface EscalationMilestone {
  id: string;
  code: string;
  headline: string;
  subline: string;
  acousticPhase: AcousticPhase;
}

const INTERCEPTS: Record<string, ObservatoryIntercept> = {
  fallenstar_prime: {
    id: 'fallenstar_prime',
    designation: 'BODY 01 · FALLENSTAR PRIME',
    classification: 'INHABITED BIOSPHERE · TARGETED FOR PARTIAL CLOSURE',
    scaleComparison: {
      label: 'Vs. Civilian Evac Liner (180m hull)',
      ratioText: '1 : 68,000',
      barFraction: 0.92,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Temperate terrestrial world orbiting an unfallen star. Night-side city grids remain powered; surface oceans still hold thermal equilibrium.',
      },
      {
        title: 'Structural Purpose',
        body: 'The Drakken fleet is not bombarding the cities. They are stripping ~99.5% of the biosphere while deliberately leaving 0.5% of the population alive inside a closed equatorial cage.',
        implicationQuestion: 'Why leave witnesses alive inside a sealed sky?',
      },
      {
        title: 'Systemic Implication',
        body: 'A completed Blood Ring does not merely imprison Fallenstar Prime—it turns the planet’s own crust into a permanent memorial monument to the Blood Eclipse War, orbiting beneath a star that refuses to go out.',
      },
    ],
  },
  donor_gas_giant: {
    id: 'donor_gas_giant',
    designation: 'BODY 02 · DONOR GAS GIANT',
    classification: 'ATMOSPHERIC FEEDSTOCK RESERVOIR · DISMANTLED',
    scaleComparison: {
      label: 'Vs. Fallenstar Prime',
      ratioText: '11.4 × mass',
      barFraction: 0.98,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'High-albedo gas giant with sheared upper cloud bands. Upper-troposphere pressure has dropped measurably since Group 4 arrival.',
      },
      {
        title: 'Structural Purpose',
        body: 'Aerokarst and Atmantid are not feeding on the giant for sustenance; they are refining its hydrogen-metallic envelope into structural slurry for another world’s cage.',
        implicationQuestion: 'How many worlds must be dismantled to seal one?',
      },
      {
        title: 'Systemic Implication',
        body: 'The Donor Giant’s orbital decay is permanent. Even if the Blood Ring were broken tomorrow, this world’s atmosphere has already been spent elsewhere.',
      },
    ],
  },
  surviving_gas_giant: {
    id: 'surviving_gas_giant',
    designation: 'BODY 03 · SURVIVING GAS GIANT',
    classification: 'UNDISTURBED MASS ANCHOR · RESONANCE WITNESS',
    scaleComparison: {
      label: 'Vs. Donor Gas Giant',
      ratioText: '0.88 × radius',
      barFraction: 0.86,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Banded outer gas giant with intact magnetosphere and zero Drakken siphoning signatures.',
      },
      {
        title: 'Structural Purpose',
        body: 'Spared not by mercy, but by orbital geometry: its gravitational resonance stabilizes the Donor Giant’s debris stream long enough for the Blood Ring to weld shut.',
      },
      {
        title: 'Systemic Implication',
        body: 'In Starsilk cosmology, survival is rarely an accident—it is usually a boundary condition.',
      },
    ],
  },
  inner_rocky_world: {
    id: 'inner_rocky_world',
    designation: 'BODY 04 · INNER ROCKY WORLD',
    classification: 'SILICATE CRUST · TIDALLY SCORCHED',
    scaleComparison: {
      label: 'Vs. Fallenstar Prime',
      ratioText: '0.52 × radius',
      barFraction: 0.48,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Dense inner terrestrial body bathed in unattenuated solar flux from The Unfallen Star.',
      },
      {
        title: 'Structural Purpose',
        body: 'Mineral-quadruped strains sample its crust during staging—testing whether local silicate ratios match the Blood Ring’s cooling tolerances.',
      },
      {
        title: 'Systemic Implication',
        body: 'Every stone in this system was assayed before the first evac liner ever cleared orbit.',
      },
    ],
  },
  outer_cryo_world: {
    id: 'outer_cryo_world',
    designation: 'BODY 05 · OUTER CRYO WORLD',
    classification: 'VOLATILE ICE BODY · PERIMETER MARKER',
    scaleComparison: {
      label: 'Vs. Fallenstar Prime',
      ratioText: '0.68 × radius',
      barFraction: 0.56,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Nitrogen-ice world on the outer rim, dimly lit by a star whose light takes minutes to arrive.',
      },
      {
        title: 'Structural Purpose',
        body: 'Nullthorn and deep-space vanguard units pass inside its frost line before decelerating—using its cold shadow to mask thermal bloom during approach.',
      },
      {
        title: 'Systemic Implication',
        body: 'What arrives from beyond the cryo rim was already in motion decades before Year 3.',
      },
    ],
  },
  '029_ringthroat': {
    id: '029_ringthroat',
    designation: 'STRAIN 029 · RINGTHROAT',
    classification: 'CRUST-ANCHORED EXTRUSION ORGAN · FLUXBORNE',
    scaleComparison: {
      label: 'Neck Span (Surface → Orbital Maw)',
      ratioText: '3,400 km vertical',
      barFraction: 0.94,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Absent at campaign start. Arrives late (t = 136s), descending directly into Fallenstar Prime’s crust like a living geological drill.',
      },
      {
        title: 'Structural Purpose',
        body: 'Ringthroat is not an organism in combat—it is a biological extrusion tower. Its neck bridges surface magma to orbit, vomiting shaped Blood Ring segments directly onto the equatorial track.',
        implicationQuestion: 'If this is only one extrusion organ of 65 documented strains, what builds the rest?',
      },
      {
        title: 'Systemic Implication',
        body: 'By the time Ringthroat anchors, evacuation is mathematically over. Its presence means the planet itself has become the foundry floor.',
      },
    ],
  },
  '008_aerokarst': {
    id: '008_aerokarst',
    designation: 'STRAIN 008 · AEROKARST',
    classification: 'ATMOSPHERIC SIPHON ENGINE · VORTEX',
    scaleComparison: {
      label: 'Vortex Column Height',
      ratioText: '1,900 × Evac Liner',
      barFraction: 0.84,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Counter-rotating atmospheric column embedded directly into the Donor Gas Giant’s upper bands.',
      },
      {
        title: 'Structural Purpose',
        body: 'Draws megatons of gas per second through internal pressure chambers, feeding downstream refinement strains without ever firing a weapon.',
      },
      {
        title: 'Systemic Implication',
        body: 'An entire world’s sky is treated as raw industrial plumbing.',
      },
    ],
  },
  '044_gorevault': {
    id: '044_gorevault',
    designation: 'STRAIN 044 · GOREVAULT',
    classification: 'BIOSPHERE HARVEST ENGINE · CRUCIBLE',
    scaleComparison: {
      label: 'Crucible Displacement',
      ratioText: '420 × Bastion Cruiser',
      barFraction: 0.89,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Heavy crucible chassis pulsing at low thermal frequency above Fallenstar Prime’s northern hemisphere.',
      },
      {
        title: 'Structural Purpose',
        body: 'Processes organic biomass into stabilized ring binder—stopping with surgical precision at ~99.5% depletion so 0.5% of the biosphere remains alive beneath the finished ring.',
        implicationQuestion: 'Mercy cannot stop at an exact three-significant-figure ratio.',
      },
      {
        title: 'Systemic Implication',
        body: 'The 0.5% survival threshold is an engineering specification, not an oversight.',
      },
    ],
  },
  '031_nullthorn': {
    id: '031_nullthorn',
    designation: 'STRAIN 031 · NULLTHORN',
    classification: 'SUPER-HEAVY ORBITAL TITAN · STAGING ANCHOR',
    scaleComparison: {
      label: 'Hull Span vs. Defense Bastion',
      ratioText: '140 × Bastion',
      barFraction: 0.96,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Colossal angular silhouette moving at glacial rotational cadence—so massive that orbital parallax barely registers its motion.',
      },
      {
        title: 'Structural Purpose',
        body: 'Carries no extrusion maw. Nullthorn’s sheer gravitational presence pins the orbital corridor open while smaller specialist strains assemble the Blood Ring.',
      },
      {
        title: 'Systemic Implication',
        body: 'Nothing in human naval doctrine was built to fight an entity whose countermeasure is mass.',
      },
    ],
  },
  civ_evac_liner: {
    id: 'civ_evac_liner',
    designation: 'VESSEL · CIVILIAN EVAC LINER',
    classification: 'CENTRIFUGE HABITAT · NON-COMBATANT',
    scaleComparison: {
      label: 'Hull Length vs. Blood Ring Arc',
      ratioText: '1 : 24,000',
      barFraction: 0.14,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Rotating civilian centrifuge habitat burning outward from Fallenstar Prime before the equatorial lane closes.',
      },
      {
        title: 'Structural Purpose',
        body: 'Each liner carries thousands of surface evacuees. When the Blood Ring segments weld past 95% coverage, outbound corridors narrow to needle-thin gaps.',
      },
      {
        title: 'Systemic Implication',
        body: 'Inside the telemetry, a ship becomes a dot. Inside that dot, every centrifuge ring is full.',
      },
    ],
  },
  adm_aegis_frigate: {
    id: 'adm_aegis_frigate',
    designation: 'VESSEL · AEGIS FRIGATE',
    classification: 'ADMINISTRATION ESCORT · SCREENING',
    scaleComparison: {
      label: 'Hull vs. Strain 031 Nullthorn',
      ratioText: '1 : 950',
      barFraction: 0.18,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Armored Administration escort holding perimeter between evac lanes and Drakken staging vectors.',
      },
      {
        title: 'Structural Purpose',
        body: 'Escorts cannot halt a crust-anchored extrusion organ. Their actual mission is delaying closure by minutes so one more evac liner can clear.',
      },
      {
        title: 'Systemic Implication',
        body: 'Heroism measured in orbital minutes against a machine built to outlast centuries.',
      },
    ],
  },
  blood_ring_arc: {
    id: 'blood_ring_arc',
    designation: 'CONSTRUCT · BLOOD RING SEGMENT',
    classification: '72-SEGMENT EQUATORIAL CAGE · ACTIVE WELD',
    scaleComparison: {
      label: 'Full Circumference',
      ratioText: '109,955 km',
      barFraction: 0.99,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Crimson silicate-organic arc suspended at R = 17.5 planetary radii, cooling from molten extrusion into rigid lattice.',
      },
      {
        title: 'Structural Purpose',
        body: 'Every welded seam narrows the sky from the surface below. Once 72/72 seams lock and cool, no conventional launch corridor remains.',
        implicationQuestion: 'What happens to a civilization when the horizon itself is welded shut?',
      },
      {
        title: 'Systemic Implication',
        body: 'In other Starsilk timelines, the only force capable of breaking a sealed system is pulling Starsilk from the star itself—destroying the star to free the cage.',
      },
    ],
  },
  material_packet: {
    id: 'material_packet',
    designation: 'STREAM · EXTRUSION PACKET',
    classification: 'SHAPED FEEDSTOCK · SURFACE → ORBIT',
    scaleComparison: {
      label: 'Packet Mass vs. Evac Liner',
      ratioText: '45 × Liner mass',
      barFraction: 0.35,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: 'Luminous pulse ascending Ringthroat’s neck from Fallenstar Prime’s mantle to the equatorial ring.',
      },
      {
        title: 'Structural Purpose',
        body: 'Each packet is an entire city’s worth of refined crust and gas, shaped mid-ascent and spat directly onto an unsealed arc.',
      },
      {
        title: 'Systemic Implication',
        body: 'You are watching a world being turned inside out to build its own prison.',
      },
    ],
  },
};

export function resolveObservatoryIntercept(
  kind: 'body' | 'drakken' | 'spacecraft' | 'segment' | 'packet',
  id: string,
): ObservatoryIntercept {
  if (kind === 'segment') return INTERCEPTS.blood_ring_arc;
  if (kind === 'packet') return INTERCEPTS.material_packet;
  if (INTERCEPTS[id]) return INTERCEPTS[id];

  // Fallback for additional Drakken strains or spacecraft classes
  const cleanName = id.replace(/^\d+_/, '').replace(/_/g, ' ').toUpperCase();
  if (kind === 'drakken') {
    return {
      id,
      designation: `STRAIN · ${cleanName}`,
      classification: 'SPECIALIST DRAKKEN UNIT · ACTIVE CAMPAIGN',
      scaleComparison: {
        label: 'Vs. Civilian Evac Liner',
        ratioText: '18 – 120 × hull',
        barFraction: 0.72,
      },
      layers: [
        {
          title: 'Surface Observation',
          body: `Specialist Drakken unit (${cleanName}) operating in coordination with the Fallenstar Prime closure fleet.`,
        },
        {
          title: 'Structural Purpose',
          body: 'Part of a 15-strain interdependent industrial chain—each topology performs one irreversible step in atmospheric stripping, crust anchoring, or seam cooling.',
        },
        {
          title: 'Systemic Implication',
          body: '65 distinct strains are cataloged in DRAXIS. This campaign deploys only the subset required to seal one world.',
        },
      ],
    };
  }

  return {
    id,
    designation: `VESSEL · ${cleanName}`,
    classification: 'ORBITAL UNIT · BLOOD ECLIPSE WAR',
    scaleComparison: {
      label: 'Vs. Planetary Radius',
      ratioText: 'Sub-kilometer hull',
      barFraction: 0.16,
    },
    layers: [
      {
        title: 'Surface Observation',
        body: `Human orbital asset (${cleanName}) maneuvering along contested Fallenstar Prime corridors.`,
      },
      {
        title: 'Structural Purpose',
        body: 'Maintains evacuation and relay continuity while orbital geometry closes.',
      },
      {
        title: 'Systemic Implication',
        body: 'Every surviving log from the Blood Eclipse War passed through relays like this before the final seam locked.',
      },
    ],
  };
}

export const TOTAL_KNOWN_INTERCEPTS = Object.keys(INTERCEPTS).length;

const DISCOVERY_STORAGE_KEY = 'starsilk_observatory_discoveries_v1';

export class DiscoveryLedger {
  private discovered: Record<string, InterceptLayerNum> = {};

  constructor() {
    this.load();
  }

  public recordInspection(id: string, layer: InterceptLayerNum): void {
    const prev = this.discovered[id] ?? 0;
    if (layer > prev) {
      this.discovered[id] = layer;
      this.persist();
    }
  }

  public getMaxLayer(id: string): InterceptLayerNum | 0 {
    return this.discovered[id] ?? 0;
  }

  public getStats(): {
    discoveredCount: number;
    fullyDecryptedCount: number;
    totalKnown: number;
  } {
    const values = Object.values(this.discovered);
    return {
      discoveredCount: values.length,
      fullyDecryptedCount: values.filter((v) => v >= 3).length,
      totalKnown: TOTAL_KNOWN_INTERCEPTS,
    };
  }

  private load(): void {
    try {
      const raw = globalThis.localStorage?.getItem(DISCOVERY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, number>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v === 1 || v === 2 || v === 3) {
            this.discovered[k] = v;
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  private persist(): void {
    try {
      globalThis.localStorage?.setItem(
        DISCOVERY_STORAGE_KEY,
        JSON.stringify(this.discovered),
      );
    } catch {
      // Ignore storage errors
    }
  }
}

export class ObservatoryMilestoneTracker {
  private emitted = new Set<string>();

  public reset(): void {
    this.emitted.clear();
  }

  public evaluate(engine: OrbitalConstructionEngine): EscalationMilestone | null {
    const t = engine.timeElapsed;
    const status = engine.getCompletionStatus();

    if (t >= 0.5 && !this.emitted.has('stillness')) {
      this.emitted.add('stillness');
      return {
        id: 'stillness',
        code: 'T+00:00 · ZERO DRAKKEN',
        headline: 'ORBITAL STILLNESS',
        subline: 'Fallenstar Prime turns beneath an unfallen star. No Drakken signatures in-system.',
        acousticPhase: 'stillness',
      };
    }

    if (t >= 18 && !this.emitted.has('first_contact')) {
      this.emitted.add('first_contact');
      return {
        id: 'first_contact',
        code: 'T+00:18 · GROUP 1–2',
        headline: 'PERIMETER BREACH',
        subline: 'Vanguard strains decelerate inside the cryo rim. Evacuation corridors open.',
        acousticPhase: 'arrival',
      };
    }

    if (t >= 92 && !this.emitted.has('donor_siphon')) {
      this.emitted.add('donor_siphon');
      return {
        id: 'donor_siphon',
        code: 'T+01:32 · GROUP 4',
        headline: 'ATMOSPHERIC & BIOSPHERE HARVEST',
        subline: 'Donor Giant gas stream active. Gorevault locks onto 99.5% depletion ratio.',
        acousticPhase: 'siphon',
      };
    }

    if (engine.isRingthroatAnchored() && !this.emitted.has('ringthroat_anchored')) {
      this.emitted.add('ringthroat_anchored');
      return {
        id: 'ringthroat_anchored',
        code: 'T+02:16 · CRUST PENETRATION',
        headline: 'RINGTHROAT ANCHORED IN CRUST',
        subline: 'Extrusion tower locked into Fallenstar Prime. Equatorial cage assembly begins.',
        acousticPhase: 'extrusion',
      };
    }

    if (status.isComplete && !this.emitted.has('blood_eclipse_sealed')) {
      this.emitted.add('blood_eclipse_sealed');
      return {
        id: 'blood_eclipse_sealed',
        code: '72 / 72 SEAMS WELDED',
        headline: 'BLOOD ECLIPSE SEALED',
        subline: 'The horizon is closed. 0.5% remain alive beneath the ring to witness.',
        acousticPhase: 'sealed',
      };
    }

    return null;
  }
}
