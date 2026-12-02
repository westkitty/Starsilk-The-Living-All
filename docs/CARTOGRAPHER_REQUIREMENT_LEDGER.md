# STARSILK: THE LIVING ALL — CARTOGRAPHER EDITION
## Requirement Traceability Ledger, Loop Receipts & Mobile Checklist

**Baseline Commit**: `f3d41328b007be2bba520d50cb830542ae907ebb` (`main`)
**Render Profiles Reconciled**: 13 profiles in `src/livingAll/renderProfiles.ts` (reconciling obsolete 5-profile doc note).
**Overall Readiness Verdict**: `IMPLEMENTED — ALL R/S/C/T/A/UI ITEMS PASS AUTOMATED + EMULATED QA — PHYSICAL DEVICE VALIDATION (M01–M18, A26–A27) PENDING`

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
| R26 | Universal touch interaction engine | PASS | PASS (`canvasInputBinding.test.ts`) | PASS (384×854 + 1180×820 touch) | NOT RUN | `src/cartographer/touchEngine.ts`, `src/cartographer/canvasInputBinding.ts`, `src/worldbuilder/worldbuilderScene.ts` |
| R27 | Adaptive floating command dock | PASS | PASS | PASS | NOT RUN | `src/cartographer/commandRegistry.ts`, `src/worldbuilder/editorOverlay.ts` |
| R28 | Contextual action menus | PASS | PASS | PASS | NOT RUN | `src/worldbuilder/editorOverlay.ts` |
| R29 | Finger-friendly precision editing | PASS | PASS (`canvasInputBinding.test.ts`) | PASS (tap-to-aim, nudge, 0 targets < 44px) | NOT RUN | `src/worldbuilder/editorOverlay.ts`, `src/worldbuilder/worldbuilderScene.ts`, `src/style.css` |
| R30 | Responsive workspaces | PASS | PASS | PASS (384×854 & 1180×820; pen mode collapses Studio on phones) | NOT RUN | `src/cartographer/workspacePanels.ts`, `src/worldbuilder/editorOverlay.ts`, `src/style.css` |
| R31 | Stylus-native cartography | PASS | PASS (`canvasInputBinding.test.ts`) | PASS (synthetic `pointerType: pen` strokes; real S Pen pending) | NOT RUN | `src/cartographer/canvasInputBinding.ts`, `src/cartographer/touchEngine.ts`, `src/worldbuilder/worldbuilderScene.ts` |
| R32 | Spatial orientation & nav history | PASS | PASS | PASS | NOT RUN | `src/cartographer/navigationHistory.ts` |
| R33 | Adaptive rendering governor | PASS | PASS (`renderGovernorAdaptive.test.ts`) | PASS (live FPS, auto step-down observed) | NOT RUN | `src/cartographer/renderGovernor.ts`, `src/main.ts`, `src/scene/orbitalScene.ts`, `src/worldbuilder/worldbuilderScene.ts` |
| R34 | Offline expedition workspaces | PASS | PASS (`offlineServiceWorker.test.ts`) | PASS (offline reload of `index.html` + `draxis.html` under Pages sub-path; full archive download) | NOT RUN | `scripts/sw/`, `src/livingAll/offlineSupport.ts`, `src/worldbuilder/starSystemStore.ts`, `src/livingAll/indexedDbVault.ts` |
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
| UI-06–UI-09 | Exactly one `Show HUD` button (top-right by default, draggable), no duplicate `Controls`/`Maps`/recovery buttons | PASS | `src/worldbuilder/editorOverlay.ts`, `src/style.css`, Browser QA |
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

## 2F. Touch Workstation Completion (R26, R29–R31, R33, R34)

Audit finding that prompted this pass: the six PARTIAL items were not connected at runtime. `TouchInteractionEngine` was constructed but never received a pointer event, `AdaptiveRenderGovernor` never received a frame sample (its telemetry always showed the 60 FPS default), and there was no service worker.

| Item | What changed | Evidence |
|---|---|---|
| R26 | `bindCanvasInput()` routes every Worldbuilder canvas pointer event through the engine in the capture phase, ahead of OrbitControls / TransformControls. It replaces the scene's separate 650ms long-press and tap code. A timer-driven `pollLongPress()` detects a stationary long-press. Ghost clicks and the browser context menu are suppressed. Gizmo drags lock the engine. Star Knife confirmation is gated on `canActivateStarKnife()`, which also no longer locks out after a cancelled gesture. | `tests/canvasInputBinding.test.ts` (8 sequences), emulated phone/tablet E2E |
| R29 | Crosshair placement no longer uses a fixed `[10,0,10]`. It starts at the viewport centre projected onto the ecliptic; a tap retargets it, `±X/±Z` nudges by the snap step, and a constant-screen-size 3D ring marks the target. A global coarse-pointer rule enforces 44px minimum targets. | Emulated E2E: tap → `[-17,0,-97]`, nudge → `[-16,0,-97]`, marker placed; 0 controls under 44px in HUD / SURVEY / crosshair at 384×854 and 1180×820 |
| R30 | On ≤768px screens, enabling the pen collapses Studio (which otherwise covers the map), and the floating bar gains a `Pen: ON` off-switch. The crosshair bar wraps and respects the safe area. | Emulated phone E2E with `elementFromPoint` dispatch |
| R31 | Pen strokes in stylus mode are consumed (the camera never orbits), projected onto the ecliptic, stored as `polyline` annotations with per-point `pressures`, and rendered with pressure shading. Palm rejection ignores touch pointers mid-stroke while fingers still pan. Fieldbook restore now restores annotations and measurements. | `canvasInputBinding.test.ts`, emulated E2E (`Pen stroke saved (5 points)`) |
| R33 | The main loop feeds real frame times. Presets drive pixel ratio and bloom on both renderers. Battery Saver is frame-limited to 30 FPS. Auto-adapt steps down after 3s with p95 above 1.6× budget, and steps up only to the user's ceiling, with exponential backoff. WebGL context loss and restore are handled. Draw-call telemetry covers the whole frame. | `tests/renderGovernorAdaptive.test.ts` (7), emulated telemetry `30 FPS · p95 50ms · 22 draw calls` after an automatic step-down |
| R34 | A build-generated, versioned `dist/sw.js` precaches the app shell (15 files, 2.2MB) and caches the Drakken archive (130 files, 24.9MB) on use, or all at once from Threshold → Settings → Offline Expeditions. Navigations are network-first with a cache fallback. Old shell caches are pruned on activate. A web app manifest and icons make it installable. | `tests/offlineServiceWorker.test.ts`, Chromium: offline reload of both pages under `/Starsilk-The-Living-All/`, archive 130/130 |

### Bugs Fixed During This Pass
- **BUG-05 (HIGH, FIXED AND VERIFIED)**: **Confirm Place** disabled the crosshair but never closed the `crosshair` contextual tool, leaving the interface in `contextual_tool` mode with neither the floating bar nor `Show HUD` visible. Touch users had no way back without a keyboard. It now restores the prior mode, as **Cancel** already did.
- **BUG-06 (MEDIUM, FIXED AND VERIFIED)**: Fieldbook restore claimed to restore annotations and measurements but only restored camera and lens.
- **BUG-07 (LOW, FIXED)**: Render telemetry reported one draw call per frame because three.js resets `renderer.info` on every composer pass.

---

## 3. Manual Physical-Device Checklist (`M01–M18` — `NOT RUN` on Physical Hardware)

Target hardware: Samsung Galaxy Tab S9 Ultra (S Pen), Samsung Galaxy Tab S6, Samsung Galaxy S21+, Desktop browser.
Record PASS/FAIL, device, browser version and notes for each item.

- **M01**: From The Threshold, tap **CREATE A MAP** → **Create & Open** to create `"Field Test Map"` without a keyboard.
- **M02**: **Show HUD** → **Maps** → open Fallenstar Prime, then the field test map, and back via **Menu** → **CONTINUE**.
- **M03**: One-finger orbit, two-finger pinch zoom, then lift one finger: the camera continues smoothly with no jump and no accidental selection.
- **M04**: Tap overlapping entities near Fallenstar Prime; a tap on empty space clears selection.
- **M05**: Studio → CONSTRUCT → **Crosshair Place**. Tap the map to aim, use `±X/±Z`, **Confirm Place**. Verify the marker appears at the shown coordinates and the floating bar returns.
- **M06**: Tap `Undo` and `Redo` in Studio and verify entity state and the 3D viewport match.
- **M07**: Studio → SURVEY → **Stylus Annotate: ON**. Draw with the S Pen while resting your palm on the screen: the stroke draws, the camera does not move, the palm is ignored, and finger pan still works. Verify varying pen pressure changes stroke brightness.
- **M08**: **Hide HUD**, confirm the canvas is unobstructed, then recover with the single top-right **Show HUD** button. Drag **Show HUD** elsewhere and verify the position persists after reload.
- **M09**: Rotate the tablet between portrait and landscape during an unsaved edit; verify work and selection persist.
- **M10**: **Maps** → **Save**, reload the browser, reopen the saved map from **Maps**.
- **M11**: With the network on, open Threshold → Settings → Offline Expeditions → **Download Drakken archive** (wait for 130/130). Enable airplane mode, close and reopen the app (and the installed PWA, if installed): the app, DRAXIS, the saved map and Fieldbook all load.
- **M12**: Run a 20-minute session on **Balanced** with Auto-adapt on. Record FPS from Studio → PRODUCE, any automatic quality changes (toasts), and thermal behaviour.
- **M13**: Phone (S21+): turn on **Stylus Annotate**. Verify Studio collapses, **Pen: ON** appears on the floating bar, and tapping it turns the pen off.
- **M14**: In `INSPECT`, slide Historical Year and compare against another system.
- **M15**: Tools → **2nd View**, toggle `Overhead / Sector`, then close and reopen without memory growth.
- **M16**: Save a Fieldbook entry with a pen stroke in `SURVEY`, switch maps, restore the entry, and verify the stroke reappears.
- **M17**: In `PRODUCE`, capture a shot and export Production JSON.
- **M18**: Rapidly tap, drag and pinch over the star. The Star Knife must never extract. A long-press may open the prompt only, and **PULL STAR SILK** must be refused while a second finger is still pinching.
