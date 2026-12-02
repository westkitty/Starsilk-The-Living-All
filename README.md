# Starsilk: The Living All

A browser-native, touch-first spatial cartography workstation for the Starsilk universe
(Three.js + TypeScript + Vite, no other runtime dependencies). It contains:

- **Fallenstar Prime**: the protected canonical campaign. Fifteen Drakken strains invade the
  system and build the Blood Ring (C.R.O.W.N.) around Fallenstar Prime.
- **Worldbuilder / Cartographer Edition**: create, edit, fork and export your own star systems,
  with spatial lenses, a Fieldbook, historical scrubbing, pen annotation, precision placement,
  Zip Gates, the Star Knife and a Production Studio.
- **DRAXIS** (`draxis.html`): an anatomical archive and simulation lab for all 65 Drakken models.
- **The Threshold**: the main menu that every session starts from.

Live site (GitHub Pages, deployed from `main`): https://westkitty.github.io/Starsilk-The-Living-All/
(DRAXIS: `…/draxis.html`)

## Run, test, build

```bash
npm ci
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run preview
```

`npm run build` type-checks, bundles both pages into `dist/`, then runs
`scripts/sw/build_service_worker.mjs` to generate `dist/sw.js` (see Offline below).
The service worker only exists in production builds; `npm run dev` never registers one.

Deployment: every push to `main` runs `.github/workflows/deploy-pages.yml`
(`npm ci` → `npm test` → `npm run build` → GitHub Pages).

## Using it

- **Pure observation is the default.** Every workspace opens with no chrome except a single
  **Show HUD** button (top-right, draggable). `H`/`B` toggle the HUD, `Escape` dismisses tools,
  `F` toggles fullscreen.
- **The floating bar** (`#wb-floating-bar`) is the only ordinary HUD: Play/Pause, Maps, Overview,
  Telemetry (canon only), Studio, Tools, Fullscreen, Menu and Hide HUD. It's draggable. When the pen
  is on, it also shows a **Pen: ON** button that turns the pen off.
- **Transport:** the floating bar has Restart, Play/Pause and speed steps (0.25×–8×) for the canon
  campaign.
- **Navigation:** drag to orbit, right-drag/two fingers to pan, wheel/pinch zooms toward the cursor
  down to the surface; double-click (double-tap) a body or Drakken to fly to it and follow it,
  double-click empty space to release.
- **Touch:** one finger orbits, pinch zooms, a still tap selects or clears, and a still long-press
  (~0.5 s) on a star opens the Star Knife *prompt*. Extraction always needs the explicit **PULL STAR
  SILK** confirmation and is refused while any gesture is still in progress.
- **Pen (S Pen / Apple Pencil):** Studio → SURVEY → **Stylus Annotate: ON**. Pen strokes draw on the
  ecliptic plane with pressure shading, fingers keep panning, and a resting palm is ignored mid-stroke.
- **Precision placement:** Studio → CONSTRUCT → **Crosshair Place**. Tap the map to aim, nudge
  ±X/±Z by the snap step, then **Confirm Place**.

Full walkthrough: [`docs/CARTOGRAPHER_USER_GUIDE.md`](docs/CARTOGRAPHER_USER_GUIDE.md).

## Offline expeditions

After one online visit the app installs a service worker:

- The **app shell** (HTML, JS/CSS bundles, registry, icons, about 2.2 MB) is precached, so
  `index.html` and `draxis.html` open with no network.
- **Drakken models and previews** (130 files, about 25 MB) are cached the first time they're viewed.
  To get all of them in advance, open **Threshold → Settings → Offline Expeditions → Download Drakken
  archive**.
- Saved maps live in IndexedDB with a localStorage fallback, and the Fieldbook lives in localStorage.
- A new deploy downloads in the background and applies the next time the app is opened.
- The app is installable as a fullscreen PWA (`public/manifest.webmanifest`).

## Rendering quality

The Adaptive Render Governor (`src/cartographer/renderGovernor.ts`) samples real frame times every
frame and applies the preset you choose (Threshold Settings, or Studio → PRODUCE):

| Preset | Pixel-ratio cap | Bloom | Frame target |
|---|---|---|---|
| Battery Saver | 1.0 | off | 30 FPS (frame-limited) |
| Balanced | 1.5 | on | 60 FPS |
| High Fidelity | 2.0 | on | 60 FPS |

With **Auto-adapt** on (the default), quality steps down when the 95th-percentile frame time stays
above 1.6× budget for 3 seconds. It steps back up toward your chosen preset, never above it, after a
stable period that doubles each time an upgrade fails. WebGL context loss is caught and reported.

## Visual systems

All three viewers share one visual architecture in `src/visual/` (details and evidence in
[`docs/VISUAL_ARCHITECTURE.md`](docs/VISUAL_ARCHITECTURE.md)):

- **Starsilk**: braided azure barcode ribbons that drift lazily into the nearest star and are
  consumed at the photosphere (reference-matched). Starsilk is **born from death**: strands leave a
  world only as its people die (a trickle while they live, a surge while they are harvested, none
  once no one is left). Each strand rises from the very city that just went dark, and the star
  answers every strand it takes in with a flare and a ripple across the photosphere.
- **Shared light**: one stellar light rig (multi-star, analytic eclipses, local emitters,
  star-built reflections) and a four-family material standard; DRAXIS defaults to *In-situ*.
- **Atmospheres**: single scattering lit by the real stars; dark night limbs, backlit halos;
  Fallenstar Prime's sky converts and the donor gas giant thins as the campaign progresses.
- **Planetary memory**: seas recede, biospheres brown and fractures glow where Drakken work.
- **Events**: one timing table; light fronts reach near bodies before far ones; staged Star
  Knife collapse; band-limited camera shake that never drifts.
- **Flux Field**: stellar outflow, gravity wells, vortices, wind and event fronts move every
  particle and trailing body part coherently.
- **Particles**: deterministic GPU particles with a distinct grammar per effect kind; energy
  beams carry packets and light what they hit.
- **Landing**: working Drakken settle onto the worlds they change (Aerokarst wades into the donor
  giant's cloud deck), ride the body's rotation and hop between work sites; orbital strains stay aloft.
  On the ground they are sized by role (drones small, terraformers large, Gorevault a titan), cast a
  contact shadow, raise dust on touchdown and lift-off, and every work site keeps the mark of the
  strain that worked it.
- **Prime's cities**: real places drawn as night-side sprawl that go dark one by one as the harvest
  spreads from the Gorevault caldera; five shelters far from it never go dark (the ~0.5% who survive).
- **Worlds**: procedural, rig-lit surfaces for every other body (banded gas giants with storms,
  cratered rock with fractures, cracked ice); the donor's envelope tears as it is stripped.
- **Settlements taken out**: the Kessaly Reach colony moon and the Thessar outposts on the inner
  rocky world are destroyed outright by Nullthorn (lance, flash, firestorm, debris, a Starsilk burst).
  Kessaly Reach sees it coming: alarm lights sweep the colony and seven ships flee; the first three
  make it out.
- **Creatures**: one motion core (blending, size-aware cadence, banking, springs, contact IK);
  39 template Drakken rebuilt from their registry anatomy as unique skinned models.
- **Gravity and scale**: screen-space lensing, liner scale witnesses, orbital traffic, and a
  zodiacal dust plane.
- **Budgets**: load-time merging, screen-size LOD, asset gate and perf scenario
  (`npm run validate:budgets`, `npm run anatomy:check`, `npm run perf:canon`).

## Project layout

| Path | What lives there |
|---|---|
| `src/sim/` | Pure deterministic simulation (no DOM, no Three.js) |
| `src/visual/` | Shared visual architecture (light rig, materials, events, field, atmosphere, particles, memory, motion, lensing, budgets) |
| `src/scene/` | Canon Fallenstar Prime renderer, Drakken meshes and animators |
| `src/worldbuilder/` | Reusable star-system schema, store, scene, editor overlay |
| `src/cartographer/` | Cartographer Edition systems: touch engine, canvas input binding, governor, lenses, fieldbook, interface controller, Threshold |
| `src/livingAll/` | Starsilk ribbon, Zip Gates, Star Knife, production director, IndexedDB vault, offline support |
| `src/draxis/` | DRAXIS lab |
| `public/models/drakken/` | 65 validated `.glb` Drakken models |
| `scripts/` | DRAXIS registry/asset tooling, anatomy grammar, asset gate, perf scenario, service-worker generator |
| `tests/` | Vitest suites (`npm test`) |

## Canon and design rules

Read these before changing content or UI:

- [`docs/PROJECT_BIBLE.md`](docs/PROJECT_BIBLE.md): canonical laws, the 15-strain roster, architecture
  separation and the **Permanent Interface Invariant** (no competing persistent HUDs).
- [`docs/THE_LIVING_ALL_VISUAL_BIBLE.md`](docs/THE_LIVING_ALL_VISUAL_BIBLE.md): visual contracts for
  Starsilk, Zip Gates, Blood Rings, Drakken and spacecraft.
- [`docs/CARTOGRAPHER_REQUIREMENT_LEDGER.md`](docs/CARTOGRAPHER_REQUIREMENT_LEDGER.md): requirement
  status, evidence and the physical-device checklist (M01–M18).
- [`docs/EXTENSIBILITY_GUIDE.md`](docs/EXTENSIBILITY_GUIDE.md): how to add templates, planet types,
  Drakken, craft and `starsilk-extension/1` packages.
- [`docs/DRAXIS_GUIDE.md`](docs/DRAXIS_GUIDE.md): DRAXIS usage and asset validation.

## Status

Every requirement has been implemented and checked by automated tests plus emulated
phone (384×854) and tablet (1180×820) runs in Chromium. **Validation on physical devices is still
pending** (Galaxy Tab S9 Ultra with S Pen, Tab S6, S21+). See M01–M18 in the requirement ledger.
