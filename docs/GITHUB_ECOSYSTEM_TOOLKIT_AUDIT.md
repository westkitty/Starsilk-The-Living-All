# Starsilk GitHub Ecosystem — Multi-System Toolkit Audit & Integration Plan

Survey of existing `westkitty` Starsilk repositories conducted to evolve **Starsilk: The Living All** into a unified multi-system planning and production toolkit.

## Inspected Repositories & Recommended Adoptions

### 1. `westkitty/Star_System_Planner`
- **What Exists**: TypeScript + Three.js tactile orbital workbench with **IndexedDB offline-first persistence** (`src/persistence/db.ts`), live **osculating orbital element aim-chips** (bound / escape / impact readouts while dragging), **freehand conic orbit drawing**, **Web Worker off-thread trajectory forecasting**, **30-path Sensitivity Cloud** for chaotic perturbations, and **timeline branch comparison / causal diffs**.
- **How to Implement in The Living All**:
  1. **Osculating Orbit Aim-Chip & Conic Dragging**: When moving a planet, moon, or station in Edit Mode, display a compact live orbital readout (apoapsis, periapsis, eccentricity, bound/impact warning) and allow committing directly to `CelestialBodyConfig.orbit`.
  2. **IndexedDB Multi-System Vault**: Upgrade `StarSystemStore` from `localStorage` (~5 MB cap) to IndexedDB so users can store dozens of large multi-system productions with embedded `.glb` assets without quota limits.
  3. **Timeline Forking & Causal Diff**: Reuse our `preCollapseSnapshot` pattern to fork experimental branches (e.g., *Intact vs. Star Knife Collapse vs. Blood Ring*) and compare entity survival counts.

### 2. `westkitty/Starsilk_Map_of_the_All`
- **What Exists**: Standalone Three.js 4X-inspired galaxy-to-system Atlas (`atlas-engine.js`, `deletion-engine.js`, `canon-registry.js`) with **continuous zoom** and **destruction propagation** across linked star systems.
- **How to Implement in The Living All**:
  1. **Multi-System Atlas View**: Add a `Galaxy / Sector Map` layer above `StarSystemDefinition` where each saved Star System is a selectable node linked by **Hookshot Zip Gate** edges.
  2. **Deletion Propagation (`deletion-engine.js` pattern)**: When Star Knife collapses a system into a Black Hole, mark its node as destroyed in the multi-system map and sever incoming Hookshot routes from neighboring systems.

### 3. `westkitty/STARSILK-_Unmaking`
- **What Exists**: Self-contained interactive cosmic destruction instrument featuring **drag-to-pull azure filament tension**, **procedural Web Audio synthesis** (stellar drone, rising filament tension, collapse transient, post-collapse silence), a **persistent Destruction Ledger & Autopsy**, and `prefers-reduced-motion` support.
- **How to Implement in The Living All**:
  1. **Interactive Filament Pull & Tension Ring**: Complement the 650ms long-press `PULL STAR SILK` prompt with an optional drag-to-pull tension ring on the azure barcode ribbon.
  2. **Procedural Web Audio Engine**: Opt-in (muted until user gesture) Web Audio synth for stellar hum, Zip Gate traversal resonance, and the Star Knife collapse transient -> void silence.
  3. **Destruction Ledger**: Surface exact counts of consumed planets, moons, ships, and Zip Gates after collapse.

### 4. `westkitty/Starsilk_Command`
- **What Exists**: Tactical star-system scenario engine with an **Immersive 3D Bridge View** (`src/bridge/`) and **8 hazard-stage lighting schematics** (orbital ring, defense annex, drowning world, glassfield, nebula, stellar collapse, containment lattice, convoy).
- **How to Implement in The Living All**:
  1. **Bridge Camera Mode**: Add a `Bridge / Interior` camera preset inside `CameraDirector` for station/flagship observation.
  2. **Hazard Lighting Presets**: Import the 8 hazard lighting moods into `renderProfiles.ts`.

### 5. `westkitty/The-Drakken-Terraforming-Laboratory` & `Palimpsest` / `Shardling_Gallery`
- **What Exists**: Deterministic spatial kernel (`spatialKernel.ts`) for crust stress, water conservation, and 7-stage mass ledger; plus `Shardling_Gallery` / `Palimpsest` reusable character rig packs.
- **How to Implement in The Living All**:
  1. **Multi-Asset Character Packs**: Extend `entityFactory.ts` to register `Shardling` rigs alongside the 65 DRAXIS Drakken models so populated locations can host both Drakken and Starsilk characters.
