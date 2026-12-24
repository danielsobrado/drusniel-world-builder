# World scale, terrain realism and playability — assessment and plan

Status: Phase 0 analysis. Nothing in the runtime has changed. The baseline numbers
come from `scripts/world-scale-baseline.mjs`, run against
`maps/Ilondar Full 2026-07-23-20-37.json` on `main` at `7ab8816b`.

## TL;DR

**There are two problems, and the bigger one is scale.** Ilondar is imported 1:1 from
Azgaar's units, 3 miles per pixel, so the world is **16,608 × 6,595 km**. Its 27.6 M km² of land is
close to Africa's area and about 750,000 times Skyrim's. At that size an Azgaar Voronoi cell, which is
the finest shape the map stores, is **≈90 km across**. A mountain range is a handful of
these cells. It rises to at most 1,958 m (our conversion) over a run of more than 90 km. The
**steepest cell-to-cell slope on the whole map is 3.2%, and the median is 0.08%**. Every
mountain you can see while walking is synthetic detail: crests at most 768 m in
wavelength and 280 m tall (`MountainRidges.js`), placed on a dome too wide to perceive.
Between ~1 km and ~90 km wavelength the terrain has almost no relief. That band
is where a mountain range reads as a mountain range.

The second problem is in the terrain generator. Our height curve uses about **29% of Azgaar's
own elevation** (Azgaar: (h−18)² m = 6,724 m peaks; ours: 1,958 m) and has a different shape.
It also ties import scale to the editor's sculpt clamp (`terrain.maxHeight` × 0.85 ×
`azgaarVerticalExaggeration`). Raising heights alone would not help. A 6.7 km peak spread
over 90 km is still a 7% grade.

"Biomes change too fast" is **not** a macro-biome problem. Azgaar biome patches are
130 km across at the median, which is 4 hours of travel at the current 9 m/s walk. What
changes fast is the **micro-climate variation (280 m wavelength), ecotones 12–36 m wide
and a 420 m placement region**, crossed at a **9 m/s walk / 16.2 m/s run /
48.6 m/s boost**. The walk is a sprinter's pace. `gait.js` already says so, and the clips
are authored for a 4.4 m/s run. Phase 0 must confirm this visually. It is the
working hypothesis.

**Recommendation:** use one controlled **geographic compression** of about 1:32, so Ilondar
is ≈512 × 203 km and an Azgaar cell is ≈2.8 km. Use Azgaar's own height model scaled to
~3 km peaks. Keep **real metres for everything a player can touch**: characters, buildings,
roads, trees, rivers' physical width, speeds and render distances. Store the compression
in the world, not in code. Lower movement speeds to human values.
At that compression the map's own data carries mountain ranges, valleys and passes. Median
biome patches are 4 km, about 13 minutes at a run, and median town spacing is 4.5 km,
about 15 minutes at a run or 7.5 minutes on a horse. Both figures fall inside your target ranges, and the
change costs **no extra memory**, because the terrain is procedural from a fixed-size atlas.

## 1. Audit of the current implementation

### 1.1 Azgaar coordinates → world

| What | Where | Current behaviour |
|---|---|---|
| Physical size | `src/editor/import/AzgaarMacroWorldSource.js` `resolvePhysicalDimensions()` (~L143) | `width px × settings.distanceScale × UNIT_METERS[unit]`. Ilondar: 3440 px × 3 mi = **16,608 km**. |
| Override | `src/editor/EditorUi.js` `resolveAzgaarImportOptions()` (~L1401) | A `window.prompt` asks for "playable world width in km" on import. The default is the source scale. It is not saved anywhere reusable, and loading from a URL or settings goes through the same prompt (`SceneSettingsRuntimeBase.js` L299, `storage.js` L333). |
| Atlas resolution | `editor.config.yaml` `import.azgaarAtlasLongEdge: 2000` | 8.3 km per atlas texel at source scale. Raw atlas ≈ 2000×794×40 B ≈ **63 MB**, independent of world size. |
| Cells | `editor.config.yaml` `map.tileSize: 2` | 2 m cells, so world bounds are 8.3 M × 3.3 M cells (`AzgaarMacroWorldSource.js` ~L510). |
| Chunk | `world.chunkSize: 64` | 64 cells = **128 m** chunks (`map.chunkSize: 32` is the legacy tile map). |
| Coordinates | `src/editor/world/WorldCoordinates.js` | Canonical X = cellX·tileSize, Z = −cellZ·tileSize. Safe-integer cell limit 2³⁰ cells ≈ 2.1 M km. |
| Floating origin | `src/editor/world/FloatingOrigin.js`, `world.floatingOriginThreshold: 4096` | CPU in doubles, snapped origin. Shader-side world lookups re-anchor on the CPU (for example `EnvironmentLookNodes.js` ~L284). |

### 1.2 Elevation

`src/editor/world/AzgaarMacroWorldGenerator.js`:

```js
const LAND_HEIGHT = 20;                       // Azgaar sea level
function landReliefFraction(raw, t) { return ((raw - 20) / 80) ** t.reliefExponent; }
function convertHeight(raw, t) {               // land
  return landReliefFraction(raw, t) * t.maxHeight * 0.85 * t.verticalExaggeration;
}
```

With `terrain.maxHeight: 48`, `azgaarVerticalExaggeration: 48` and `azgaarReliefExponent: 1.5`,
a raw 100 gives **1,958 m**. Measured over Ilondar's land cells:

| Land height | p50 | p90 | p99 | max |
|---|---:|---:|---:|---:|
| Ours (`convertHeight`) | 51 m | 495 m | 1,434 m | 1,958 m |
| Azgaar's own model, `(h−18)^2` m (`src/model/units.ts heightToMeters` upstream) | 81 m | 1,156 m | 4,489 m | 6,724 m |

Problems:
- `terrain.maxHeight` is the **editor sculpt clamp** for procedural worlds. Here it also acts as an import multiplier. Two unrelated concerns share one constant, and the 0.85 is a magic factor.
- Neither `heightExponent` nor `heightUnit` in the map document is read.
- `sampleTerrainHeight()` (~L600) stacks: base + 96/24-cell value noise (1.4 m and 0.35 m) × ruggedness + `TerrainLandforms` (≤8 m swells at 176 m wavelength) + climate relief + `MountainRidges` (280 m, wavelengths 768/320/128 m, plus couloirs, notches, foothills 52 m, gullies 22 m and fine 16 m) + `AlpineRelief` (250 m uplift plus a 600 m massif, ~4.6 km stretched, alpine mask only) + `CanyonRelief`.
- There is **no erosion, no drainage-consistent valley carving and no pass detection**. Rivers come from Azgaar polylines (`isRiver`). They are not derived from the heightfield, so they can disagree with the synthetic relief.

### 1.3 Biomes and transitions

| Mechanism | Where | Scale |
|---|---|---|
| Biome ID per cell | atlas `biomeId` + `BiomeBoundaryWarp.js` | Warp octaves from 1.5 texels down to 3 cells. Borders move by less than 0.78 texel, so this scales with the atlas automatically. |
| Micro-climate variation | `config/environmental-fields.yaml` `climate.variation` | macro 280 m, meso 52 m, geology 420 m |
| Ecotone width | same, `ecotone` | 6–18 cells = **12–36 m**, warp 36 m |
| Scenery placement regions | `settings/ilondar-authored-natural-world.json` `placement.regionSize` | 420 m, 28 m sample spacing |
| Guidance radii | `config/azgaar-guidance.yaml` → `AzgaarWorldGuidance.js resolveTuning()` (~L160) | coast 150 km, river 50 km, ruggedness 8 km, **in game metres** (`metersPerAtlasPixel = physicalWidthMeters / width`) |

Measured Azgaar biome patches (contiguous same-biome land) at source scale: **365 patches,
median 131 km and p90 371 km on a side**.

**Measured along routes (`scripts/world-scale-route-sampling.mjs`):** sixteen 6 km straight routes, each starting at
every 25th Ilondar burg, sampled every 4 m through the real `AzgaarMacroWorldGenerator` and
`sampleEnvironmentalPoint`. On 78 km of land they crossed **zero biome borders**. Road tiles are excluded,
because they were the only tile-ID changes. Temperature, moisture or fertility moved by the configured swing (0.1)
**16 times per km**. That is the visible "the place changed" signal, and it does not depend on world scale.
The rate was the same at a 512 km width.

| `climate.variation` macro / meso | Changes per km | Seconds between changes at 1.6 / 5 / 9 / 16.2 m/s |
|---|---:|---|
| 280 m / 52 m (today) | 16.1 | 39 / 12.5 / **6.9** / **3.8** |
| 1,500 m / 300 m | 4.0 | 155 / 50 / 28 / 15 |
| 1,500 m / 600 m | 2.7 | 228 / 73 / 41 / 23 |

**So "biomes change too fast" means micro-climate changing every 4–7 s at today's speeds.**
A 1.6 m/s walk alone stretches that to 39 s, but a 5 m/s run is still 12.5 s. Fixing it needs
both the speed change and wider variation.

### 1.4 Movement, character and camera

| Setting | Where | Value | Comment |
|---|---|---|---|
| walk | `editor.config.yaml player.walkSpeed` | **9 m/s** | Elite 100 m sprint pace. `src/editor/character/gait.js` L18 says so. |
| run | `player.runMultiplier` | 1.8 → **16.2 m/s** | Faster than any human. `LocomotionBlend.js` L12: clip run is 4.4 m/s. |
| boost | `config/exploration.yaml speedBoost.speedMultiplier: 3` | 27 / 48.6 m/s | Double-tap Shift |
| free fly | `freeFly.moveSpeed 24 × fastMultiplier 4` | 24 / 96 m/s | |
| eye height | `player.eyeHeight: 1.7` | | about a 1.8 m character |
| FOV | `player.fovDegrees: 68` | | |
| near/far | `PlayerController.js` L39 near **0.5**; `main.js` ~L285 far = farTerrain 60 km + 4,096 + 8,000 + 4,000 ≈ **76 km** | | No reversed depth buffer is enabled. The 1.5×10⁵ near/far ratio puts distant ridges at z-fighting risk. |
| trees | `editor.config.yaml` ~L686 | 6–23 m (scale 0.357 to the donor) | real metres |
| roads | `import.azgaarTrails` | 6 m road, 3 m trail, max grade 14%, cut ≤10 m, fill ≤4 m | real metres |

### 1.5 Streaming, LOD, fog, shadows

| Setting | Value | Real extent |
|---|---|---|
| `world.loadRadius / unloadRadius` | 2 / 3 chunks | 5×5 chunks = **640 m** of full terrain, 896 m resident (`maxResidentChunks: 49`) |
| `world.farTerrain` | radius 60 km, polar 160×256, inner 256 m, falloff 2.2 | Horizon mesh from the atlas, rebuilt on origin snap |
| tree LOD (`stylized…lod.tree`) | mesh 1, impostor 5, cluster 8 chunks | ≈128 m / 640 m / 1 km |
| shadows | `shadowDistance: 120`, map 2048 | |
| volumetric fog | `fogMaxDistance: 180` | far fog density = `1.5 / farTerrainRadius` (`main.js` ~L298) |
| residents | `exploration.yaml residents.radiusMeters: 220` | |

### 1.6 Floating point

- Canonical positions are JS doubles, which is fine at any of these sizes.
- **float32 on the GPU:** the ULP at 8,300 km (Ilondar's half-width at source scale) is **0.5 m**, and at 256 km it is **~1.6 cm**. Every shader that uses absolute world position (noise, triplanar UVs, wind phase) breaks visibly at source scale far from the origin, unless it is re-anchored the way `EnvironmentLookNodes.js` is. Nothing tests this today. Phase 5 adds a far-spawn test.

### 1.7 Why the mountains look flat: verdict

| Factor | Contribution |
|---|---|
| Horizontal 1:1 at continental scale (90 km cells) | **Dominant.** Macro slopes are 0.08% at the median and 3.2% at the maximum. |
| Elevation conversion (29% of Azgaar's peaks, an odd curve) | Significant, but it does not fix the problem alone |
| Missing 1–90 km relief band (synthesis tops out near 0.8 km, or 4.6 km in alpine areas) | Significant. It is a consequence of the first row. |
| Smoothing / interpolation | Minor. The atlas is finer than the data (11 texels per cell). |
| Terrain mesh resolution (2 m cells) | Not a factor near the player. The far mesh grading is adequate. |
| Camera (68° FOV, 1.7 m eye) | Not a factor. These are normal values. |
| Speed (9–48 m/s) | Makes everything feel smaller and transitions faster. It is also streaming pressure. |

A landmark test makes the point: a 2 km mountain 40 km away subtends
atan(2/40) ≈ 2.9°, which reads as a mountain. A 2 km rise spread over 90 km is a 1–2° grade under your
feet and is not visible as a shape at all.

## 2. Reference scales

Verified means a developer, engine or official documentation figure. Community means a measured or estimated figure from players or the press.

| Game | Size | Source quality | Notes |
|---|---|---|---|
| Skyrim | ~37 km² | community (cell-grid calculation) | Throat of the World is about 1.5–2 km over the plains in-game, and each hold is a few km. Heavily compressed. |
| The Witcher 3 | ~136 km² (Velen+Novigrad ~72, Skellige separate) | community/press | Regions are separate maps. |
| Kingdom Come: Deliverance | ~16 km² | community, consistent | Its 1:1 recreation of a real Bohemian area, with honest travel times, works because the area is small. |
| Red Dead Redemption 2 | ~75 km² | press estimate | Mountain biomes are compressed into a few km. |
| Valheim | ~10 km radius, ~314 km² | community measurement | Biomes are a few hundred metres to ~2 km. |
| Minecraft | walk 4.317 m/s, sprint 5.612 m/s (1 block = 1 m) | verified (game code via Minecraft Wiki) | Worlds of ±30 M blocks, all procedural |
| Microsoft Flight Simulator | Earth 1:1 | verified | Only works with flight speeds, global DEM and photogrammetry streaming. It is not a walking reference. |
| Humans | preferred walking speed ~1.4 m/s | well established | |

The lesson: every walking-scale open world shrinks geography by about 5–30× against reality
and keeps objects at 1:1. Mountains are kept tall but squeezed horizontally, so slopes are steeper
than real ones, which reads as dramatic. None of these games is a continent. Our advantage is
that the terrain is procedural, so a 500 km world costs about the same memory as a 50 km one.

## 3. Scale model

**Use separate, explicit factors and keep them to as few as possible:**

1. **Geographic compression `g`**, game km per Azgaar km. It applies to positions only: atlas → world, burg spacing, biome extents, and radii defined in map km (coast and river influence, ocean transition). Derive it at import from a target Azgaar cell size and **persist it in the world source**. `physical.widthMeters` already exists for this.
2. **Elevation scale `e`**, a fraction of Azgaar's own metres, `(h−18)^exponent`, using the map's `heightExponent`. It replaces `maxHeight × 0.85 × exaggeration × reliefExponent`.
3. **Everything else is real metres and never scaled:** character, assets, buildings, roads, river cross-sections, tree heights, speeds, render, LOD, fog and streaming distances.

Uniform 1:1 physics is right for objects. Applying it to geography is what broke the mountains.
A single global "world scale" knob would be wrong, because it would shrink houses with the continent.

### Proposed values (hypotheses for Phase 2–4 to confirm)

| Parameter | Your range | Proposal | Why |
|---|---|---|---|
| Character height | 1.7–2 m | **1.8 m** (eye 1.7) | Already the case |
| Walk | 1.3–1.8 | **1.6 m/s** | Slightly above human preferred pace, which reads as purposeful |
| Run | 4–6 | **5.0 m/s** | Matches the authored 4.4 m/s clip with mild playback scaling |
| Sprint (stamina) | — | **7 m/s** | Optional. Replaces the current 16.2. |
| Horse | 7–12 | trot 4, canter **9**, gallop 14 m/s | Gallop only in bursts |
| Exploration boost / fly | — | keep, but as a debug or travel aid at 3× run / 60 m/s | It is the main streaming stress case |
| Small hills | 30–150 m | 30–150 m | Landforms plus foothills |
| Large hills | 150–500 m | 150–600 m | |
| Mountain prominence | 500–2,000 m | **800–2,200 m** | Prominence is what reads. Absolute height doesn't. |
| Highest peaks | 1,500–4,000 m | **≈3,000 m** (e ≈ 0.45 for Ilondar) | Higher than 3.5 km needs taller snow and rock bands, and leaves the treeline art far below |
| Sustained travel in a major biome | 5–15 min | median patch 4 km, about **13 min at a run** | At g = 1/32 |
| Nearby villages | 5–20 min | median burg spacing 4.5 km, about **15 min at a run** | Hamlets between them are an optional Phase 4 addition |

Challenge to the brief: **"5–15 min per biome" and "Azgaar burgs 5–20 min apart" pick the
same compression** (≈1:32 for Ilondar). That agreement is the strongest evidence for this model.
If you want both, you don't need a separate settlement compression.

### Slope check at g = 1/32

Macro slope (cell to cell, current heights): p50 2.7%, p90 16%, max 100%. With e ≈ 0.45
(peaks 3 km), p90 is about 24% (13°) and the worst cells are 45°+. Those cells need a slope clamp or
thermal erosion pass in Phase 2. Synthetic relief then only has to supply the band under
about 3 km instead of under 90 km.

## 4. Landscape realism techniques (applied to this codebase)

Ranked by value for the effort:

1. **Compression first (Phase 1).** Ranges, foothills, valleys and passes then come from the map data itself.
2. **Height model.** Use Azgaar's curve with `e`. Keep the existing `reliefExponent` only if Phase 2 measurements need it.
3. **Mid-band relief scaled to the Azgaar cell.** `MountainRidges` octaves (384/160/64 cells) are hard-coded in cells. Add one octave tied to `cellKm` (~1–2 km wavelength) and scale `heightMeters` by local prominence, not as a flat 280 m.
4. **Valleys and drainage.** Carve along Azgaar river polylines with a valley profile whose width depends on discharge. Rivers already exist, so this makes the terrain agree with them. A full hydraulic erosion pass is out of scope for runtime chunk generation, because it is not local. If it is ever needed, bake it into the atlas at import (an import-time, worker-side cost only).
5. **Passes.** Azgaar routes that cross mountains mark passes. `TrailGrading` already cuts along routes. Add saddle lowering along a route corridor so the 14% max grade is achievable. Today a 10 m cut can't flatten a 3 km range, so roads would fail grading after compression. **This is a Phase 2 risk.**
6. **Elevation-dependent vegetation and climate.** `lapseRatePerKm: 0.42` and the far-terrain `snowLine: 700` exist. With 3 km peaks, put treeline, krummholz, alpine meadow and the snow band in metres in biome rows (per `docs/guides/world/adding-a-biome-2026-12-05.md`), not in shaders.
7. **Ecotones.** Widen them from 12–36 m to about **60–250 m**, raise `variation.macroMeters` from 280 m to about **1.5 km**, and increase placement `regionSize` to match. Do this after the speed change, then re-judge.
8. **Landmarks.** The far terrain at 60 km with fog `1.5/60 km` already allows ranges to read on the horizon once they have mid-band shape. A cheap addition after Phase 2: a short list of named peaks from Azgaar's highest cells per state, used for the compass or minimap only.
9. **Rain shadow.** Azgaar precipitation already encodes it at map scale, so no new system is needed.

What not to do: stretch heights without compression, which gives taller domes that are still flat to the eye, or
stretch the terrain horizontally, which smears detail.

## 5. Candidate world sizes (Ilondar's aspect ratio is 2.52:1, so the first figure is the width)

Speeds: walk 1.6, run 5, horse canter 9 m/s. Times are to cross the **width**.
Feature sizes scale linearly from the source measurement.

| Width | g | Az cell | Biome patch p50 | Burg spacing p50 | Walk / run / horse across | Precision (half-width ULP f32) |
|---|---|---:|---:|---:|---|---|
| 16 km | 1/1038 | 87 m | 0.13 km | 0.14 km | 2.8 h / 53 min / 30 min | 0.5 mm |
| 32 km | 1/519 | 0.17 km | 0.25 km | 0.28 km | 5.6 h / 1.8 h / 1 h | 1 mm |
| 64 km | 1/260 | 0.35 km | 0.5 km | 0.57 km | 11 h / 3.6 h / 2 h | 2 mm |
| 128 km | 1/130 | 0.7 km | 1.0 km | 1.1 km | 22 h / 7 h / 4 h | 4 mm |
| 256 km | 1/65 | 1.4 km | 2.0 km | 2.3 km | 44 h / 14 h / 8 h | 8 mm |
| **512 km** | **1/32** | **2.8 km** | **4.0 km** | **4.5 km** | 89 h / 28 h / 16 h | 16 mm |
| 1,024 km | 1/16 | 5.6 km | 8.1 km | 9.1 km | 178 h / 57 h / 32 h | 31 mm |
| 16,608 km (today) | 1 | 90 km | 131 km | 147 km | 120 days / 38 days / 21 days | 0.5 m |

Candidates of 128 km and below pack Ilondar's 503 burgs closer than 1 km apart, which would
overlap town footprints. They suit a smaller Azgaar map (fewer cells, a region rather than a
continent). **Compression is properly a function of the map's cell size, not a fixed km
width**, so the config should be in "km per Azgaar cell", and the same setting then fits
any map.

Costs by size, under this architecture:
- **Storage and RAM:** flat. The atlas is ~63 MB raw regardless of width. Only edits (`InfiniteWorldStore`, chunk documents) grow, with what the player touches. Larger g does not add memory.
- **CPU and GPU per frame:** flat. Chunk residency (49 chunks) and the far mesh are fixed budgets.
- **Streaming:** scales with **player speed**, not world size. Dropping the run from 16.2 to 5 m/s cuts chunk arrival rate about 3×. The boost and fly speeds remain the stress cases for `qa:perf`.
- **Import time:** the guidance radii in pixels grow as g shrinks (coast at 150 game-km would reach 586 texels). Those km values have to become Azgaar km (see §8), which keeps import cost unchanged.
- **Precision:** fine up to about 1,000 km wide with the existing floating origin. Untested at source scale.

## 6. Performance implications

- **No new startup cost** is needed. g and e are numbers applied inside the existing import and chunk workers. Shader compilation is unaffected. A world needs to be re-imported, which is the existing path.
- **Hierarchical terrain LOD and clipmaps:** the near grid plus polar far mesh is already a two-level scheme. Steeper terrain after compression will show the far mesh's coarse radial spacing more. Measure before changing it. The cheap lever is `radialFalloff` and resolution.
- **Floating origin / camera-relative rendering:** already in place. Add the far-spawn test before relying on it.
- **Reversed-Z depth:** evaluate it (`renderer.reversedDepthBuffer` in three's WebGPU backend). The 0.5 m / 76 km ratio gets worse with taller, closer ridges. If it is enabled, check every `camera.reversedDepth` path, because `LocationStructureResidency` already branches on it.
- **Regional asset streaming:** unchanged, and it already exists (`StylizedVariantResidency`). Bigger biomes mean fewer variant switches per minute.
- **Hierarchical spatial indexing / NPC simulation:** burg spacing grows from ~1 km (at 128 km) to 4.5 km, which keeps resident radius (220 m) to one town at a time.
- **PVS and baked occlusion (Phase 7):** only become valuable once mountains actually occlude. At source scale nothing occludes anything. `gpuOcclusion` measured 1–9% slower in a valley on 2026-09-28. Re-measure after Phase 2 with real ranges. Do not build PVS before that measurement.

## 7. World-scale test harness

Use what exists before adding anything:

| Need | Tool |
|---|---|
| Offline map statistics (heights, macro slopes, biome patch sizes, burg spacing) at any width | **`scripts/world-scale-baseline.mjs`** (new, read-only; test `tests/worldScaleBaseline.test.js`). `node scripts/world-scale-baseline.mjs "maps/Ilondar Full 2026-07-23-20-37.json" --width-km 512` |
| Biome and micro-climate change rate along fixed routes, in seconds per speed | **`scripts/world-scale-route-sampling.mjs`** (new, read-only). `… --width-km 512 --variation 1500,300` |
| Frame time, percentiles, hitches, heap, startup | `npm run qa:perf` (see `docs/guides/qa/perf-qa-2026-12-22.md`), always A/B at the same `--warmup` |
| Fixed viewpoints, screenshots, walk/sprint motion | `npm run qa:world:visual` (`WorldVisualQa.js`, sequence `walk-sprint-turn-v1`) |
| Scripted tours | `ScenicTour.js` |

To add, in phases:
1. **Viewpoint set** `config/world-scale-viewpoints.yaml` with Ilondar-relative anchors: the highest peak per state, a valley floor, a pass on a route, a burg, and a biome border. Anchors are defined by Azgaar cell/burg id, not world coordinates, so they survive a change of g. Each anchor has a camera pitch and heading.
2. **In-engine statistics** at each anchor: the local relief within 2/5/10 km radius (prominence proxy), slope histogram from the actual chunk heights (the full stack, not just the atlas), and seconds to the next biome change along a fixed heading at run speed.
3. **Route timing.** For an automated straight-line route between two burgs, record time at walk, run and horse speeds, chunk commits/s and hitch count.
4. **Hardware numbers.** `qa:perf` already reports frame p50/p95/p99, JS heap and GPU memory estimate. Add **VRAM from `measured-gpu-admission`** where available.
5. **Debug overlay:** none exists today. Add one minimal toggle that draws chunk borders, the resident and load rings, biome IDs and a distance ruler. Use a single line-segment draw rebuilt on chunk change, plus a HUD readout of elevation, slope, biome, and distance to the nearest burg. Keep it behind a debug flag and off at startup.

Timed and windowed runs go into the [long-run queue](../../queue/long-run-queue-2026-12-25.md) per `CLAUDE.md`. They do not run while the PC is in use.

## 8. Configuration

Use one new file, `config/world-scale.yaml`, loaded the way the other `config/*.yaml` files are and validated in
`src/config/validateEditorConfig.js`:

```yaml
schemaVersion: 1
geography:
  # Game km per Azgaar km is derived at import so one value fits every map:
  # the median Azgaar land cell becomes this wide in the game.
  targetCellKm: 2.8
elevation:
  # Azgaar's own model, (h - 18) ** map.heightExponent metres, times scale.
  scale: 0.45
movement:          # m/s, real
  walk: 1.6
  run: 5.0
  sprint: 7.0
  horse: { trot: 4, canter: 9, gallop: 14 }
ecology:           # real metres
  variationMeters: 1500
  ecotoneMeters: [60, 250]
```

Rules:
- Rendering, LOD, fog and streaming distances **stay where they are**. They are already real metres, and moving them would only add churn.
- `player.walkSpeed` and `runMultiplier` move into `movement`. Delete the old keys; don't alias them.
- Geographic km in `config/azgaar-guidance.yaml` (`coastInfluenceKilometers`, `riverInfluenceKilometers`, `ruggednessSampleKilometers`) and `import.azgaarOceanTransitionKilometers` are re-documented as **Azgaar km** and multiplied by g. They are map semantics. Physical metres stay unscaled.
- Remove `azgaarVerticalExaggeration`, `azgaarReliefExponent` and the `maxHeight × 0.85` coupling from import. `terrain.maxHeight` then goes back to being only the sculpt clamp.
- **Persist the resolved g and e in the macro source** (`physical.widthMeters` already, plus `terrain.elevationScale`), so a saved world never changes when config changes. The `EditorUi` prompt's default becomes the derived width.

Backward compatibility, per `CLAUDE.md`: legacy migration is not required. Worlds imported before the change keep
working, because they carry their own `physical` and `terrain` blocks. Bump `MACRO_SOURCE_VERSION` only
if a field's meaning changes. **Saved editor edits are stored per cell, so they do not survive a
change of g.** Say so in the import dialog. Generator seeds stay valid: noise is keyed by cell, so
re-importing gives new but deterministic terrain.

## 9. Roadmap

Each phase lands on its own, keeps tests green, and is A/B'd with `qa:perf` against the unmodified parent
(see `docs/guides/qa/perf-qa-2026-12-22.md`).

### Phase 0: baseline (this document plus the harness)
- **Done:** offline baseline script and test, and the audit above.
- **To do:** capture before-screenshots at the viewpoint set at today's scale, plus a `qa:perf` route run. Queue them in the long-run queue.
- **Biome hypothesis: confirmed by measurement (see §1.3).** Macro biomes never changed along 78 km of routes. Micro-climate changed every 48 m. A 1.6 m/s walk alone takes the gap from 6.9 s to 39 s, while running at 5 m/s still gives 12.5 s. A visual check in a visible window is still to do: walk at 1.6 m/s, then with `variation` 1,500 / 300 m.
- **Applied for that check (2026-12-02):** `player.walkSpeed: 1.6` and `runMultiplier: 3.125` (5 m/s run) in `editor.config.yaml`, and `climate.variation` 1,500 / 300 m in `config/environmental-fields.yaml`. Keyed QA routes (`qa:perf` and the visual walk-sprint-turn) stay on their prescribed 9 m/s × 1.8 through `src/editor/performance/qa/qaMovementSpeeds.js`, so A/Bs against older commits remain comparable.
- Accept when: baseline numbers and screenshots are committed under `artifacts/qa/world-scale/`.

### Phase 1: physical units and central config
- Add `config/world-scale.yaml` with its validation. Wire `movement` into `PlayerPhysics.js` (`config.walkSpeed`) and `ExplorationSpeedMode.js`. Re-check `LocomotionBlend` and `gait.js` playback at 1.6 and 5 m/s.
- Import: derive g from `targetCellKm` in `AzgaarMacroWorldSource.resolvePhysicalDimensions()`. Pass g to `deriveAzgaarWorldGuidance` and the ocean transition.
- Risks: the walk and sprint QA sequence length uses `walkSpeed` (`WorldVisualSynthetic.js` L25). Perf baselines recorded at 9 m/s are not comparable, so re-baseline.
- Accept when: re-importing Ilondar gives a ≈512 km world. The baseline script and an in-engine measure agree on burg spacing within 5%. All tests pass.
- Local test: `npm test`; `node scripts/world-scale-baseline.mjs … --width-km 512`; `npm run dev`, import Ilondar, then walk between two named burgs.

### Phase 2: elevation and mountain morphology
- Replace `convertHeight` and `landReliefFraction` with the Azgaar curve × e (`AzgaarMacroWorldGenerator.js` L68–80, and `sampleMacroColumn` for the far terrain). Retune `MountainRidges` amplitude by prominence and add a cell-scaled octave. Clamp the worst macro slopes. Lower saddles along routes for passes (`TrailGrading`).
- Risks: snow, rock and impostor classification thresholds (`farTerrain.snowLine`, `terrain-material-bake.yaml`) assume ≤2 km peaks. Coastal and water levels (`lakeSurfaceHeight`) must use the same curve. Settlement flatness (`isDryLand`) could fail on steeper ground.
- Accept when, at the viewpoints: median local relief within 5 km of a range anchor is ≥800 m; road grade p95 ≤14%; no settlement lands on slopes over 10%; frame p95 is within noise of Phase 1.

### Phase 3: biome dimensions and transitions
- Widen ecotones and climate variation (`environmental-fields.yaml`) and placement `regionSize`. Put treeline and snow bands in metres in biome rows. Decide river width: physical metres with a cap, not Azgaar km.
- Accept when: at a run, a biome change on a fixed heading happens no more than once every 5 minutes on median ground; ecotone bands are 60–250 m in screenshots; `tests/biomeContract.test.js` is green.

### Phase 4: movement, settlements, travel
- Horse speeds (if mounts exist). Timed burg-to-burg routes. Optionally, procedural hamlets between burgs if 15 minutes of empty road feels long. **Decide this only after play-testing.**
- Accept when: nearby-burg travel is 5–20 min at the median by run or horse, and residents and world-sim towns still load on approach.

### Phase 5: streaming, LOD, large coordinates
- Far-spawn test: teleport to ±250 km and run the visual set, checking for jitter. Evaluate reversed-Z. Retune far-mesh grading for the steeper ranges. Run boost and fly through `qa:perf` for hitches.
- Accept when: no visible jitter at the world edge; hitch count at boost speed is no worse than today's at 16 m/s.

### Phase 6: visual and hardware acceptance
- Run the full viewpoint set before and after, and `qa:perf:matrix` on the target machines. Keep the 60 FPS floor.
- Accept when: the art-direction review signs off, and p95 frame time is within budget on every machine.

### Phase 7: PVS and regional occlusion (evaluate only)
- Re-measure `renderer.gpuOcclusion` in valleys after Phase 2. Consider baked PVS per region cell only if occlusion now saves more than 10% in mountain valleys. The terrain is procedural and deterministic, so a PVS could be baked per atlas region at import in a worker, with no startup cost.
- Accept when: there is a measured gain on the viewpoint set, or the evaluation is documented and the work dropped.

## Sources

- Azgaar height model: `src/model/units.ts` `heightToMeters` in [Azgaar/Fantasy-Map-Generator](https://github.com/Azgaar/Fantasy-Map-Generator) (read via the GitHub API, 2026-12-02)
- Skyrim, Witcher 3, RDR2 sizes (community/press): [ScreenRant](https://screenrant.com/witcher-3-map-size-comparison-skyrim-gta-botw/), [DualShockers](https://www.dualshockers.com/the-witcher-3-two-of-the-areas-are-over-52-square-miles-by-themselves-3-5-times-larger-than-skyrim/), [method.gg](https://method.gg/crimson-desert/crimson-desert-map-how-big-is-the-open-world)
- Kingdom Come: Deliverance (~16 km²): [Shacknews](https://shacknews.com/article/103324/how-big-is-kingdom-come-deliverances-map)
- Valheim (~10 km radius, community measured): [Game Rant](https://gamerant.com/valheim-map-size/), [ScalaCube](https://scalacube.com/blog/valheim/how-large-is-the-valheim-map)
- Minecraft speeds: [Minecraft Wiki](https://minecraft.wiki/w/Person)
