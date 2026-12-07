# DRAXIS — Drakken Anatomical Archive & Environmental Simulation Laboratory

## Launching DRAXIS
- **Live GitHub Pages**: Open `https://westkitty.github.io/Starsilk-The-Living-All/draxis.html`, or choose **DRAXIS (65)** on The Threshold main menu.
- **Local Development**: `npm run dev` and open `/draxis.html`.
- **Offline (installed app)**: After one online visit DRAXIS opens without a network connection. Use Threshold → Settings → Offline Expeditions → **Download Drakken archive** to cache all 65 models and previews in advance.
- **Portable Offline Version**: Run `npm run build` and serve `dist/` locally via `npx vite preview` or any static HTTP server (`python3 -m http.server -d dist`). All 65 `.glb` models, previews, and registry JSON files are self-contained under `dist/`.

## Core Capabilities
1. **Archive Browser (65 Models)**: Covers all 58 documented Compendium strains across 8 families, `000 THE EGG`, `059 MOTHER`, and 5 experimental variants. Search by code/name and filter by family, canon status, or compatible environment.
2. **Individual 3D Inspection**: Orbit, zoom, pan, camera presets (`front`, `rear`, `left`, `right`, `top`, `bottom`, `three_quarter`, `reset`), Perspective/Orthographic toggle, Turntable, Grid/Axes, Lighting presets, and non-destructive Diagnostics (`textured`, `clay`, `silhouette`, `wireframe`, `normals`, `bbox`, `sockets`, `skeleton`) + Effect Isolation.
3. **Rigging & 8-State Semantic Animation**: `idle`, `transit`, `turn`, `approach`, `prepare`, `action`, `recovery`, `disengage` with Play/Pause/Restart/Speed/Scrub controls.
4. **Scale Architecture**: Separates canonical meters, normalized inspection scale, and user scene-instance scale (`0.01x`–`1000x` log slider, numeric input, presets, and lock).
5. **Environmental Interaction Lab**: 12 reusable environments with `before -> approaching -> active -> aftermath -> disengaged` progression, persistent environment-local scars, and the Gorevault -> Ringthroat prepared feedstock dependency in `blood_ring_orbit`.
6. **Comparative Examination & Multi-Drakken Sandbox**: Side-by-side dual-viewport comparison (synced or independent cameras) and multi-instance experimental sandbox with portable `draxis-scene-preset/1` JSON export/import.
7. **Comparative Anatomy Theater** (`Anatomy Theater` mode, `src/draxis/theater/`): see below.
8. **Asset Retrieval & Validation**: Download `.glb`, `.metadata.json`, `.effects.json`, `.png` snapshots, or import assets in external Three.js projects using `public/draxis/packages/loadDrakkenExample.mjs`.

## Comparative Anatomy Theater

Two specimens side by side (slots A and B; choose the target slot, then click an archive entry).
Both halves render through **one shared camera**, so orbit and zoom are synchronised by
construction. One renderer (scissored halves) exists only while the theater is open; leaving the
mode disposes models, overlays, skeleton bone textures, controls and the WebGL context.

| Feature | Behaviour | Unavailable state |
|---|---|---|
| Canonical scale | Shared metres-to-units factor; true size ratio. Only for **confirmed** measurements: the registry must flag the scale as not estimated *and* the strain record's body text must state a matching length. Currently only `000 THE EGG` ("~3m diameter") qualifies. | Names the unconfirmed specimen(s) and shows normalized size instead. `051` and `054` are flagged non-estimated by the registry generator but their records state no length, so they are treated as unconfirmed. |
| Normalized size | Each model's largest measured dimension fitted to the same size; labelled "NOT to scale". | — |
| Alignment | Common baseline (y = 0) or centres. Applied on an outer group; the animator target stays at identity. | — |
| Views | Perspective, orthographic front / side / top; silhouette override (non-destructive, restored on toggle). | — |
| Measured bounds | Rest-pose X · Y(up) · Z extents in model units, proportions, triangles/meshes. `CONTEXT_*` authoring nodes are excluded and listed. | — |
| Named components | Verbatim authored GLB node names (and string `extras` such as `anim_hint`), read before render optimisation; click to outline bounds (live if the node survives optimisation, else rest pose). | Models with no authored names (e.g. 007, 010, 024, 031, 033, 043 and four variants) say so; loader placeholders like `mesh_3` are never shown. |
| Section planes | Geometry clipping at a fraction of each specimen's own bounds along X/Y/Z; cut faces are not capped and no interior anatomy is implied. | — |
| Synchronised playback | Behaviours both records list; one play/pause, speed, restart and normalised scrub drive both animators. | Per-specimen motion limitations from the rig capability report. |
| Motion trails | Up to 3 tracked authored nodes per specimen, 90-sample ring buffers. | No surviving named nodes → trails unavailable. |
| Specimen cards | "Canonical record" rows (registry) separated from "Measured model geometry" rows; derived metres only for confirmed scales and labelled model-dependent. | Listed per card. |
| Research plates | `Export plate` → PNG (2400 px wide) + `draxis-research-plate/1` JSON with cards and disclaimers. | — |

Budgets (`THEATER_BUDGET`): 2 specimens, pixel ratio ≤ 1.5, 150K triangles per specimen (flagged
above), 64 listed components, 48 trackable nodes, 3 trails × 90 samples.

Tests: `tests/anatomyTheater.test.ts` (Node). Browser check (needs a built `dist/`, a running
`npx vite preview --port 4179` and Playwright with Chromium): `npm run e2e:theater`.

## Validation & Rebuilding
- Regenerate registry: `node scripts/generate_draxis_registry.mjs`
- Build missing GLBs: `node scripts/build_draxis_library.mjs`
- Validate all 65 GLBs & regenerate `public/draxis/registry.json`, `validation-report.json`, and 4-view SVGs: `node scripts/validate_draxis_assets.mjs`
- Run unit tests & production build: `npm test && npm run build`
