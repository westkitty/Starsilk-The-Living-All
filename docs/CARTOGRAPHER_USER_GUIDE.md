# STARSILK: THE LIVING ALL — CARTOGRAPHER EDITION
## User Guide (Touch-First & Desktop)

### 1. Touch Navigation & Pure Observation
- **One-finger drag**: Orbit / pan around the active target.
- **Pinch**: Zoom smoothly toward or away from focus (releasing one finger transitions cleanly without camera jumps).
- **Pure Observation (`Pure View`)**: Hides all bars and panels for unobstructed exploration. Tap the bottom-right **`Controls`** pill at any time to restore the Map Bar and Command Dock without a keyboard.
- **Left-Handed Mode**: Tap **`Left-Hand`** on the bottom Command Dock to anchor primary controls to the left edge.

### 2. Map Creation, Saving & Working Copies
- Use the top-left **Map Bar** (`#wb-map-bar`) to **Open** any saved system, click **`+ New Map`** to create from a template, **`Save`** to persist edits, or **`Save As`** / **`Fork`** to branch a protected canonical system.
- The status pill (`CLEAN`, `DIRTY`, `SAVING`, `SAVED`, `FAILED`, `RECOVERY_REQUIRED`) reflects real persistence state across `localStorage` and IndexedDB.

### 3. Workspaces, Layers & Spatial Lenses
- **4 Workspaces** (`SURVEY`, `CONSTRUCT`, `INSPECT`, `PRODUCE`) share the same live map, selection, and camera pose.
- **6 Spatial Lenses** (`Geographic`, `Historical`, `Tactical`, `Infrastructure`, `Canon`, `Production`) adjust visible layers and representation without modifying underlying geometry or canon.
- **Cartographic Layers**: Toggle layer visibility and save named layer presets in the `SURVEY` workspace.

### 4. Precision Editing, Measurement & Stylus
- **Crosshair Placement**: Tap **`Crosshair`** in the dock to align the reticle, preview snapped coordinates, and tap **`Confirm Place`**.
- **Measurement & Stylus**: In `SURVEY`, measure distances (explicitly tagged `physical`, `compressed_visual`, or `schematic`), toggle **`Stylus Annotate`** for pen/touch notes, and pin spatial notes.
- **Selective Regeneration**: In `CONSTRUCT`, **`Regenerate Unlocked`** re-rolls unlocked bodies while preserving `locked: true` bodies and entities.

### 5. Historical Navigation, Fieldbook & Branches
- **Historical Cursor**: In `INSPECT`, scrub historical eras and compare against any saved system without mutating source data.
- **Cartographer's Fieldbook**: Save survey entries (viewpoint, lens, layers, annotations, measurements) in `SURVEY` and restore them later.
- **Living Map Fork**: Fork protected canon to experiment safely; automatic promotion to canon is disabled.

### 6. Export, Import & Recovery
- Use **`Export`** / **`Import`** on the Map Bar for `.starsilk.json` packages, or **`Export Interchange v1`** in `PRODUCE` for `starsilk-spatial-interchange/1` cross-project payloads.
- Oversized (>5 MB / >500 entities) or unsafe packages are rejected with clear diagnostics.
- If a Star Knife collapse occurs in a non-canon system, open the Star Knife prompt to **`Restore Pre-Collapse Checkpoint`**.
