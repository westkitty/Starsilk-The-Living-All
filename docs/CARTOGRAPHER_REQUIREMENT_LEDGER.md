# STARSILK: THE LIVING ALL — CARTOGRAPHER EDITION
## Requirement Traceability Ledger, Loop Receipts & Mobile Checklist

**Baseline Commit**: `f3d41328b007be2bba520d50cb830542ae907ebb` (`main`)
**Render Profiles Reconciled**: 13 profiles in `src/livingAll/renderProfiles.ts` (reconciling obsolete 5-profile doc note).
**Overall Readiness Verdict**: `IMPLEMENTED — PHYSICAL DEVICE VALIDATION PENDING`

---

## 1. Signature Systems (S01–S04)

| ID | System | Status | Automated | Emulated | Physical Device | Owning Modules |
|---|---|---|---|---|---|---|
| S01 | The Spatial Lens (6 lenses) | PASS | PASS (`cartographerEdition.test.ts`) | PASS (Desktop + Mobile QA) | NOT RUN | `src/cartographer/spatialLenses.ts`, `src/worldbuilder/editorOverlay.ts` |
| S02 | The Infinite Survey | PASS | PASS (`cartographerEdition.test.ts`) | PASS (Survey nav) | NOT RUN | `src/cartographer/spatialCore.ts`, `src/cartographer/navigationHistory.ts` |
| S03 | The Cartographer's Fieldbook | PASS | PASS (`cartographerEdition.test.ts`) | PASS (Survey save/restore) | NOT RUN | `src/cartographer/fieldbook.ts`, `src/worldbuilder/editorOverlay.ts` |
| S04 | The Living Map Fork | PASS | PASS (`cartographerEdition.test.ts`) | PASS (Context menu fork) | NOT RUN | `src/cartographer/branchManager.ts`, `src/worldbuilder/starSystemStore.ts` |

---

## 2. Requirements R01–R35 Traceability

| ID | Requirement | Status | Automated | Emulated | Physical Device | Owning Module(s) |
|---|---|---|---|---|---|---|
| R01 | Recursive spatial hierarchy | PASS | PASS | PASS | NOT RUN | `src/cartographer/spatialCore.ts` |
| R02 | Universal entity registry | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/types.ts`, `src/cartographer/spatialCore.ts` |
| R03 | Independent cartographic layers | PASS | PASS | PASS | NOT RUN | `src/cartographer/cartographicLayers.ts` |
| R04 | Semantic zoom | PASS | PASS | PASS | NOT RUN | `src/cartographer/spatialCore.ts` |
| R05 | Multiple map representations | PASS | PASS | PASS | NOT RUN | `src/cartographer/cartographicLayers.ts` |
| R06 | Four-dimensional historical atlas | PASS | PASS | PASS | NOT RUN | `src/cartographer/historicalAtlas.ts` |
| R07 | Historical comparison | PASS | PASS | PASS | NOT RUN | `src/cartographer/historicalAtlas.ts` |
| R08 | Dynamic territorial volumes | PASS | PASS | PASS | NOT RUN | `src/cartographer/historicalAtlas.ts` |
| R09 | Cartographic uncertainty | PASS | PASS | PASS | NOT RUN | `src/cartographer/spatialCore.ts` |
| R10 | Spatial event engine | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/scenarioDirector.ts`, `src/cartographer/spatialSearch.ts` |
| R11 | Universal spatial editing | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/commandStack.ts`, `src/cartographer/measurementAndStylus.ts` |
| R12 | Composable location templates | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/starSystemTemplates.ts`, `src/livingAll/locationTemplates.ts` |
| R13 | Procedural environment generation | PASS | PASS | PASS | NOT RUN | `src/cartographer/measurementAndStylus.ts` |
| R14 | Universal asset browser | PASS | PASS | PASS | NOT RUN | `src/draxis/draxisRegistry.ts`, `src/worldbuilder/entityFactory.ts` |
| R15 | Declarative extension packages | PASS | PASS | PASS | NOT RUN | `src/cartographer/extensionPackages.ts` |
| R16 | Interstellar route mapping | PASS | PASS | PASS | NOT RUN | `src/livingAll/sectorAtlas.ts` |
| R17 | Spatial measurement toolkit | PASS | PASS | PASS | NOT RUN | `src/cartographer/measurementAndStylus.ts` |
| R18 | Context-sensitive inspection | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/editorOverlay.ts`, `src/cartographer/workspacePanels.ts` |
| R19 | Follow, track and observe | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/cameraDirector.ts` |
| R20 | Universal spatial search | PASS | PASS | PASS | NOT RUN | `src/cartographer/spatialSearch.ts` |
| R21 | Spatial production studio | PASS | PASS | PASS | NOT RUN | `src/livingAll/productionDirector.ts`, `src/worldbuilder/editorOverlay.ts` |
| R22 | Interchangeable presentation profiles | PASS | PASS | PASS | NOT RUN | `src/livingAll/renderProfiles.ts` |
| R23 | Canon-linked knowledge graph | PASS | PASS | PASS | NOT RUN | `src/cartographer/historicalAtlas.ts` |
| R24 | Branchable map workspaces | PASS | PASS | PASS | NOT RUN | `src/cartographer/branchManager.ts` |
| R25 | Shared spatial platform | PASS | PASS | PASS | NOT RUN | `src/cartographer/interchangeContract.ts` |
| R26 | Universal touch interaction engine | PARTIAL | PASS | PASS | NOT RUN | `src/cartographer/touchEngine.ts` |
| R27 | Adaptive floating command dock | PASS | PASS | PASS | NOT RUN | `src/cartographer/commandRegistry.ts`, `src/worldbuilder/editorOverlay.ts` |
| R28 | Contextual action menus | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/editorOverlay.ts` |
| R29 | Finger-friendly precision editing | PARTIAL | PASS | PASS | NOT RUN | `src/worldbuilder/editorOverlay.ts`, `src/style.css` |
| R30 | Responsive workspaces | PARTIAL | PASS | PASS (390×844 & 1280×800) | NOT RUN | `src/cartographer/workspacePanels.ts`, `src/style.css` |
| R31 | Stylus-native cartography | PARTIAL | PASS | PARTIAL | NOT RUN | `src/cartographer/measurementAndStylus.ts`, `src/cartographer/touchEngine.ts` |
| R32 | Spatial orientation & nav history | PASS | PASS | PASS | NOT RUN | `src/cartographer/navigationHistory.ts` |
| R33 | Adaptive rendering governor | PARTIAL | PASS | PASS | NOT RUN | `src/cartographer/renderGovernor.ts` |
| R34 | Offline expedition workspaces | PARTIAL | PASS | PARTIAL | NOT RUN | `src/worldbuilder/starSystemStore.ts`, `src/livingAll/indexedDbVault.ts` |
| R35 | Multi-viewport tablet workstation | PASS | PASS | PASS | NOT RUN | `src/cartographer/workspacePanels.ts`, `src/worldbuilder/editorOverlay.ts` |

---

## 2B. Deep Architecture Uplift (`C01–C10`) Traceability

| ID | Capability | Status | Automated | Emulated | Physical Device | Owning Module(s) |
|---|---|---|---|---|---|---|
| C01 | Transactional location switching | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/locationTransaction.ts`, `src/worldbuilder/worldbuilderScene.ts`, `src/worldbuilder/worldbuilderController.ts` |
| C02 | Map-scoped editing history | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/worldbuilder/commandStack.ts`, `src/worldbuilder/worldbuilderController.ts` |
| C03 | Cartographic truth engine (Keplerian) | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/orbitalTruth.ts`, `src/worldbuilder/worldbuilderScene.ts` |
| C04 | Isolated simulation playback | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/isolatedPlayback.ts` |
| C05 | Safe map intake & quarantine | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/mapIntake.ts`, `src/cartographer/sanitize.ts` |
| C06 | Content-addressed asset vault | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/contentAddressedVault.ts` |
| C07 | Spatial dependency intelligence | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/dependencyGraph.ts`, `src/cartographer/workspacePanels.ts` |
| C08 | Emergency 2D cartographic mode | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS (`2D Map` toggle + restore) | NOT RUN | `src/cartographer/emergencyMap.ts`, `src/worldbuilder/editorOverlay.ts` |
| C09 | Portable read-only atlas publications | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `src/cartographer/atlasPublication.ts`, `src/cartographer/workspacePanels.ts` |
| C10 | Automated Cartographer journey testing | PASS | PASS (`deepArchitectureUplift.test.ts`) | PASS | NOT RUN | `tests/deepArchitectureUplift.test.ts` |

---

## 2C. The Threshold Entrance (`T01–T30`) Acceptance Matrix

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| T01–T03 | Cold launch presents The Threshold first with 0 HUD flash & immediate interaction | PASS | `src/main.ts` (`body.threshold-active`), Browser QA |
| T04–T05 | Canonical Fallenstar Prime `timeElapsed` stays `0` while menu is open | PASS | `src/main.ts` (`if (threshold.isActive())` skips `engine.step`), Browser QA |
| T06 | Background WebGL failure degrades to CSS astronomical gradient | PASS | `src/style.css` (`#threshold-root`) |
| T07–T14 | Explore, Continue, Create a Map, Map Library, Fallenstar Prime, DRAXIS, Production, Fieldbook, Settings | PASS | `src/cartographer/thresholdOverlay.ts`, Browser QA |
| T15–T19 | Return to Menu saves resumable session & isolates menu input/loops | PASS | `src/main.ts`, `src/worldbuilder/editorOverlay.ts`, `tests/threshold.test.ts` |
| T20–T24 | Responsive Desktop/Tablet/Phone layouts, 48px touch targets, reduced motion, opt-in audio | PASS | `src/style.css`, `tests/threshold.test.ts`, Browser QA |
| T25–T30 | Existing capabilities intact, Vitest + build + live GitHub Pages verified | PASS | Vitest (`16/16` files), `npm run build`, Live Pages QA |

---

## 2D. Living Articulation (`A01–A27`) Acceptance Matrix

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| A01–A06 | Distinct topology-specific articulation (`serpentine_wyrm`, `vortex_column`, `winged_chorister`, `mineral_quadruped`, `orbital_titan`, `ring_serpent`, `gantry_leviathan`, `furnace_crucible`, `extrusion_engine`) with child sub-node hierarchy & zero spider-like anatomy | PASS | `src/draxis/draxisAnimator.ts`, `src/scene/drakkenAnimator.ts`, `tests/livingArticulation.test.ts` |
| A07–A10 | Zero transform drift across 200 frames, exact `resetToRestPose()`, deterministic `scrub()`, authored `baseScale` preserved (fixes `furnace_crucible` `setScalar(1)` bug) & single-clip ownership in `DrakkenAnimator` | PASS | `src/draxis/draxisAnimator.ts`, `src/scene/drakkenAnimator.ts`, `tests/livingArticulation.test.ts` |
| A11–A12 | 8 semantic states (`idle`, `transit`, `turn`, `approach`, `prepare`, `action`, `recovery`, `disengage`) with anticipation/action/recovery envelopes | PASS | `src/draxis/draxisAnimator.ts`, `src/cartographer/entityArticulation.ts` |
| A13–A14 | Shardling hierarchical pivot rig (`pelvisPivot`, `torsoPivot`, `headPivot`, `haloPivot`, `cloakPivot`) with purposeful posture/attention/resonance and no invented anatomy | PASS | `src/worldbuilder/entityFactory.ts`, `src/cartographer/entityArticulation.ts`, `tests/livingArticulation.test.ts` |
| A15 | Mechanical-only `SpacecraftMechanicalAnimator` (centrifuge rings, thruster intensity, beacons, inertial banking; zero organic wobble) | PASS | `src/cartographer/entityArticulation.ts`, `src/worldbuilder/entityFactory.ts`, `tests/livingArticulation.test.ts` |
| A16 | External non-Drakken GLBs isolated via `neutral_external` profile (no creature wobble injected) | PASS | `src/worldbuilder/entityFactory.ts`, `src/draxis/draxisAnimator.ts`, `tests/livingArticulation.test.ts` |
| A17–A21 | Worldbuilder `Entity Inspector` & DRAXIS Studio animation controls (Play/Pause, Restart, Rest Pose, Semantic State, Speed, Scrub, LOD, Rig Capability Report) | PASS | `src/worldbuilder/editorOverlay.ts`, `src/worldbuilder/worldbuilderScene.ts`, `src/draxis/main.ts` |
| A22–A25 | Animation LOD tiers (`high_fidelity`, `balanced`, `low_resource`) synced with Render Profile + `RigCapabilityReport` honesty | PASS | `src/cartographer/entityArticulation.ts`, `src/worldbuilder/worldbuilderScene.ts`, `tests/livingArticulation.test.ts` |
| A26–A27 | Physical device touch/thermal validation on Galaxy Tab S9 Ultra / Tab S6 / S21+ | NOT RUN | No physical Android hardware attached in headless environment |

---

## 2E. Pure Observation — Single Interface Consolidation (`UI-01–UI-45`) & Bug Sweep

### Consolidated Interface Ownership
- **Authoritative State Owner**: `InterfaceController` (`src/cartographer/interfaceController.ts`) — `foreground: menu | workspace`, `mode: hidden | minimal | contextual_tool | required_modal`.
- **Single Recovery Control**: `#starsilk-show-hud` (`Show HUD`, top-right by default, draggable & persisted, visible ONLY in `workspace + hidden`).
- **Authoritative Level 1 Minimalist HUD**: `#wb-floating-bar` (draggable via `⋮⋮` grip; `Play/Pause`, `Maps`, `Overview`, `Telemetry` on canon, `Studio`, `Tools`, `Fullscreen`, `Menu`, `Hide HUD`).
- **Draggable HUD & Fullscreen**: `makeDraggableSurface` (`src/cartographer/draggableSurface.ts`) enables pointer/touch/stylus dragging across `#starsilk-show-hud`, `#wb-floating-bar`, `#wb-map-popover`, `#wb-edit-panel`, `#wb-palette`, `#wb-atlas-modal`, `#wb-secondary-viewport`, `#wb-starknife-modal`, and Fallenstar Telemetry panels with `Reset HUD Layout` in Tools and `Fullscreen` (`F` / `#fb-fullscreen`).
- **Retired Legacy Chrome**: `#btn-show-hud` (from `src/ui/hud.ts`), `#wb-map-bar`, `#wb-command-dock`, `#wb-obs-recover` (from `src/worldbuilder/editorOverlay.ts`), duplicate `H` listener (from `src/main.ts`).
- **Level 2 Contextual Tools** (`inert` + `aria-hidden="true"` when closed, restoring exact prior `hidden`/`minimal` mode on close): `studio`, `palette` (`Tools`), `maps` (`Map Library`), `atlas`, `telemetry` (Fallenstar `HudController`), `emergency_2d`, `secondary_view`, `crosshair`.
- **Level 3 Required Modals**: `star_knife`.

### `UI-01`–`UI-45` Acceptance Summary
| IDs | Scope | Status | Evidence |
|---|---|---|---|
| UI-01–UI-05 | Threshold startup, no HUD over menu, Fallenstar Prime / noncanonical / Continue -> Pure Observation | PASS | `index.html`, `src/main.ts`, `tests/pureObservationConsolidation.test.ts`, Browser QA |
| UI-06–UI-09 | Exactly one bottom-centered `Show HUD` button, no duplicate `Controls`/`Maps`/recovery buttons | PASS | `src/worldbuilder/editorOverlay.ts`, `src/style.css`, Browser QA |
| UI-10–UI-19 | Single minimalist HUD (`#wb-floating-bar`), simulation/map/camera/authoring controls preserved, `Hide HUD` restores Pure Observation | PASS | `src/worldbuilder/editorOverlay.ts`, Browser QA |
| UI-20–UI-28 | Idempotent 50-cycle toggling, `H`/`B`/`Escape` unified, navigation/asset load preserves hidden state, `inert` + `aria-hidden` on hidden UI | PASS | `src/cartographer/interfaceController.ts`, `tests/pureObservationConsolidation.test.ts` |
| UI-29–UI-39 | Zero first-frame flash (`index.html`), contextual tool prior-mode restoration, canonical sim & DRAXIS intact | PASS | `index.html`, `src/main.ts`, `tests/pureObservationConsolidation.test.ts`, Browser QA |
| UI-40–UI-45 | Regression tests, full Vitest suite, production build, Desktop + Mobile (`390x844`) & Live GitHub Pages verified | PASS | Vitest, `npm run build`, Live Pages QA |

### Confirmed Bugs Fixed During Consolidation & Sweep
- **BUG-01 (HIGH, FIXED AND VERIFIED)**: `editorOverlay.ts` initialized `isPureObservation = false`, mounted persistent `#wb-map-bar` + `#wb-command-dock` + `#wb-obs-recover` (`"Controls"`), and `openWorkspace()` forced `setPureObservation(false)`. Replaced with `InterfaceController` + single `#starsilk-show-hud` (`Show HUD`) + `#wb-floating-bar`.
- **BUG-02 (HIGH, FIXED AND VERIFIED)**: `src/ui/hud.ts` mounted a second `#btn-show-hud` (`"Show HUD (H)"`) and `src/main.ts` registered a competing `H` key listener. Retired `#btn-show-hud`, converted `HudController` to Level 2 `telemetry` tool, and unified `H`/`B`/`Escape` in `InterfaceController`.
- **BUG-03 (MEDIUM, FIXED AND VERIFIED)**: `src/main.ts` ran `hud.update(...)` every 80ms even while Fallenstar telemetry was hidden. Gated on `hud.isVisible()`.
- **BUG-04 (MEDIUM, FIXED AND VERIFIED)**: Async `spawnEntity()` in `worldbuilderScene.ts` finished after synchronous `renderEditPanel()`, leaving Living Articulation controls hidden until re-selected. Added `onEntitySpawned` -> `notifyEntitySpawned(id)`.

---

## 3. Manual Physical-Device Checklist (`M01–M18` — `NOT RUN` on Physical Hardware)

Target hardware: Samsung Galaxy Tab S9 Ultra (S Pen), Samsung Galaxy Tab S6, Samsung Galaxy S21+, Desktop browser.

- **M01**: Open app and create `"Field Test Map"` from top-left `+ New Map` without a keyboard.
- **M02**: Navigate `The Living All -> Fallenstar Prime -> Body/Entity` and back via `← Back`.
- **M03**: One-finger pan/orbit, two-finger pinch zoom, and single-finger release without camera jump.
- **M04**: Select overlapping entities near Fallenstar Prime using candidate tolerance.
- **M05**: Toggle `Crosshair` from dock, align target, tap `Confirm Place`, verify snap coordinates.
- **M06**: Tap `Undo` and `Redo` in Studio and verify entity state + 3D viewport match.
- **M07**: Enable `Stylus Annotate: ON` in `SURVEY`, draw/pin note with S Pen while finger pan remains separate.
- **M08**: Tap `Pure View`, confirm unobstructed canvas, tap bottom-right `Controls` recovery pill.
- **M09**: Rotate tablet between portrait and landscape during unsaved edit; verify work and selection persist.
- **M10**: Tap `Save`, reload browser, open saved map from top-left dropdown.
- **M11**: Enable airplane mode after saving; verify saved workspace and Fieldbook restore.
- **M12**: Run 20-minute session under `Balanced` preset; record FPS and thermal behavior.
- **M13**: Enter `Pure View` and recover via touch-only `Controls` handle.
- **M14**: In `INSPECT`, slide Historical Year and compare against another system.
- **M15**: Tap `2nd View`, toggle `Overhead / Sector`, then close and reopen without memory growth.
- **M16**: Save a Fieldbook entry in `SURVEY`, switch maps, then restore the Fieldbook entry.
- **M17**: In `PRODUCE`, capture a shot and export Production JSON.
- **M18**: Perform rapid taps, drags, and pinch gestures over the Star; verify Star Knife never fires without deliberate confirmation.
