# AAA Settlement Visual Quality Plan — Grounded Audit & Roadmap

**Date:** 2026-12-03  
**Baseline commit:** `f41b5daa` (`main`)  
**Target art direction:** Grounded medieval environmental realism (Kingdom Come: Deliverance II lighting/materials/street life), procedural architectural charm and vegetation integration (Tiny Glade), environmental storytelling (The Witcher 3), and natural terrain/atmospheric transitions (Red Dead Redemption 2), while preserving canonical Azgaar world generation and `docs/look-bible-2026-12-02.md` cohesion.

---

## 1. Main-Branch Audit (`f41b5daa`)

Before building new systems, every roadmap area was verified against `main`:

| Area | Already Exists on `main` | Misconfiguration / Root Cause | Needs Building |
| :--- | :--- | :--- | :--- |
| **P0 — Visual Quality Lab** | `scripts/run-environment-look-qa.mjs`, `WorldVisualQa` (`window.__worldVisualQa`), `WorldVisualDiagnostics` (`D00`–`D27`: albedo, normals, roughness, metalness, contact-ao, direct/indirect lighting, emissive, shadow, LOD, wetness, moss, material-family), `WorldVisualResources`, `Material Lab`. | Missing per-material AO (`aoMap`), shadow cascade visualization, and texture mipmap/texel-density diagnostics. No dedicated 8-pose settlement benchmark combining visual shots with GPU frame time, shader compile time, draw calls, geometry counts, and tracked GPU memory. | **Golden Street Visual Lab** (`scripts/run-settlement-visual-lab.mjs` + `SettlementVisualLabPoses.js`) + diagnostic modes `D28` (`material-ao`), `D29` (`shadow-cascades`), `D30` (`mipmaps`). |
| **P1 — Lighting, Shadows & AO** | 2-cascade CSM (`src/render/shadows/CascadedSunShadows.js`), GTAO (`src/render/postprocessing/nodes/AmbientOcclusionNode.js` and `contactOcclusion` in volumetric pass), baked ground-shade rings (`SettlementPavingMaterial.js`), HDR sky/ground-bounce coupling. | **Primary flat-lighting causes:** (1) `shadowIntensity: 0.45` in `editor.config.yaml` (lowered in `dfac4bb0` for forest canopy floors, weakening urban shadow contrast globally); (2) unshadowed emissive fill (`BUILDING_FILL = 2.2`, `BUILDING_BOUNCE = 2.6`, `PAVING_FILL = 1.35`) in `src/editor/stylized/forest/foliageLight.js` added directly to `emissiveNode`, washing out eaves, door recesses, and foundations. | Decouple urban shadow/fill contrast from forest canopy floor shade; tune street-scale GTAO + contact shadows; precompute local architectural AO (eaves, recesses, foundations) and evaluate regional irradiance probes. |
| **P2 — PBR Materials & Weathering** | 1K CC0 PBR sets (`albedo`, `normal`, `arm`), `townGrade.js`, `townWeathering.js` (moss, rain streaks, drips, cracks, limewash, damp foot, dust), `townWetness.js`, `MossCoat`, `detailPbrMaps.js`, `specularAntialiasing.js`. | Emissive fill masks roughness/specular separation; `RELIEF` (`0.95–1.05`) and `JOINT_DARKENING` (`0.92`) in `townGrade.js` were muted for painterly rock parity. | Audit stone/timber/slate/terracotta roughness and normal response under calibrated P1 lighting; make weathering follow orientation, shade, and moisture rules. |
| **P3 — Roads & Terrain Integration** | Layered draped paving (`earth`, `cobble`, `flagstone`, `shade`) in `SettlementPavingGeometry.js`, dual-sample untiling + `treadPaving` grime, country-road wheel ruts, ragged stone-by-stone borders, WSC foundation soil contact (`townGroundContact.js`). | Flat-draped roads without cross-sectional crown/curbs/gutters; building pads on slopes leave exposed triangular terrain embankments beside houses. | Slope-adaptive foundations (retaining walls, stepped stone plinths, entry stairs, terraces); road crown, curbs, drainage gutters, and rain-puddle rut integration. |
| **P4 — Architectural Grammar** | Deterministic `SettlementPlanner`, pooled workshop variants, `SettlementDrawGroups` (`drawIndirect`), recent forged-iron/canvas/glass PBR & Nordic trim pass (`d9606866`, `c17c2ddf`). | Pooled variants still share narrow silhouettes and roof/facade proportions along main streets. | Deterministic architectural grammar (wealth/trade-driven foundations, dormers, porches, awnings, extensions, varied chimneys and roof heights) inside the semantic workshop framework. |
| **P5 — Urban Morphology** | `SettlementSignature` grammars (radial/grid/linear), street hierarchy, districts, primary/secondary squares (`docs/settlement-rendering-2026-12-02.md`). | Straight main streets align buildings into overly uniform corridors with near-identical setbacks. | Terrain-following local curvature, varied setbacks, courtyards/alleys, and intersection focal points while preserving canonical Azgaar anchors. |
| **P6 — Street Storytelling** | Scene-based gate props (`gate_checkpoint`, `merchant_stop`), hanging signs/awnings, loose stones, up to 14 residents, chimney smoke, dusk glow. | Scene-based props concentrate at gates/squares, leaving street corridors sparse. | Context-aware street-front vignette scenes per building trade, district, wealth, and climate — GPU-instanced and distance-culled. |
| **P7 — Settlement Vegetation** | Wall/keep ivy patches, shared meadow/understory/tree renderers. | Road clearance keeps grass/weeds away from curbs and building foundations. | Settlement-aware vegetation placement (foundation weeds, gutter/curb grass tufts, courtyard trees, planters) reusing existing vegetation renderers. |
| **P8 — Clouds & Atmosphere** | `StylizedSkyView.js` (`cloudFbmBands` + `cloudEdgeDetail`), `SunHazeFog`, `valleyFog`, `SettlementHaze`, full-deck self-shadow fade (`d74a4ea8`). | `cloudEdgeDetail` + `CLOUD_SELF_SHADOW = 0.85` driven from the same high-frequency `cloudNoise` field creates streaky/crumpled patterns; `volumetric.fogDensity: 0.012` + `SettlementHaze` washes out distant street depth. | Audit cloud noise/edge-detail sampling and self-shadowing; separate near-street haze from long-range aerial perspective. |
| **P9 — Post-Processing & Polish** | AgX tone mapping, TRAA, Bloom, ContrastSharpen, CinematicDof, `cinematicFinish`. | Walking view routes through `cinematicFinish` (god-rays pipeline) rather than the full `postProcessing` graph, splitting AO and grading controls. | Unify/audit the active walking post-process path; calibrate AgX exposure and restrained climate/weather grading only after P1–P8. |

---

## 2. Phase 0 — Golden Street Visual Quality Laboratory

### Deterministic Test Scenes (Plan-Derived on Astalor Burg 18 — Cyvazin)
All 8 poses are derived deterministically from the settlement's `SettlementPlanner` plan (`streets`, `squares`, `buildings`, `approaches`) so world-scale adjustments never break camera coordinates:

1. `main-street` — Golden Street: along the primary main street facing town center.
2. `narrow-alley` — Residential lane / secondary street facing down the corridor.
3. `market-square` — Edge of the primary square looking across the market space.
4. `settlement-entrance` — Outside a wall gatehouse looking in along the gate approach.
5. `hillside-settlement` — Steepest-grade building cluster / street embankment within the settlement.
6. `facade-closeup` — 3.5 m in front of a main-street building facade showing stone, timber, openings, and ground contact.
7. `rooftop-view` — Elevated fly pose (~20 m above town center) overlooking roofscape and street morphology.
8. `settlement-approach` — ~85 m outside along the main approach road facing the gate and skyline.

### Lighting & Weather Conditions
Each scene supports six deterministic presets:
- `morning` (`hour: 7`, `weather: 'off'`)
- `midday` (`hour: 12`, `weather: 'off'`)
- `sunset` (`hour: 18.6`, `weather: 'off'`)
- `night` (`hour: 21`, `weather: 'off'`)
- `overcast` (`hour: 12`, `weather: 'overcast'`)
- `rainy` (`hour: 12`, `weather: 'rain'`)

### Diagnostic Rendering Modes (`WorldVisualDiagnostics`)
Reuses `D00`–`D27` and adds:
- `D28` (`material-ao`) — Per-material baked AO (`aoMap.r` weighted by `aoMapIntensity`, white when absent).
- `D29` (`shadow-cascades`) — View-depth visualization of CSM cascade coverage (Cascade 0 near = green, Cascade 1 far = yellow, out of shadow range = red).
- `D30` (`mipmaps`) — Estimated texture mip level / texel density via screen-space UV derivatives (blue = oversampled, green = 1:1, yellow/red = higher mip levels).

Standard settlement diagnostic pass captures: `D00` (final), `D01` (albedo), `D05` (normals), `D06` (roughness), `D28` (material-ao), `D08` (contact-ao), `D16` (direct-lighting), `D17` (indirect-lighting), `D18` (emissive), `D19` (shadow), `D29` (shadow-cascades), `D30` (mipmaps), `D20` (lod).

### Per-Shot Telemetry
Every capture writes a machine-readable JSON record containing:
- Exact resolved canonical pose, yaw, pitch, FOV, seed/world/burg metadata, and source commit hash.
- Frame timing (`avgFrameMs`, `p95FrameMs`, `gpuFrameMs` when timestamp queries are available).
- Shader compilation telemetry (`compileMs` / startup & mode-switch compile stats).
- Renderer stats (`calls`, `triangles`, `geometries`, `textures`) and `trackedWorldResources` byte accounting (`geometryBytes`, `textureBytes`, `total`).
- Look metrics (`lookMetrics`) and contact sheets (`contact-sheet.jpg`).

---

## 3. Roadmap & Acceptance Targets

- **P0:** Deterministic Golden Street visual benchmark + diagnostic views (`D28`–`D30`) + telemetry.
- **P1:** Lighting, shadows, and ambient occlusion (decouple urban `shadowIntensity` & rein in `buildingShadeEmission`).
- **P2:** PBR material audit & environmental-rule weathering.
- **P3:** Roads (crown, curbs, gutters, puddles) and slope-adaptive building foundations/retaining walls/stairs.
- **P4:** Deterministic architectural grammar within the semantic workshop framework.
- **P5:** Settlement morphology & organic street composition.
- **P6:** Context-aware street storytelling vignettes (GPU-instanced, distance-culled).
- **P7:** Settlement vegetation integration reusing existing vegetation renderers.
- **P8:** Cloud morphology & atmospheric depth separation.
- **P9:** Post-processing calibration & walking-pipeline unification.
- **P10:** Full-world performance & visual acceptance (RTX 4080 target: 2560×1440 ≥ 60 FPS, GPU ≤ 12 ms, frame p95 ≤ 16.7 ms, p99 ≤ 25 ms, cold startup ≤ 20 s, warm ≤ 5 s, GPU memory ≤ 12 GB, no LOD popping or exploration shader stalls).

**Acceptance Rule:** Every phase from P1 onward must produce reproducible before-and-after comparisons from the Golden Street Visual Lab using identical camera poses, seeds, and lighting conditions, alongside `npm run qa:perf` validation per `docs/perf-qa.md`.
