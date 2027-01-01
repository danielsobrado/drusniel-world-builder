# Drusniel World Builder

A D&D-inspired RPG world builder, editor and simulation built with Three.js r188
and WebGPU. Azgaar Full JSON maps supply the geography, biomes, routes, settlements
and cultures for a deterministic, streamed campaign-scale world. Explore it in
player or fly mode, build settlements and interiors, and simulate the lives and
economies of their inhabitants.

## Project status and completion roadmap

The game is playable and under active development. **Implemented does not mean
enabled, and enabled does not mean accepted.** Many rendering and streaming
candidates are enabled in `main` for native evaluation; some are deliberately
disabled because their correctness, visual quality or performance gates failed.
Do not enable those merely to finish a checklist.

Start here:

| Reference | Purpose |
| --- | --- |
| [Project status](docs/status.md) | Single authoritative ledger: built, enabled, disabled, awaiting native acceptance, incomplete and known defects. |
| [Documentation index](docs/README.md) | Guides, plans, reports and QA evidence by subsystem. |
| [Native QA queue](docs/queue/long-run-queue-2027-01-01.md) | Numbered runs, test commands, comparison arms, acceptance criteria and recorded results. |
| [Performance QA guide](docs/guides/qa/perf-qa-2027-01-01.md) | How to produce reproducible native WebGPU evidence. |
| [World Simulator documentation](world-simulator/README.md) | Population, economy, NPC simulation, validation and game export. |

### Completing the remaining work

Use the status ledger for the latest decisions and the linked plans for implementation
details. The following is a recommended order of work, not a second status tracker.

| Priority | Workstream and reference |
| --- | --- |
| P0 | Fix known world/save, player entry, placement, asset and streaming defects; [known defects](docs/status.md#known-defects), [placement rules](docs/guides/settlements/placement-rules-2026-12-31.md). |
| P0 | Reduce cold loading, frame-time spikes, coast CPU cost and movement memory retention; [performance plan](docs/plans/performance/performance-plan-2026-12-25.md), [memory plan](docs/plans/memory-optimization/movement-memory-retention-plan-2026-12-02.md). |
| P1 | Close foliage quality and terrain/material integration; [close-foliage plan](docs/plans/vegetation/close-foliage-geometry-and-lighting-2026-12-19.md), [visual realism programme](docs/plans/visual-realism/00-start-2026-12-20.md). |
| P1 | Finish generic interior lighting, town craftsmanship and regional architecture; [interior tracker](docs/plans/interior-hybrid-gi/implementation-tracker-2026-12-19.md), [settlement visual-quality plan](docs/plans/settlements/aaa-settlement-visual-quality-plan-2026-12-03.md). |
| P1 | Finish the remaining LOD phases, weather/vegetation GPU work and full-world water acceptance; [LOD programme](docs/plans/lod-transitions/00-baseline-2026-12-22.md), [shared GPU environment TODO](docs/queue/shared-gpu-environment-acceptance-todo-2026-12-25.md), [ocean GPU TODO](docs/queue/ocean-gpu-acceptance-todo-2026-12-25.md). |
| P2 | Extend NPC and gameplay integration, finish construction and HUD plans, and replace duplicate building generators with the [Procedural House Lab](https://github.com/danielsobrado/drusniel-procedural-houses) library; see the [in-progress section](docs/status.md#in-progress). |

For each feature, distinguish implementation, default activation, automated test
execution, native visual/performance acceptance and the final keep/disable decision.
Record the exact revision, adapter, settings, matched control/candidate results and
remaining gaps. Update the appropriate row in `docs/status.md` in the same commit
as the work. Long GPU runs and headed captures require explicit approval under the
queue rules. CPU tests or software-rendered captures are not a substitute for
native acceptance.

## World editor

The editor now runs on an effectively unbounded logical world rather than one fixed tile array.

- Global signed cell and chunk coordinates.
- `64 × 64` terrain pages with `65 × 65` canonical shared height samples.
- Deterministic procedural terrain outside modified or imported regions.
- Predictive camera and player-driven terrain prefetch.
- Separate load and unload radii to prevent border thrashing.
- A fixed reusable WebGPU terrain-slot pool.
- Bounded CPU chunk caching with deterministic eviction.
- Background chunk generation in a module worker.
- Floating-origin rebasing for long-distance precision.
- Sparse terrain, height, object, campaign, and voxel persistence.
- Portable compressed Azgaar world-guidance atlas persistence.
- Local-first chunk content with optional URL fallback.
- Dense binary encoding for fully modified or imported chunks.
- IndexedDB browser saves (localStorage is still read as a fallback for older browser saves).
- Native saves use infinite-world document version 6 only.
- Azgaar Fantasy Map Generator Full JSON import into the infinite streamed world.
- Camera-driven GPU marching-cubes voxel streaming with no geometry readbacks.
- Selectable Edit / Orbit, first-person Player, and free-flight camera modes.
- Terrain painting, raise, lower, and smooth brushes.
- Slope-aware building placement with foundations.
- Instanced settlement rendering from procedurally textured models.
- Rolling average FPS in the title area.

Run it with:

```bash
npm install
npm run verify
npm run dev
```

### Getting the 3D models

The runtime models (`public/assets/**/*.glb`) and their sources are git-ignored, so a fresh
clone has almost none of them. The editor still opens, but walk mode stops at "Entering the
world" naming the first missing model, and trees, rocks, grass and plants are absent. On a new
machine, fill them in this order:

1. **Copy from a machine that has them** (fastest, and the only way for licensed packs):
   `public/assets/`, `assets/runtime-sources/`, `assets/extracted/` and `assets/source-cache/`.
2. **Rebuild everything locally from downloadable and repo-local sources** (Poly Haven scans are CC0;
   the scan and tree builds need Blender 5 on `PATH` or in `BLENDER_EXECUTABLE`, and the Draco-encoded
   donor models in `public/assets/gods-end/Assets/` need `npm install --no-save draco3dgltf`):

   ```bash
   npm run fetch:understory-sources   # ferns, flowers, logs, shrubs (~240 MiB)
   npm run build:understory-scans
   npm run fetch:tree-sources         # needle, leaf and bark scans for the tree builders
   blender -b --factory-startup --python tools/blender/boreal_trees/build_boreal_trees.py -- --no-render
   # the same for rainforest_trees, savanna_trees and swamp_trees
   npm run prepare:local-assets       # donor rocks, alpine trees, tropical kit, characters, pebbles, fallback flora/birds, and gltfpack publish
   ```

   `npm run prepare:local-assets` reuses the repo's own `public/assets/gods-end/Assets/` donors
   (rocks, alpine `tree10`/`tree11`, tropical kit, and all 8 rigged characters), generates
   deterministic repo-local fallback GLBs for the 22 Sketchfab grass/weed/aquatic plants and 2
   rigged birds (`scripts/build-fallback-assets.mjs`, skipping any file that already exists), and
   runs `optimize:runtime-assets -- --available-only` without modifying tracked manifests. That
   populates all **128 of 128** runtime GLBs so the game runs with zero missing models.
3. **Licensed Sketchfab packs (optional when replacing fallbacks).** The Sketchfab scenes behind the
   original extracted grass, weeds, lotus and bird packs are listed with their source URLs in
   `assets/extracted/*manifest.json`. Download them into the listed `input` paths and run
   `npm run extract:authored-assets` / `npm run prepare:wildlife-assets` to replace the fallbacks.

`npm run validate:assets` reports what is still missing.

Three.js is pinned to r188 (0.188.0). World generation, streaming, player movement, rendering, terrain limits, and editor settings are in `editor.config.yaml`. Object definitions are in `config/objects.yaml`.

## Infinite terrain streaming

The logical world is divided into fixed pages:

```text
unbounded world cells
  → 64 × 64 terrain chunks
  → 65 × 65 shared height samples
  → bounded CPU cache
  → fixed GPU terrain slots
```

Only pages around the active Edit, Player, or Fly camera are resident. The streamer also predicts the camera position from its velocity and starts loading forward pages before the current chunk border is crossed.

The default terrain settings are:

```yaml
world:
  chunkSize: 64
  loadRadius: 2
  unloadRadius: 3
  prefetchSeconds: 1.5
  maxResidentChunks: 49
  maxCpuChunks: 81
  floatingOriginThreshold: 4096
```

Clean pages regenerate from the world seed and canonical global coordinates. Only changed cells, changed heights, placed objects, campaign metadata, and voxel stamps are saved.

Neighboring chunks cannot split at their boundaries because both sides request the same global height samples. Shared edge edits update all resident pages that reference those samples.

### World Partition and level of detail

World Partition, predictive residency and HLOD are enabled in `editor.config.yaml`.
The regional, settlement, construction, geology and canopy paths simplify far-away
scenery. Continuous LOD transitions are enabled after the Phase 1 native A/B;
ground-detail visibility and pixel-error-based mesh simplification are also enabled.
Their remaining work and exceptions are tracked in [project status](docs/status.md).
In particular, the published HLOD handoff and horizon occlusion are not default
paths; consult the current configuration and reported evidence before revisiting them.

## Save format

Native document version 6 stores:

- Generator seed and version.
- Optional Azgaar macro base terrain, climate/hydrology guidance, physical scale,
  rectangular bounds, and rivers.
- Chunk and tile dimensions.
- Modified terrain chunks only; clean generated chunks are reproducible and omitted.
- Placed objects.
- Sparse voxel stamps.
- Imported campaign metadata.

Sparse chunks use index/value pairs. Dense imported or heavily modified chunks use base64 little-endian binary payloads with explicit empty sentinels.

Browser saves use IndexedDB. Native documents must be version 6 (infinite world). Older dense map formats (versions 1–5) are no longer loadable — re-export from a current session or import Azgaar Full JSON.

## Azgaar import

Use **Import** and select an Azgaar **Full JSON** export. The import dialog shows
the source scale, automatically preserves the source aspect ratio, and allows
the physical world width to be overridden.

The conversion runs in a worker and writes a **version 6 infinite-world
document** containing a compressed `azgaar-macro-v2` guidance atlas. The default
atlas long edge is
`import.azgaarAtlasLongEdge: 2000`; the shorter edge follows the Azgaar map
aspect ratio. Atlas pixels describe continent-scale geography rather than
literal playable cells. Imports are capped at four million atlas cells to keep
worker memory bounded when configuration or save data is malformed.

The chunk worker converts canonical world coordinates into atlas coordinates
and generates detailed `64 × 64` terrain pages only as the camera or player
approaches them. Generated clean pages are evicted and regenerated
deterministically. Only edits remain as sparse overrides, so memory and save
growth are not proportional to the physical world area.

Azgaar biome IDs are the canonical terrain IDs. All 13 standard biomes remain
distinct, including savanna versus grassland, every forest type, cold desert,
tundra, glacier, and wetland. Exported biome colors are retained. Maps with
additional biome definitions receive deterministic terrain IDs in the reserved
`32–254` range. Names, colors, habitability, movement cost, and relief-icon
metadata travel with the world document.

The macro source imports:

- Interpolated elevation with deterministic local relief.
- All 13 standard Azgaar biomes plus map-defined custom biomes.
- River centerlines used to generate local water channels.
- Temperature, precipitation, Azgaar's water-distance field, feature IDs, river
  IDs/flux/confluence, population, settlement score, and harbor/haven data.
- Deterministic coast and river distances plus normalized moisture, wetness,
  continentalness, mountain, ruggedness, valley, snow, forest, agriculture, and
  harbor-potential fields.
- Continuous biome-weight queries for physical terrain and rendering while the
  canonical Azgaar biome ID remains discrete for simulation.
- Source map information.
- States and provinces.
- Cultures and religions.
- Burgs.
- Rivers and routes.
- Markers, zones, and notes.

Political, settlement, route, marker, and note records are preserved as
campaign metadata. Full JSON imports also retain a compact copy of Azgaar's
cell and vertex geometry for the native vector world map. Heraldry and the
complete set of Azgaar editor-only visual layers are not rendered.

The imported rectangle is centered on the world origin. Terrain beyond its
bounds transitions into deep ocean over
`import.azgaarOceanTransitionKilometers`. Direct Azgaar `.map` files are not
supported; export Full JSON from Azgaar first.

### Distant-terrain backdrop

Streamed chunks only cover a small radius around the camera, so far geography
would otherwise read as empty sky. For imported Azgaar worlds, a coarse backdrop
mesh sampled from the in-memory macro atlas fills the horizon with continents and
mountains. It follows the floating origin. Changes to the origin, world or
forest field schedule a sliced rebuild independent of chunk residency.
The sky sphere, fog, and camera far plane scale to `world.farTerrain.radiusMeters`.

```yaml
world:
  farTerrain:
    enabled: true
    radiusMeters: 60000   # how far the backdrop reaches
    radialResolution: 160
    angularResolution: 256
    heightBias: 15        # sink below detailed terrain to avoid z-fighting
```

Set `enabled: false` to restore the near-only view (and the original fog). The
backdrop only appears once an Azgaar world is imported; procedural worlds keep
the near-only streamed terrain.

#### Far vistas

Far vistas are enabled by default (`world.farTerrain.vista.enabled: true`
in `editor.config.yaml`). Use `?vista=1` for the candidate or `?vista=0`
for the control on an Azgaar import. Native visual and performance acceptance
is tracked in the [QA queue](docs/queue/long-run-queue-2027-01-01.md)
(items 63 and 64); being enabled does not mean the feature is fully accepted.

- The regional mesh blends into a simpler Lambert surface across the last
  4 km before the 15 km split. The outer mesh shares the seam and the sky's
  fog, sun, snow and ice response. Macro normals and baked slope and cavity
  shading replace the triplanar rock samples. Valley haze separates ranges.
- Twelve outer sectors have independent frustum bounds. High angular relief
  gets a shared midpoint on the affected edges. A rebuild publishes indices,
  bounds and vertices together. The readiness report includes the published
  sector, triangle and extra vertex counts. Cube capture exclusion depends
  on the renderer's existing `renderLayerIsolation` switch.
- Land touching a map edge continues visually according to that edge's
  biome, elevation, moisture, temperature and seed. The continuation fades
  back into the sea by 60 km beyond the edge. Rivers, lakes and sea edges
  get no extension. Ilondar has ocean borders, so use a land-edge import to
  check the continuation. Dune fields can also appear within dry biomes.
- Decorative relief fades out between 8.5 and 2.5 km from the camera.
  All positions are in world metres after geographic compression. The
  candidate skips trail, settlement and detailed water sampling. No save,
  collision, navigation, map boundary or gameplay height changes.

Run `node --test test/vista-terrain.test.js` for the CPU and shader checks.
Use `--vista 0` and `--vista 1` in the same perf harness scenario for A/B.

### Mountain relief

Azgaar worlds are often thousands of kilometers wide, which compresses real
mountain ranges into imperceptible bumps. Two import settings rescale imported
land elevation into dramatic, walkable mountains without shrinking the world or
altering coastlines:

- `import.azgaarVerticalExaggeration` multiplies land height (default `1`; at
  `48`, Ilondar's peaks reach roughly 2 km).
- `import.azgaarReliefExponent` (default `1`) concentrates height into peaks
  when greater than `1`, so plains stay flat while summits tower.

Both default to `1` (no rescale) and are baked into the version 6 document at
import time, so streamed terrain reproduces the same relief deterministically.
High-frequency ruggedness scales with elevation, keeping peaks jagged and
lowlands smooth. Manual terrain sculpting still clamps to `terrain.maxHeight`,
so raising already-exaggerated mountains by hand is limited.

### Vector world map

Press **M** after importing an Azgaar Full JSON map to open the campaign-scale
world map. It uses the original Azgaar polygons rather than enlarging the macro
terrain atlas, so coastlines, regions, routes, settlements, and labels remain
sharp while zooming.

The map provides Political, Provinces, Cultures, Religions, Biomes, Heightmap,
and Physical views. Borders, routes, rivers, burgs, labels, and markers can be
toggled independently. Drag to pan, use the wheel or toolbar to zoom, hover for
cell details, and click a location to move the player there.

Worlds imported before vector cartography was added still use the legacy raster
preview. Re-import their original Full JSON once to add the detailed map data.

## World content providers

Terrain is deterministic and does not need to be downloaded or cached on disk.
Authored settlements, encounters, and other chunk content use a local-first
provider chain:

1. IndexedDB content for offline use.
2. An optional URL provider configured with `world.contentBaseUrl`.
3. Deterministic generation when no authored content exists.

Remote results are cached locally. Network failures fall back to local or empty
content without affecting terrain streaming.

## Camera modes

### Edit / Orbit

- Middle mouse or Space + drag pans.
- Right mouse drag rotates.
- Mouse wheel zooms.
- Terrain, object, selection, and voxel tools remain active.

### Player

- Click the viewport to capture the mouse.
- `W`, `A`, `S`, `D` move.
- `Shift` runs.
- `Space` jumps.
- Mouse movement looks around.
- `Esc` releases the mouse.
- `V` swings the camera out to third person and back.
- Select **Edit / Orbit** to return to editing.

Player grounding uses the authoritative CPU heightfield and therefore remains readback-free. GPU-only caves, overhangs, and added voxel surfaces do not yet provide player collision.

### Free flight

Click **Fly** or press `F` to explore with a separate camera. Click the viewport
to capture the mouse, use `W`, `A`, `S`, `D` to move, `Space` to rise, `Ctrl` to
descend, and `Shift` to move faster. `F` or `Esc` returns to the previous mode
and preserves the player's position and paused state. Flight uses keyboard and
mouse controls; its speed and sensitivity are in `config/exploration.yaml`.

The rendering and navigation ports, compressed tree atlas pipeline, and browser
checks are documented in [Gods' End rendering and navigation migration](docs/reports/migrations/gods-end-rendering-navigation-migration-2026-10-05.md).

The player walks as Drusniel, a rigged dark elf, by default. The **Hero** picker in the top bar swaps live between eight authored characters and the procedural drow. The choice is remembered per browser, `?hero=<id>` overrides it, and `character.hero` in `editor.config.yaml` sets the default. A soft contact shadow grounds the hero, footfalls play surface-aware steps, and tree canopy dithers open around the hero in third person. Movement stays owned by the player controller. The walk and run clips advance by distance travelled, so the feet stay planted at any speed. Each foot is planted on the ground under it on slopes, and the arms rise into a cast with every spell. In deep water he treads water when still, swims a front crawl along the surface when moving, and dives head-first when heading down; the swim is posed procedurally, since no rig ships a swim clip. The model streams in after the first frame and never delays startup.

## World Simulator and persistent residents

The [World Simulator](world-simulator/README.md) is a standalone local Python/FastAPI
backend and TypeScript/React workbench. It models population, households, employment,
production, markets, caravans, persistent named NPCs, relationships, histories,
scenario snapshots and deterministic replay. It also provides a local-LLM
biography and dialogue laboratory.

The game reads resident exports and underground-town needs from `public/world-sim/`.
The initial committed resident export covers the underground cities and dwarven
holds, rather than every settlement. The game has its own simulation scenario,
which advances when the player sleeps. It runs in the page, by the
[Population Simulator](https://github.com/danielsobrado/drusniel-population-simulator).

To have the Python backend run it instead, set `backend: http` in `config/sleep.yaml` and start it in a separate terminal:

```bash
npm run dev:simulator
```

See the [game export contract](world-simulator/docs/09-game-export-2026-12-18.md)
and [sleep integration guide](docs/guides/gameplay/sleep-and-simulation-2026-12-31.md).
The game still works offline from the committed export. In-game dialogue, matching
simulated homes to actual buildings, daily routines and full-world resident coverage
remain integration work. The old `src/sim` library is not the active simulation engine.

## GPU marching cubes

The voxel terrain uses a fixed nine-slot WebGPU pool by default. Each resident chunk retains its density, smoothed-density, classification, vertex, normal, and indirect-draw buffers.

```text
sparse SDF stamps
  → GPU density generation
  → GPU smoothing
  → marching-cubes classification
  → GPU vertex and normal emission
  → indirect rendering
```

Generated density, triangle counts, positions, normals, and draw commands are never downloaded to JavaScript during normal operation.

## Object visuals

The base catalog uses primitive models and shared procedural materials in
`src/editor/ObjectModelLibrary.js`. The Gods’ End library adds 144 placeable
entries, including five procedural medieval houses, eight aquatic plants and
three seabed boulders, and retains all 107
published GLBs and 255 texture/image assets locally. Imported models load when
selected or restored from saves. Workshop texture selectors expose the image maps.

```bash
npm run validate:assets
```

See `docs/guides/assets/object-pipeline-2026-10-04.md` for the authoring contract and
`docs/reports/migrations/gods-end-objects-and-textures-2026-10-05.md` for import, ownership and validation details.

## Current limits

- Object rendering is globally stored and is not yet independently simulation-LOD streamed.
- Voxel stamps are sparse and globally capped by configuration.
- The vector world map covers the core Azgaar views and overlays, but not editor-only layers such as heraldry, military, economy, trade animation, or the 3D/globe modes.
- Player collision does not query the GPU marching-cubes surface.
- Native visual and performance acceptance is incomplete for several active
  candidates. Some features remain prototypes, have failed gates or need matching
  asset publication. Two Ilondar towns remain without a location.
- The [known-defect list](docs/status.md#known-defects) records current regressions
  and blockers; the [disabled-feature list](docs/status.md#switched-off-and-why)
  explains why experimental paths are not active. The live YAML configuration
  determines defaults.

These are implementation and acceptance gaps, not completed release features.

## Other Drusniel projects

| Project | What it is | Links |
|---|---|---|
| Lore | The world of Drusniel: its story, realms and peoples | [Site](https://www.drusniel.com/) · [Code](https://github.com/danielsobrado/drusniel) |
| Gods' End | A third-person exploration demo in the browser, set in that world | [Play](https://gods-end.com/) · [Code](https://github.com/danielsobrado/drusniel-gods-end) |
| World Builder | Three.js WebGPU RPG world builder, editor and simulation on Azgaar maps *(this project)* | [Code](https://github.com/danielsobrado/drusniel-world-builder) |
| Stones | Boulders, cliffs, spires and carved rocks | [Lab](https://danielsobrado.github.io/drusniel-procedural-stones/) · [Code](https://github.com/danielsobrado/drusniel-procedural-stones) |
| Houses | Medieval houses, towers, gates, walls and street props | [Lab](https://danielsobrado.github.io/drusniel-procedural-houses/) · [Code](https://github.com/danielsobrado/drusniel-procedural-houses) |
| Textures | Layered procedural materials, with PBR export | [Lab](https://danielsobrado.github.io/drusniel-procedural-textures/) · [Code](https://github.com/danielsobrado/drusniel-procedural-textures) |
| Valleys | Grass, trees, undergrowth and whole planted valleys | [Lab](https://danielsobrado.github.io/drusniel-procedural-valleys/) · [Code](https://github.com/danielsobrado/drusniel-procedural-valleys) |
| NPCs | Medieval townsfolk of six races, plus animals and monsters | [Code](https://github.com/danielsobrado/drusniel-npcs) |
| Population Simulator | Deterministic town simulation of people, trade, rumours and plots | [Lab](https://danielsobrado.github.io/drusniel-population-simulator/) · [Code](https://github.com/danielsobrado/drusniel-population-simulator) |

## License 

CC BY-NC-ND 
