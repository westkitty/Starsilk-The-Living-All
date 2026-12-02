# Starsilk: The Living All — Visual Architecture

The ten visual proposals were implemented as **one coordinated architecture** rather than ten
features. Everything lives in `src/visual/` and is shared by the canon simulator
(`src/scene/`), the Worldbuilder (`src/worldbuilder/`) and DRAXIS (`src/draxis/`).

```
                 ┌──────────────── SpatialEventBus (#8) ────────────────┐
                 │  one timing table · causal fronts · camera trauma    │
                 └───────┬───────────────┬──────────────┬───────────────┘
        light front/flash│  impulses     │ deposits     │ reactions
                         ▼               ▼              ▼
 StellarLightRig (#1) ◀── EnvironmentField (#4) ──▶ PlanetaryMemory (#2)
  stars · eclipses ·        outflow · wells ·          fractures · floods ·
  emitters · reflections    vortices · wind · gusts    harvest · stains
     │      │                     │      │                    │
     │      └──▶ Atmospheres (#3) │      └──▶ CreatureMotion (#7) springs / IK
     │           (scattering)     ▼
     └──────────────────▶ StarsilkFx (#5) particles & beams ──▶ (emitters back into #1)
                                   │
       Anatomy grammar (#6) ──▶ skinned bodies ──▶ CreatureMotion (#7)
       Lensing / scale / depth (#9) reads #1, #4, #8
       Frame Budget Contract (#10) governs all of the above (LOD, merging, gates, CI)
```

## Shared standards

| Standard | Module | Used by |
|---|---|---|
| **Light**: up to 4 stars, 6 sphere occluders (analytic soft eclipses), 8 local emitters, event flash and travelling light front, reflections built from the real stars | `lightRig.ts` (`STARSILK_LIGHTING_GLSL`) | planets, clouds, atmospheres, dust band, every Standard material via injection |
| **Matter**: four material families (carapace / crystal / membrane / machine) with clamped ranges; functional emissive channels whose glow follows activity | `materialStandard.ts` | all Drakken in canon, Worldbuilder and DRAXIS, craft |
| **Environment**: one analytic field (outflow, wells, vortices, impulses, wind, divergence-free turbulence), CPU and GPU twins | `environmentField.ts` (`FLUX_FIELD_GLSL`) | particles, creature springs, dust band, DRAXIS environment air |
| **Timing**: `VISUAL_TIMING` four-phase envelopes; causal arrival `t0 + release + d / speed` | `eventBus.ts` | Star Knife, Zip Gates, group arrivals, Ringthroat anchoring, camera |
| **Motion**: one profile core, blended states, size-aware cadence, banking, springs, CCD contact IK | `creatureMotion.ts` | canon `DrakkenAnimator`, DRAXIS/Worldbuilder `DraxisAnimator` |
| **Particles**: stateless GPU particles (closed form from seed/age/emitter/field), 11 effect grammars, world-width energy beams | `fx.ts` | DRAXIS effects, Worldbuilder causal effects, canon beams |
| **Budget**: articulation rule, load-time merging, screen-size LOD + impostor, creature shadow policy, budgets | `renderBudget.ts`, `scripts/validate_asset_budgets.mjs`, `scripts/perf/canonScenario.cjs` | every loader, CI |
| **Determinism**: no `Math.random` in visual code (enforced by `tests/fx.test.ts`) | seeded generators | Starsilk, particles, debris, starfield, anatomy builds |
| **Robustness**: non-finite pixels are removed before bloom | `finiteGuard.ts` | both composers |

### Quality tiers (render governor presets)

| Tier | Pixel ratio | Bloom | Frame cap | Local emitters | Atmosphere steps | Springs |
|---|---|---|---|---|---|---|
| Battery Saver | 1.0 | off | 30 FPS | 2 | 4 | off |
| Balanced | 1.5 | on | 60 FPS | 4 | 8 | LOD0 only |
| High Fidelity | 2.0 | on | 60 FPS | 8 | 16 | LOD0 only |

## Implementation order (as built)

#10 → Starsilk → #1 → #8 → #7 (core) → #3 → #4 → #5 → #2 → #6 → #7 (contact IK) → #9.
Each step was committed and pushed separately (see `git log`).

## Status and evidence

| # | Proposal | Status | Evidence |
|---|---|---|---|
| 10 | Frame Budget Contract | Done | Canon t=140: 1,572 → ~240 draw calls, 692K → ~156K triangles (`npm run perf:canon`, Balanced budget PASS in all 5 samples); DRAXIS Gorevault 100 → 32 draws; asset gate + anatomy check in CI |
| 1 | Shared Light and Matter | Done | One rig in all three viewers; DRAXIS default **In-situ** lighting (Studio kept); `tests/atmosphere.test.ts` rig sharing |
| 8 | Cause and Consequence | Done | `tests/eventBus.test.ts` (phase order, causality, attenuation, zero camera drift, reduced motion); staged Star Knife sequence |
| 7 | One Body, One Motion | Done | `tests/creatureMotion.test.ts` (≤ 2°/frame on state change, size law, identical poses, springs settle, deterministic scrub, CCD convergence) |
| 3 | Atmospheres That Obey Their Star | Done | Single scattering in Worldbuilder + canon Prime + gas giants; donor thins with `atmosphericMassRatio`; Prime's sky converts with `atmosphereConverted` |
| 4 | The Flux Field | Done | `tests/environmentField.test.ts` (divergence-free, directions, impulse placement, determinism) |
| 5 | One Particle Language | Done | `tests/fx.test.ts` (no `Math.random`, 11 distinct grammars, deterministic seeding) |
| 2 | Planetary Memory | Done | `tests/planetaryMemory.test.ts` (UV parity with `SphereGeometry`, locality, persistence); forbidden red scar ring removed |
| 6 | Anatomy From Lore | Done | 39 template models rebuilt; 0 duplicate geometries (was 15); worst sibling IoU 0.65; 8–10 joints each; `npm run anatomy:check` byte-deterministic in CI |
| 9 | Real Gravity, Real Distance | Done | Screen-space lensing (black holes + lensing strains), scale witnesses, zodiacal band; `tests/realGravityDistance.test.ts` |

### Deliberate deviations from the original proposals

- **#6** rebuilt the 39 *template* models only. The 15 Blender-authored models and the 11
  concept-art procedural models (e.g. 007 Quarrymind, 031 Nullthorn) are canon-grounded and
  were left untouched. Generated bodies are skinned tubes with bone-parented parts rather
  than fully auto-rigged limbs.
- **#3** uses a custom analytic shader instead of `@takram/three-atmosphere` (Earth-only,
  requires unlit materials and an extra dependency).
- **#5** implements its own stateless GPU particles instead of `three.quarks`, to keep
  scrubbing deterministic and the zero-runtime-dependency rule.
- **#9** lensing is a screen-space approximation (point-lens mapping), not geodesic
  ray-marching; it is exact enough for the Einstein ring and shadow at a fraction of the cost.
- **#10** authored Blender hero models keep their geometry (hero budget 90K triangles) and
  rely on runtime LOD rather than offline decimation.

### Defects found and fixed along the way

- A transient non-finite pixel during the canon `equatorial` fly-in was smeared by bloom into a
  black block over ~70% of the screen (pre-existing); fixed by the finite guard pass.
- The collapse camera shake random-walked the camera (white noise added every frame).
- The black-hole polar jet, seen end-on, rendered as a filled blue disc over the black horizon.
- Prime's old city-light texture broke into square texel blocks up close, and the wireframe scar
  shell drew red asterisks at its vertices; both replaced (per-city sprawl decals, memory fractures).
- Cloudmaw's GLB carries a 6 km `CONTEXT_LANDSCAPE` ground plane that showed as a dark square once
  it landed; `CONTEXT_*` nodes are now stripped at load (canon and Worldbuilder).
- The Blood Ring segment highlight floated above the ring as an opaque pink sector.
- Reversed-edge GLSL `smoothstep` calls (undefined behaviour per spec) rewritten everywhere.

## Starsilk (reference-matched, death-born)

See `docs/THE_LIVING_ALL_VISUAL_BIBLE.md §1`. Implementation: `src/livingAll/starsilkRibbon.ts`
(`StarsilkFlow`: strands emitted from population loss, `burst` for mass deaths); tests:
`tests/starsilk.test.ts`, `tests/settlements.test.ts`.

## Canon world layer (follow-up)

| System | Module | Evidence |
|---|---|---|
| Drakken landing (surface sites, hops, body rotation, smooth touchdown/lift-off; sim untouched) | `src/scene/drakkenLanding.ts` | `tests/drakkenLanding.test.ts` (on-surface altitude, up = surface normal, rides spin, no teleports, deterministic sites) |
| Procedural world surfaces (gas / rocky / ice / colony) lit by the shared rig | `src/visual/worldSurface.ts` | `perf:canon` Balanced PASS (max 249 draws) |
| Settlements taken out (Kessaly Reach colony moon t=117.5, Thessar outposts t=103.5) | `src/scene/settlements.ts` | `tests/settlements.test.ts` (lights out, monotonic, one Starsilk burst, replay on restart) |
| Prime's cities die one by one; Starsilk rises from each; five shelters survive | `src/scene/primeCities.ts` | `tests/primeCities.test.ts` (UV parity, death order from the caldera, shelters never die, strands from exact cities, none once only shelters remain) |
| The star answers each strand (ingress flare + photosphere ripple, corona swell) | `StarsilkFlow.consumeIngresses`, `systemScene.ts` star shader | `tests/primeCities.test.ts` (one ingress per strand, at the photosphere) |
| Landed size by role, contact shadows (one instanced draw), touchdown/lift-off dust, work-site marks in Planetary Memory | `drakkenLanding.ts`, `landingFx.ts`, `orbitalScene.ts` | `tests/drakkenLanding.test.ts`; `perf:canon` Balanced PASS (max 246 draws) |
| Kessaly Reach evacuation (alarm pattern, 7 ships, 3 escape) | `settlements.ts` | `tests/primeCities.test.ts` |
| Free navigation around moving bodies, zoom-to-cursor, double-click focus | `src/scene/orbitalScene.ts`, `src/worldbuilder/worldbuilderScene.ts` | browser runs |
