# STARSILK: THE LIVING ALL — CARTOGRAPHER EDITION
## User Guide (Touch-First & Desktop)

### 1. The Threshold
Every launch opens The Threshold menu, and canonical simulation time stays at `t = 0` while it's open.
- **EXPLORE THE ALL / FALLENSTAR PRIME** enter the canonical campaign. **CONTINUE** resumes your last
  session. **CREATE A MAP** starts a new working map from a template. **MAP LIBRARY** opens a saved map.
- **SETTINGS** covers Rendering Quality, Interface Scale (including *Large Touch*), Animate Backdrop,
  Reduced Motion, Left-Handed Dock, Opt-In Audio and **Offline Expeditions** (see §7).
- **Menu** on the floating bar returns you here and saves a resumable session.

### 2. Pure Observation & the Floating Bar
- Workspaces open with **no interface** except one **Show HUD** button, top-right by default. Drag it
  anywhere; its position persists.
- **Show HUD** (or `H` / `B`) reveals the **floating bar**: `Play/Pause`, `Maps`, `Overview`,
  `Telemetry` (Fallenstar Prime only), `Studio`, `Tools`, `Fullscreen`, `Menu` and `Hide HUD`. Drag the
  bar by its `⋮⋮` grip. **Tools → Reset HUD Layout** restores the default positions.
- `Escape` closes any open tool and returns to the previous HUD state. `F` toggles fullscreen.
- On touch screens every HUD and Studio control is at least 44 × 44 px.

### 3. Touch, Pen & Gesture Rules
| Gesture | Result |
|---|---|
| One-finger drag | Orbit around the focus |
| Pinch | Zoom. Lifting one finger continues as a drag with no jump and no stray tap |
| Still tap on empty space | Clear selection and release camera focus |
| Still press ~0.5 s on a star | Opens the **Star Knife prompt** (never extracts by itself) |
| Pen drag with Stylus Annotate ON | Draws a pressure-shaded stroke on the map; the camera does not move |
| Palm/finger landing during a pen stroke | Ignored (palm rejection) |
| Tap with Crosshair Place ON | Sets the placement target |

Taps that end a drag, pinch, long-press or pen stroke are suppressed, so no ghost clicks.

### 4. Maps: Create, Open, Save, Fork, Export
- **Maps** on the floating bar opens the Map Library popover: open any saved map, **+ New** from a
  template, **Save**, **Save As** / **Fork** (needed to edit protected canon), **Export** / **Import**
  `.starsilk.json`.
- Saved maps persist in IndexedDB, with localStorage as a fallback.

### 5. Studio Workspaces
Open **Studio** from the floating bar. Four workspaces share the same map, selection and camera:
- **SURVEY**: Spatial Search, Cartographic Layers and layer presets, Measurement, **Stylus Annotate**,
  **+ Pin Note**, and the **Cartographer's Fieldbook** (save/restore viewpoint, lens, layers,
  annotations and measurements).
  - On phone-width screens, turning on **Stylus Annotate** collapses the Studio so the map is free to
    draw on. A **Pen: ON** button on the floating bar turns it off.
- **CONSTRUCT**: **Crosshair Place** (tap the map to aim, nudge `−X/+X/−Z/+Z` by the snap step, then
  **Confirm Place**), snap size, **Regenerate Unlocked**, and `starsilk-extension/1` imports.
- **INSPECT**: Historical cursor, comparison against another map, dependency impact preview.
- **PRODUCE**: Adaptive Render Governor (quality preset, **Auto-adapt**, live FPS / frame times / draw
  calls), Production capture, Spatial Interchange v1 and read-only Atlas export.

**6 Spatial Lenses** (`Geographic`, `Historical`, `Tactical`, `Infrastructure`, `Canon`,
`Production`) change what you see, never the underlying data.

### 6. Star Knife
- Open it by long-pressing a star, from the Studio, or with `Shift+X`.
- **PULL STAR SILK** collapses the star into a black hole. Confirmation is refused while a pinch, drag
  or gizmo drag is still in progress.
- Canon maps are protected. On working maps, **Restore Pre-Collapse Checkpoint** undoes a collapse.

### 7. Offline Expeditions
- After one online visit, the app and DRAXIS open without a network connection. On Android Chrome
  you can also **Install** it as a fullscreen app.
- Drakken models cache the first time you view them. To have all of them before going offline, use
  **Threshold → Settings → Offline Expeditions → Download Drakken archive** (about 25 MB). The status
  line shows how many are cached.
- Updates download in the background and apply the next time you open the app.

### 8. Rendering Quality
Battery Saver (1× pixels, no bloom, 30 FPS cap), Balanced (1.5×) and High Fidelity (2×). With
**Auto-adapt** on, quality drops automatically when frames stay slow and recovers toward, but never
above, the preset you picked. A toast tells you whenever it changes.
