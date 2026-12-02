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
7. **Asset Retrieval & Validation**: Download `.glb`, `.metadata.json`, `.effects.json`, `.png` snapshots, or import assets in external Three.js projects using `public/draxis/packages/loadDrakkenExample.mjs`.

## Validation & Rebuilding
- Regenerate registry: `node scripts/generate_draxis_registry.mjs`
- Build missing GLBs: `node scripts/build_draxis_library.mjs`
- Validate all 65 GLBs & regenerate `public/draxis/registry.json`, `validation-report.json`, and 4-view SVGs: `node scripts/validate_draxis_assets.mjs`
- Run unit tests & production build: `npm test && npm run build`
