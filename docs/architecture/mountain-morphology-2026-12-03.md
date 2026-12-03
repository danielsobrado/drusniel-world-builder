# Procedural Mountain Morphology System

Status: Foundation implemented (M0 CLI + 16 km alpine preset, M1, M2, M3–M5 baker, M7 cache, M8 shared near/far integration). M6 (vegetation/material consumption of curvature/drainage/talus), in-editor Mountain Lab UI, and M9–M11 hardware/PVS acceptance remain next.

## 1. Architecture overview

Rather than inflating noise amplitude on flat domes, mountain morphology is generated in a dedicated regional pass between Azgaar macro geography and local 2 m chunk detail:

```
Azgaar map (elevation, rivers, biomes, climate)
  -> Phase 1 geographic compression (config/world-scale.yaml: targetCellKm = 2.8)
  -> Geological profile classification & blending (config/mountain-profiles.yaml)
  -> Offline / worker RegionalMorphologyBaker (16 x 16 km @ 32 m ≈ 1 MB Float32)
       1. Multi-scale connected uplift (massifs -> primary ridges -> spurs -> ravines)
       2. Prescribed Azgaar river sinks & mountain pass corridors
       3. D8 drainage network & stream-power fluvial erosion
       4. Thermal talus erosion & scree deposition
       5. Derived slope, curvature, drainage, and talus fields
  -> RegionalMorphologyField (shared by sampleTerrainHeight & sampleMacroColumn)
  -> Existing 2 m chunk micro-detail, TrailGrading, and EnvironmentalField
```

## 2. Implemented modules

| Module | Responsibility |
| --- | --- |
| `config/mountain-profiles.yaml` | Six geological profiles (`alpine`, `ancient`, `forested`, `desert`, `glaciated`, `volcanic`) + regional cache defaults |
| `src/editor/world/mountains/MountainProfiles.js` | Validation, smooth profile blending across geological transitions, and Azgaar climate/biome classification |
| `src/editor/world/mountains/DrainageNetwork.js` | D8 steepest-descent drainage extraction, stream-power fluvial erosion (with U-valley & strata terracing), thermal talus erosion, slope & curvature |
| `src/editor/world/mountains/RegionalMorphologyBaker.js` | End-to-end deterministic regional morphology baker (16 x 16 km @ 32 m in ~0.85 s, ~1 MB Float32 elevation) |
| `src/editor/world/mountains/RegionalMorphologyField.js` | Zero-allocation bilinear regional cache with smooth outer edge feathering |
| `src/editor/world/AzgaarMacroWorldGenerator.js` | Unified `sampleSharedMacroHeight()` shared between `sampleTerrainHeight()` and `sampleMacroColumn()` so near and far silhouettes match |
| `src/editor/world/mountains/AlpineRegionLabPreset.js` | 16 x 16 km experimental alpine region preset (interconnected peaks, main river valley, pass, fixed viewpoints) |
| `scripts/mountain-lab-bake.mjs` | CLI harness to bake all 6 profiles, output metrics JSON, and render NW-lit PGM hillshades under `tmp/mountain-lab/` |
| `src/editor/world/mountains/AzgaarConstrainedMorphology.js` | Extracts Layer 1 Azgaar constraints (coast/lakes, downhill rivers, settlement pads, road passes) and computes deterministic cache keys |

## 3. Phase status (M0–M11)

Azgaar remains the canonical geographical source of truth; procedural morphology enriches imported geography within explicit constraints rather than replacing it:

1. **Layer 1 — Canonical geography**: immutable Azgaar source map, coastlines, lakes, rivers, settlements, roads, biomes, and political regions.
2. **Layer 2 — Deterministic morphology**: mountains, valleys, stream-power erosion, thermal talus, passes, and foothills (`AzgaarConstrainedMorphology.js` + `RegionalMorphologyBaker.js`).
3. **Layer 3 — Procedural scenery**: trees, rocks, grass, cliffs, snow, and surface materials derived from Layers 1 & 2.
4. **Layer 4 — Authored modifications**: player constructions, editor changes, walls, and custom terrain edits.

### Geographical constraints enforced in Layer 2
- **Settlements**: roughness is dampened and buildable pads are preserved around 100% of imported settlements (`settlements` pin + blend apron).
- **Rivers**: major Azgaar river polylines are preserved as valleys with monotonically non-increasing (downhill) bed elevations.
- **Coastlines & lakes**: water cells (`isWater`) receive zero uplift and stay pinned to canonical sea/lake levels.
- **Roads & passes**: Azgaar routes lower mountain saddles along pass corridors for traversable gradients.
- **Cache as optimization only**: `computeMorphologyCacheKey()` keys every baked tile by map content hash, world seed, scale configuration, morphology configuration, and `MORPHOLOGY_GENERATOR_VERSION`. Deleting the cache regenerates bit-identical terrain.

### Automated acceptance suite
Enforced by `test/azgaar-morphology-acceptance.test.js`:
- Deterministic regeneration & cache deletion (`hashFloat32Field`)
- Chunk load-order independence & zero chunk-boundary seams
- 100% settlement identity & buildable-pad preservation
- Downhill river drainage & road connectivity
- Near (`sampleTerrainHeight`) / far (`sampleMacroColumn`) silhouette consistency

| Phase | Deliverable | Status |
| --- | --- | --- |
| M0 | Mountain visual testing harness & 16 km alpine region | CLI & preset done; in-editor Mountain Lab UI pending |
| M1 | Geographic compression & Azgaar elevation conversion | Done (`e55e78fa`) |
| M2 | Geological regions & 6 YAML mountain profiles | Done |
| M3 | Connected mountain ranges & intermediate-scale relief | Done in `RegionalMorphologyBaker` |
| M4 | Drainage networks & stream-power valley erosion | Done in `DrainageNetwork.js` |
| M5 | Cliffs, talus, foothills & geological detail | Done (`thermalTalusSlope`, strata terraces, craters, `talus` field) |
| M6 | Altitude/slope/curvature/drainage vegetation & materials | Pending (wire `sampleRegionalMorphology()` into `EnvironmentalField`) |
| M7 | Regional morphology baking & caching | Core cache done; worker/IndexedDB persistence per Astalor region pending |
| M8 | Far terrain silhouette & LOD consistency | Shared `sampleSharedMacroHeight()` done |
| M9 | River, road, settlement & navigation validation | Pending full Astalor validation |
| M10 | Performance & visual acceptance (RTX 4080) | Pending long-run queue capture |
| M11 | Repeat terrain occlusion & PVS measurements | Deferred until M10 sign-off |


## Prepared-world integration

Selected regions can now be baked offline and saved as a new playable world document:

```sh
node scripts/prepare-azgaar-morphology.mjs "maps/Astalor Full 2026-07-23-20-37.json" tmp/astalor-mountains.json --region=0,0 --region=1,0
```

Use `--settlement=<Azgaar burg id>` to select the region containing a named settlement.
Region indices use the Azgaar cell axes, not signed scene Z. The output is a new
world save, not an Azgaar Full JSON export. Load it through the existing world
document loader. The tool refuses to overwrite an existing file or implicitly
migrate authored edits.

The preparation path uses a canonical SHA-256 world fingerprint, globally aligned
region cores with overlapping bake margins, portable lossless Float32 fields,
and a bounded decoded-region LRU. Prepared fields travel through the normal
terrain worker source. Settlement registry identity includes the baked terrain
identity, and the registry is rebuilt during preparation.

This is an opt-in prepared-world path, not yet automatic whole-map background
baking or IndexedDB tile streaming. The configured region count and decoded
residency limits bound the initial scope. Overlap blending reduces seams, but
cross-region watershed continuity and real-map road/river/settlement
playability still require validation. Existing unprepared worlds remain unchanged.

New tests exercise cache identity, overlap order, Float32 save/reload and
prepared main/terrain-worker sampling. Local Node, full game and RTX hardware
acceptance have not been run for this change.

### Mountain ecology integration

Prepared terrain now exposes its drainage, convexity, slope and talus signals through an opt-in climate scratch object. Chunk environmental fields and point-based forest habitat queries apply the same configurable moisture, soil loss and geology modifiers, fading with morphology coverage. Existing biome IDs, packed field layout and unprepared-world output remain unchanged. Fine terrain already supplies elevation lapse, local slope and solar exposure; this change adds broad-scale catchment and scree information without new shader variants. Explicit profile-specific treelines, alpine snowlines and far-canopy parity still need visual tuning and validation.

### Azgaar ridge skeleton (generator v3)

The constrained baker now extracts crest nodes and adjoining ridge links from a fixed world-space lattice of the imported elevation, mountainness and valley guidance. The same coordinates are evaluated for adjacent bakes with sufficient geometric margins. A bounded spatial index samples the strongest nearby link instead of summing all links. Uplift is applied before river, pass and settlement constraints and remains multiplied by the land/mountain mask. Lab-only explicit ridge spines are unchanged.

The extraction is a conservative height-field heuristic, not a plate-tectonic simulation or a globally solved watershed network. Configuration lives in `config/mountain-profiles.yaml`. Synthetic regressions cover overlapping bounds, ridge connectivity, and valley exclusion; Astalor-scale profile calibration is still required. Existing v2 prepared documents retain their stored elevation fields, while new bakes receive v3 identities.

### Canonical river network (generator v4)

All imported river polylines now participate in a single downhill bed constraint graph before region filtering. Exactly shared source vertices receive the same bed elevation, including confluences and cyclic input. Overlapping river channels select the lowest bed and valley influence is order-independent. Water and settlement pins cannot exchange thermal material or be incised by stream-power erosion; zero thermal strength is a true no-op.

This solves shared imported vertex constraints, not arbitrary geometric intersections or a continent-scale rainfall and watershed simulation. River point ordering is assumed to be source-to-mouth as before. The graph is rebuilt from canonical input for each region; future optimization may share it per preparation. Existing prepared saves keep their serialized elevation data. TODO: validate actual river junctions against the source map, connect non-coincident tributary endpoints using canonical river topology, and solve distributed catchment flow across the regional erosion grid.

### Opt-in import-worker preparation and persistent cache

Set `regionDefaults.prepareOnImport: true` in `config/mountain-profiles.yaml` to enable preparation for new browser imports. The canonical atlas ranks highland regions deterministically, with the initial count and minimum raw height configured in YAML. Explicit import callers can set `prepareMountainMorphology` and `morphologyRegionIndices` to override selection. The existing import worker completes preparation before publishing the world; no resident terrain is mutated. Without a worker, explicit preparation is refused rather than freezing the main thread.

A separate IndexedDB store holds checksummed encoded tiles keyed by their canonical SHA-256 generation identity. Cache reads validate identities, checksums and decoded fields; failure is treated as a miss. An atomic write prunes least-recently-accessed entries to the configured count (default 16). Cache failure does not prevent a valid fresh bake. Saved documents remain self-contained. This is preparation-time reuse, not lazy whole-continent runtime streaming. Default is disabled until native browser QA and real-map startup budgets are measured. TODO: add editor control and region progress, native IndexedDB regression and automatic connected-region selection based on travel routes.

### Prepared-world playability diagnostics

Use `?mountainMorphology=1` to opt into worker preparation for a fresh browser import, or `?mountainMorphology=0` for the legacy control. YAML still supplies the default. The imported world reports the number of prepared tiles; outside them the original generator remains active.

Run the offline audit against a prepared save using the production water-domain generator:

```sh
npm run qa:mountain:playability -- tmp/astalor-mountains.json tmp/mountain-playability-report.json --strict
``

The audit measures final sampled road grades, deep-water crossings, settlement identity and displacement, and uphill water-surface segments. It clips route and river segments against the union of prepared tiles and never compares across uncovered gaps. Its deterministic sample budget, wading and gradient limits are configured in `config/mountain-playability-qa.yaml`. A failure or incomplete report returns a nonzero exit status in strict mode. River samples owned by lakes or other water bodies are reported separately, since mouth transitions can be legitimate. This is a diagnostic of sampled terrain, not a pathfinding, bridge, or character-controller proof. Existing source-map issues are not automatically modified.

TODO: run the real Astalor audit, compare with the unprepared baseline, verify actual traversal and bridges, and perform hardware and visual acceptance before enabling automatic mountain preparation by default.

### Repeatable local acceptance commands

```sh
node scripts/prepare-azgaar-morphology.mjs "maps/Astalor Full 2026-07-23-20-37.json" tmp/astalor-mountains.json --auto
npm run qa:mountain:playability -- tmp/astalor-mountains.json tmp/mountain-playability-report.json --strict
# With the Vite dev server running:
npm run qa:mountain:cache -- --url http://localhost:5173
```

The browser runner uses a disposable Chromium context, actual IndexedDB and Web Crypto, reload, LRU eviction and corrupted-entry rejection. Dry river samples now fail the playability diagnostic instead of being silently counted as non-river water transitions. These commands are local acceptance tools, not evidence of successful Astalor or browser execution.

### Real-map browser import acceptance

With Vite running, execute `npm run qa:mountain:import -- --url http://localhost:5173`. The runner loads the frozen Astalor Full JSON by default (override via `--map`), imports an unprepared baseline, imports prepared mountains twice through the actual module worker, compares canonical geography and encoded tiles, checks compact terrain-worker-source parity, then saves and reloads the prepared document through browser persistence. It records preparation timings but does not impose a hardware budget or assert that the repeat used a cache hit. The resulting report is written to `tmp/mountain-import-browser-qa.json`. TODO: execute on the target browser and resolve any failing real-map assertions. Rendering screenshots, character traversal, full-continent hydrology and runtime streaming are separate acceptance gates.

### Shared macro catchments (generator v5)

A bounded full-map priority-flood drainage graph now derives a smooth upstream contributing-area prior from canonical elevations, map boundaries and lake/ocean outlets. Flat terrain and depressions receive acyclic outlet paths without altering the original map. A single immutable field is reused by all regional bakes on the same preparation generator. Regional stream-power erosion uses the prior as a bounded gain only on locally converging mountain channels; it does not add coarse catchment area to local rainfall counts. Configuration lives in `mountain-profiles.yaml`; zero gain disables the field. New bakes receive v5 cache identities; saved v1–v4 fields remain untouched.

This is globally consistent coarse hydrological guidance, not exact fine-grid discharge propagation between independently eroded regions. Actual regional seams, local pits and non-coincident river confluences still require real-map validation.

### Regional indexing and versioned edge blending

The runtime sampler now builds a sparse world-coordinate index lazily from canonically sorted tile bounds. Terrain queries examine only nearby candidates; additions invalidate the index. No decoded field or geometry is copied into the index. Legacy saves retain their original minimum-distance blending. New prepared saves record `blendMode: separable-v1`: independent smooth X/Z weights prevent excessive terrain contribution along an exterior edge where adjacent tiles overlap and produce a partition of unity at four-way junctions. Settlement registry identity includes the new mode. This is a runtime lookup improvement, not asynchronous on-demand tile streaming.

### Offline constraint sampling cost

Regional baking now builds bounded spatial buckets for river, road/pass and explicit ridge-spine segments. Each elevation sample evaluates only local candidate segments. Buckets preserve feature and segment order, nearest-point tie behaviour and the original influence radius, with a brute-force fallback when the index reference budget is exceeded. This is intended to reduce baking work without changing elevations or cache identities. Synthetic tests compare candidate results to full scans and verify long polyline locality. Full Astalor timing and bit-exact bake comparison still require local acceptance.
