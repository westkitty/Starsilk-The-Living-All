# THE CLOSING OF FALLENSTAR PRIME — PROJECT BIBLE

## Core Canonical Laws
- **Universe**: Starsilk / Blood Eclipse War (Year 3).
- **Primary Subject**: **Fallenstar Prime** — the only planet in the system receiving a **Blood Ring** (`C.R.O.W.N.` — *Crystallized Remains of World Natives*).
- **Host Star**: **The Unfallen Star** at `(0, 0, 0)`. Survives throughout the campaign.
- **No Forbidden Substitutions**: No portals/Hookshot travel, no Starsilk weaponization, no spider-like Drakken, no recognizable Earth continents on Fallenstar Prime, and no Blood Rings on any other planet.
- **086 GALE-LORD**: Explicitly excluded as an unapproved archival alternative; `008 AEROKARST` handles Donor Gas Giant dismantling.
- **043 HARBORHEX**: Documented `provisional` selection for this project (not newly published canon).

## Active 15-Strain Campaign Roster
- **Group 1 — Reconnaissance** (`t = 4s..36s`, deep-space physical approach): `005 TREMORHOUND`, `007 QUARRYMIND`, `032 LYRIBORIS`, `033 HELIONTH`.
- **Group 2 — Principal Invasion** (`t = 38s..70s`): `012 VORTENBRAY`, `003 FAULT-TONGUE`, `009 CLOUDMAW`.
- **Group 3 — Orbital Titan** (`t = 70s..90s` approach, mobile across planets): `031 NULLTHORN` (never stationary, never builds the Blood Ring).
- **Group 4 — Medium Specialists** (`t = 92s..132s`, concurrent): `008 AEROKARST` (Donor Gas Giant dismantling & transfer), `001 MAGMA PLEURON`, `010 ATMANTID` (depends on Aerokarst gas stream), `024 CURRENTHALO`, `043 HARBORHEX` (provisional), `044 GOREVAULT` (~99.5% biosphere harvest / ~0.5% surviving), `029 RINGTHROAT` (surface-anchored Blood Ring extrusion engine).

## Architecture Separation
- **Pure Simulation (`src/sim/`)**: Strictly independent of Three.js and DOM APIs (`engine.ts`, `types.ts`, `forceComposition.ts`, `spacecraft.ts`, `prng.ts`).
- **Asset Registry & Interchangeability (`src/scene/drakkenRegistry.ts`, `drakkenAnimator.ts`, `drakkenMeshes.ts`)**: Separates the 26-model active/library `.glb` subset from the 15-strain campaign roster so models can be swapped at runtime without altering simulation state.
- **DRAXIS Archive & Laboratory (`draxis.html`, `src/draxis/`)**: Complete 65-model Starsilk Drakken Asset Library (58 Compendium strains across 8 families + `000 THE EGG` + `059 MOTHER` + 5 experimental variants), 4-space VFX, 12 reusable environments, independent scale architecture, dual-model comparison, and multi-Drakken sandbox. See `docs/DRAXIS_GUIDE.md` and `docs/PRIOR_ART_DECISIONS.md`.
- **Starsilk Worldbuilder (`src/worldbuilder/`)**: Reusable star-system architecture (`starsilk-star-system/1`), hidden-by-default Scene Editor (`E` Edit Mode, `K` Command Palette, `Escape` dismiss), `TransformControls` & Undo/Redo, multi-spectral GLSL stars, 7 procedural planet types, unified asset factory, 4-space causal VFX, independent Anchor & Aim camera director with keyframe sequences, and deterministic scenario events. See `docs/TEN_LOOP_LEDGER.md` and `docs/EXTENSIBILITY_GUIDE.md`.
- **Cartographer Edition (`src/cartographer/`)**: Touch-first spatial workstation adding unified `CartographerCommandRegistry`, `TouchInteractionEngine`, `SURVEY / CONSTRUCT / INSPECT / PRODUCE` adaptive workspaces, `S01` Spatial Lenses (6 initial lenses), `S02` Infinite Survey & navigation history, `S03` Cartographer's Fieldbook, `S04` Living Map Fork, explicit `SectorAtlas` routes, `starsilk-extension/1` declarative packages, `starsilk-spatial-interchange/1`, and `AdaptiveRenderGovernor`. See `docs/CARTOGRAPHER_REQUIREMENT_LEDGER.md` and `docs/SPATIAL_INTERCHANGE_CONTRACT.md`.
- **The Threshold (`src/cartographer/thresholdOverlay.ts`, `thresholdState.ts`)**: Authoritative main-menu entrance isolating canonical Fallenstar Prime simulation time (`t = 0.0s`) behind `EXPLORE THE ALL`, `CONTINUE`, `CREATE A MAP`, `MAP LIBRARY`, `FALLENSTAR PRIME`, `DRAXIS (65)`, `PRODUCTION STUDIO`, `FIELDBOOK`, and `SETTINGS`, with `Menu` return-to-threshold continuity.
- **Living Articulation (`src/cartographer/entityArticulation.ts`, `src/draxis/draxisAnimator.ts`, `src/scene/drakkenAnimator.ts`)**: Unified semantic animation & rigging layer (`EntityAnimatorHandle`) supporting single-clip ownership & crossfading, `baseScale` preservation, `neutral_external` GLB isolation, topology-specific child-node articulation across all Drakken profiles, hierarchical `ShardlingAnimator` (`pelvisPivot`/`torsoPivot`/`headPivot`/`haloPivot`/`cloakPivot`), mechanical-only `SpacecraftMechanicalAnimator`, Animation LOD tiers (`high_fidelity`, `balanced`, `low_resource`), deterministic `scrub()`, `resetToRestPose()`, and honest `RigCapabilityReport` inspection in Worldbuilder & DRAXIS.
- **Touch Workstation Runtime (`src/cartographer/canvasInputBinding.ts`, `touchEngine.ts`, `renderGovernor.ts`, `src/livingAll/offlineSupport.ts`, `scripts/sw/`)**: All Worldbuilder canvas gestures are arbitrated by `TouchInteractionEngine` (tap, long-press, pinch, pen strokes with palm rejection, precision placement). `AdaptiveRenderGovernor` samples real frames and drives pixel ratio, bloom, a Battery Saver frame cap and auto-adaptation. A build-generated service worker provides offline expeditions and PWA install.
- **Single-Interface Presentation (`src/cartographer/interfaceController.ts`)**: Authoritative visibility state (`menu | workspace` × `hidden | minimal | contextual_tool | required_modal`) governing the entire ordinary Living All application.

## Permanent Interface Invariant
1. **PURE OBSERVATION IS THE DEFAULT.** Every ordinary workspace entry starts in `mode = 'hidden'`.
2. **THE SELECTED MINIMALIST INTERFACE (`#wb-floating-bar`) IS THE ONLY ORDINARY-WORKSPACE HUD.**
3. **ALL PERSISTENT INTERFACE CHROME REMAINS HIDDEN UNTIL DELIBERATELY INVOKED.**
4. **EXACTLY ONE TOP-RIGHT `Show HUD` CONTROL (`#starsilk-show-hud`) REMAINS VISIBLE DURING PURE OBSERVATION, AND ALL HUD SURFACES ARE DRAGGABLE/POSITIONABLE WITH VIEWPORT CLAMPING AND PERSISTENCE (`src/cartographer/draggableSurface.ts`), PLUS A FULLSCREEN TOGGLE (`F` / `#fb-fullscreen`).**
5. **NO FEATURE MAY INTRODUCE A COMPETING PERSISTENT HUD, MAP BAR, COMMAND DOCK, OR RECOVERY BUTTON.** Future capabilities must integrate into `#wb-floating-bar`, `#wb-map-popover`, `#wb-overlay-root` contextual tools, or explicit specialist entry points (`draxis.html`).
