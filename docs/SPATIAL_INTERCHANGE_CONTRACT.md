# STARSILK SPATIAL INTERCHANGE CONTRACT (`starsilk-spatial-interchange/1`)

Authoritative module: `src/cartographer/interchangeContract.ts`

## Schema Overview
```json
{
  "schema": "starsilk-spatial-interchange/1",
  "exportedAt": "2026-12-01T00:00:00.000Z",
  "sourceApp": "Starsilk: The Living All — Cartographer Edition",
  "canonStatus": "working",
  "system": { "schema": "starsilk-star-system/1", "...": "..." },
  "hierarchy": [{ "id": "ctx_the_all", "depth": "universe", "parentId": null }],
  "routes": [{ "id": "route_1", "fromSystemId": "...", "toSystemId": "...", "status": "confirmed" }],
  "fieldbookEntries": [],
  "productionRefs": [{ "id": "prod_1", "title": "...", "shotCount": 3 }]
}
```

## Compatibility & Canon Rules
1. Existing `starsilk-star-system/1`, `starsilk-scene-package/1`, `starsilk-location/1`, and `starsilk-production/1` remain fully supported.
2. Imported interchange payloads are validated via `validateAndImportSpatialInterchange()` and **always** enter as `isCanon: false` (`working`), preventing external packages from overwriting canonical baselines.
3. Consumer projects (e.g., Character Dossier, Palimpsest, Orbital Tomb, DRAXIS) should read `hierarchy` + `system` + `routes` without assuming implicit gate-adjacency routes.
