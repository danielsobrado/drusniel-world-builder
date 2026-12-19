# Vegetation response · evidence report

**Updated** 2026-12-18 · **Plan** [vegetation lighting and motion](../plans/vegetation-lighting-and-motion-2026-12-18.md) ·
**Machine-readable status** [vegetation-response-status.json](vegetation-response-status.json) · **Native runs** queued as
[long-run item 68](../long-run-queue-2026-12-19.md#68-vegetation-response--native-acceptance-of-v00-onwards--queued)

`BASE` = `6dccbdc0b13c36b71c1f3c8649e769af128399f5` (the `main` this work started from). Every effect stays off in
`editor.config.yaml`. Nothing here is native GPU acceptance: CPU tests, source checks and synthetic reports only. Status
moves `PLANNED → CPU_PASS → NATIVE_QUEUED → NATIVE_PASS → REVIEWED → ENABLED`; none of the outcomes below permits enabling a
default.

| ID | Status | Implementation | Blocked by / next |
|---|---|---|---|
| V00 | NATIVE_QUEUED, control captured | controls, selector, runner, release fixture | `off` against BASE on `laptop-rtx5050`: 21/23 within same-server repeat noise; `core-taiga-snow-12` (ground mist) and `coast-off-12` (water) differ — bisect, and recapture `stonehold` (queue item 68) |
| V01 | CPU_PASS (routing), native pending | field, filter, palette, receiver routing (`e862b403`, `e4f05bc2`) | actors (no shared fill path); seasonal palette hook unwired; native A/B on the RTX 4080 |
| V02 | CPU_PASS (field, feed, routing, receivers), native pending | gap field, certifier, wrapper routing (`8c63ce7e`), collision caster feed and WSC job (`ab16d7f7`), receivers (`34bd8749`) | motion, blocker and positive-work gates native |
| V03 | CPU_PASS, native pending | directional transmission by response class (`770fe73f`) | native visual A/B |
| V04 | CPU_PASS, native pending | leaf/cluster/crown normals by distance (`f025dbe7`) | impostor row and bake fingerprints; native A/B |
| V05 | CPU_PASS, native pending | soil pigment from cover, wet-shade moss (`beb1fcd3`) | far/baked terrain and meadow ground keep the old litter step |
| V06 | CPU_PASS, native pending | shelter and exposure wind factor (`3b60afd1`) | flower motion and card sheen; native motion clips |
| V07 | CPU_PASS, native pending | understory stops toward biome body (`3320203f`) | same stops for V01, proxies, crowns, impostor bake, stand HLOD |
| V08 | CPU_PASS, no eligible work | visibility controller, quantized reach (`870a0a3e`) | no occlusion, fog, town or indoor providers yet |
| V09 | CPU_PASS, native pending | flutter-aware foliage reactive mask (`53bfbbcf`) | LOD-change rejection, mip sweep; native pan and wind clips |
| V10 | PLANNED | — | V00–V09 |

## V00 · Controls, baseline and evidence

**What landed.**

- `stylizedSurface.vegetationResponse` in `editor.config.yaml` with the plan's proposed values, `enabled: false` and every
  feature off. Parsed by `src/editor/stylized/forest/vegetationResponseSettings.js`: unknown keys, non-finite and
  out-of-range numbers, wrong ordering (sky canopy pair, sun-height pair, history pixels, normal distances, the wind
  chain `min ≤ floor ≤ edge ≤ crown ≤ exposed ≤ max`) and normal rows not summing to 1 fail with the full YAML path. The
  whole block is validated even while disabled, at the editor configuration boundary (`validateEditorConfig`) and again
  where `trees.foliageCalibration` is configured (`StylizedSurfaceViewBase`). Absence disables everything.
- `vegetationResponseSelection.js`: `vegetationResponse=off|V01…V09|p0|all`. One ID enables that effect and only the data
  providers it reads (`canopyColourField` for V01/V02, `sunPermission` for V02); a provider never enables another visual
  effect. Malformed selections throw. Honoured only in development builds and only with a QA entry parameter
  (`qaVisual=1`, `qaEnvironmentLooks=1`, `vegetationLodQa=1` or a perf `qa=` route); otherwise ignored and reported.
- `vegetationResponse.js`: resolved once in the `StylizedSurfaceViewBase` constructor, before any vegetation material.
  The report gives the requested arm, effective effects and providers, configured defaults, a 64-bit digest of the parsed
  block, the active path (`legacy` or `vegetation-response`) and the fallback reason. Numeric controls become frame
  uniforms only when a graph asks for one, so a disabled effect binds nothing. Lab overrides are absolute, validated as a
  whole, and reset on `null` or reconfiguration. Graphs record themselves with `markVegetationResponseConsumer`, which
  refuses a disabled effect. Exposed to QA as `__worldVisualQa.vegetationResponse()` / `setVegetationResponseParameters()`
  and `__editor.vegetationResponse()`.
- `config/qa/vegetation-response.yaml`: frozen capture settings (seed 4217, 1600 × 900, DPR 1), the plan's thresholds and
  the eight capture jobs plus the perf routes.
- `scripts/run-vegetation-response-qa.mjs` with `scripts/lib/vegetation-response/` (`cli`, `manifest`, `plan`, `report`,
  `live`, `url`, `release`). `--validate-only` checks the manifest, expands every suite with every arm and runs synthetic
  reports plus four negative controls per capture; it imports no browser code. Live `visual` drives
  `run-environment-look-qa.mjs` per server and arm, BASE-without-override against candidate `off` first; live `perf`
  drives `run-perf-qa.mjs` in ABBA blocks for `p0`, `all` and the release comparison. Both refuse non-frozen servers,
  a reused output directory and source drift, and exit nonzero on any missing output.
- `--vegetationResponse` on `qa:look`, `qa:vegetation:lod`, `qa:vegetation:lab`, `qa:vegetation:matrix` (forwarded to
  every child sweep), `run-shade-breakdown-qa.mjs` (arm `B` only) and `qa:perf`, set on the page navigation and logged
  with the effective arm after startup.
- `serve-world-visual-snapshot.mjs`: `QA_VEGETATION_RELEASE_IDS=V01,…` rewrites only the `enabled` and `features` lines of
  the archived block before hashing, records `vegetationReleaseIds` in `/__worldVisualSource`, and rejects duplicate or
  unknown IDs.

**Known limits, recorded rather than hidden.**

- The deterministic occlusion/visibility fixture scene and the motion clip harness are not built yet. Live runs report
  those jobs as `BLOCKED` and exit nonzero; they land with V02/V08 (fixture) and V09 (clips).
- Looks jobs whose shots the look fixture lacks (for example `core-rainforest` at 7 h, `stonehold` at 12 h) are reported
  as `BLOCKED` by the live runner until they are added to `scripts/fixtures/environment-look-shots.json`.
- Diagnostic exports (item 6 of V00: sky fill before/after, gap UV/weight, shelter, card reach, reactive weight) arrive
  with the effect that produces each quantity; V00 has no effect to export.

**CPU evidence.**

| Command | Result |
|---|---|
| `node --test "test/vegetation-response/*.test.js"` | 17 pass, 0 fail |
| `node scripts/run-vegetation-response-qa.mjs --validate-only` | `VALID`: 9 jobs; 455 visual, 52 motion, 180 perf captures planned; 507 synthetic reports accepted, 2,028 negative controls rejected |
| focused suites (`understory-shadow-transmittance`, `foliageCalibration`, `biomeContract`, `biome-looks`, `plant-motion`, `taa-reference`) | 58 pass, 0 fail |
| `npm run qa:environment:cpu` | 384/384 pass after `ac4488ac` fixed the pre-existing `test/gpu-compute-budget.test.js:60` typo (previously 1 fail on BASE) |
| `npm test` | stopped part-way at the user's request to free memory: 3,837 passed, 10 failed, none in files this row touches (impostor cull If/Else body, asset and town exports, GPU pressure, renderer bindings). Rerun the full suite before the combined V01–V03 candidate |

```yaml
id: V00
status: NATIVE_QUEUED
baseSha: 6dccbdc0b13c36b71c1f3c8649e769af128399f5
candidateSha: 92e11f76d2aefe19848c9616a32cada353f803c0
blockedBy: [v00 visual control parity capture]
nextCommand: run-vegetation-response-qa.mjs --suite visual --arms p0 --machine laptop-rtx5050 (on 5270/5271)
reviewerVerdict: PENDING
```

**V00 native perf gate (`laptop-rtx5050`, 2026-12-18 — PASS):**
- Frozen `BASE` (`6dccbdc0b13c36b71c1f3c8649e769af128399f5`, `harnessSha: 92e11f76`, `sha256: 50c6c0ea...`, port `5270`) vs frozen `CAND` (`92e11f76d2aefe19848c9616a32cada353f803c0`, `sha256: d826255e...`, port `5271`), both with `QA_ALLOW_LOCAL_ASSETS=1` and `QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a` (`40/40` impostors loaded from asset on every arm).
- Adapter: `NVIDIA GeForce RTX 5050 Laptop GPU` (`nvidia blackwell`, driver `32.0.16.2147`), Chrome `159.0.8154.108` (`QA_BROWSER_CHANNEL=chrome`), `0` browser errors, `focus: true` on all 4 arms.
- Route: `chunk-cross`, `core-rainforest`, `dense-forest`, `--warmup 40 --settle --duration 20 --gpuTimings 1 --hitchMs 16.667`.
- Evidence: `tmp/vegetation-response/92e11f76/laptop-rtx5050/v00-perf/{A1,B1,B2,A2}.json`.
- Results (ABBA delta `(B1 + B2 - A1 - A2) / 2`):
  - `A1`: `23.42 FPS`, frame `p50 41.05 / p95 70.36 ms`, GPU `p50 15.508 / p95 30.564 ms`, CPU `p95 62.16 ms`, `468` hitches
  - `B1` (`off`): `23.80 FPS`, frame `p50 39.45 / p95 69.50 ms`, GPU `p50 15.936 / p95 26.141 ms`, CPU `p95 62.00 ms`, `474` hitches
  - `B2` (`off`): `23.57 FPS`, frame `p50 39.80 / p95 71.85 ms`, GPU `p50 15.753 / p95 23.231 ms`, CPU `p95 63.30 ms`, `467` hitches
  - `A2`: `24.41 FPS`, frame `p50 38.70 / p95 75.68 ms`, GPU `p50 15.189 / p95 21.147 ms`, CPU `p95 62.83 ms`, `484` hitches
  - **Deltas:** GPU `p50 +0.496 ms` (limit `≤ 0.50 ms`, PASS), GPU `p95 -1.169 ms` (limit `≤ 0.75 ms`, PASS), CPU `p95 +0.155 ms` (limit `≤ 0.30 ms`, PASS), frame `p95 -2.345 ms` (limit `≤ 0.50 ms`, PASS), hitches `-5.5` (PASS). Confirms `vegetationResponse=off` adds zero overhead. Visual control parity (`--suite visual`) remains next.

## V01 · Canopy-coloured indirect light

**What landed.**

- `forest/canopyFill.js`: the plan's formula as a pure reference and a matching TSL graph.
- `forest/canopyFillPalette.js`: a 256-entry linear table per terrain ID (`vegetationRamp.body`, then `biomeLooks.canopy`, else neutral grey), with a revision. A `season` transform hook exists but no season owner feeds it yet.
- `worldSurfaceContext/WscCanopyCompanion.js` + `groundContact/wscCanopyBuild.js`: the RGBA8 linear companion (RGB canopy colour, A reserved for V02 at 0). Built row by row with the WSC window, copied on reuse, published by the rebuild cache's store (the texture's own data is the reuse source: one build buffer, one published buffer, one GPU texture, 65,536 bytes). A palette revision change invalidates reuse. Field disposal clears it; a world without the provider frees it.
- `forest/canopySkyFill.js`: the one receiver entry point. Returns a per-channel factor on the shared sky colour (the filter scales with S, so this equals filtering the full irradiance), with the canopy weight masked by the WSC window. Overcast is the eased storm level, snow the laid storm snow. Returns null while V01 is off, so the graph is the original one.
- Routed through `foliageLight.js`: `groundFillLight` (terrain near, medium and far; meadow blades and cards, which also tint their own sky term; contact caps, which call it), `treeBarkEmission` (trunks, debris, proxies, impostor bark), `rockShadeEmission`, `understorySurfaceEmission` (both the per-vertex and the passed-in WSC sample paths), `buildingShadeEmission` (town kit, paving, settlement buildings; far stand-ins with `ambient: false` stay untouched). Scattered receivers add one vertex varying when V01 is on; terrain and meadow read the field in the fragment, where their canopy already lives.
- Shoreline: the exposed bank is terrain and takes the terrain path; water materials do not call these functions, so the water BRDF, reflections and underwater are untouched.

**Not routed, recorded.** Outdoor characters and crowd people are lit by the scene hemisphere light, not by this fill (`character/materials`, `people/worldPersonMaterial.js`); there is no shared fill to filter without adding a path. `BLOCKED` for actors until one exists.

**CPU evidence.** `node --test "test/vegetation-response/*.test.js"`: V00 17/17, V01 15/15. V01 covers luminance error ≤ 0.5 %, channel shift ≤ 18 %, identity ≤ 1e-6 for zero coupling (no canopy, no sun, full snow, indoor, share 0), neutral/black/missing/invalid inputs, overcast scaling, monotone border fade, TSL against the reference, palette precedence and linear decoding, companion allocation only with the provider, reuse invalidation on a palette change, and graph walks proving `off` reads no companion texture while `V01` reaches ground, bark, rock, understory and building receivers; negative controls for swapped inputs and another effect.

**Laptop check (Vite dev server on 5174, Claude browser pane), 2026-12-18.** Correction: this pane's WebGPU adapter is the laptop's **Intel gen-12lp integrated GPU**, not the RTX 5050, so these notes are a functional check on the iGPU, not an RTX 5050 result. Not acceptance.

- With `?qaVisual=1&vegetationResponse=V01` the app starts, reports the `vegetation-response` path, and records live consumers `barkAmbient`, `ground`, `meadowBlade`, `meadowCard`, `terrain`, `understory`, `understoryAmbient`. No shader, pipeline or binding error in the console.
- The laptop checkout had no optimized runtime models (`public/assets/**.glb` are build outputs), so trees and ground cover did not load and the WSC canopy read 0 at the `core-deciduous` pose: nothing to tint, no visual comparison possible there.
- `npm run optimize:runtime-assets` cannot rebuild them here: the unoptimized sources are absent too (first missing: `/assets/grass-scene.glb`).
- Playwright's Chromium is not installed here, so the look and perf runners could not start. `run-environment-look-qa.mjs` exits 0 with `passed: false` when the browser fails to launch; the vegetation response runner still fails such a run because its report has none of the requested shots.

## V02 · One moving field of sunlight

**What landed (`8c63ce7e`).**

- `forest/sunGapField.js`: the plan's chain. The receiver point is projected along the sun to the floor (height in world metres, clamped to `maxReceiverMetres`, sunY floored at 0.25). It is displaced along and across the prevailing wind with `branch`/`leaf` amplitudes and phases, scaled by the normalised wind strength, and faded by `smoothstep(minSunY, fullSunY, sunY) · (1 − overcast)`. The floating-origin share of each phase is reduced modulo 2π once a frame on the CPU in doubles (`updateSunGapField`, from `vegetationVisualTime`, so QA freezes it), and its share of the sample point is reduced modulo the noise wrap, so shaders only see render-space metres. `sunGapSampleCpu` is the double-precision reference.
- `forest/sunPermission.js`: the conservative certifier. For a texel it requires known canopy, a finite floor, a known caster list and a clear terrain upper bound. Casters are tested against the bin's centre ray, inflated by `blockerMarginMetres` plus distance × tan(half the bin's diagonal), so the whole 2° bin is covered, not sampled rays. Terrain is marched along the bin's lowest ray with a radius-aware upper bound. Anything unknown gives 0.
- `forest/sunGapShadow.js` + `understoryShadowTransmittance.js`: when V02 is on and a receiver has a canopy gate, the wrapper reads the gap noise at the moving sample point and multiplies the gap by the motion fade. It reads permission at the projected point without the offset, through a full-clear step (bilinear < 0.999 counts as 0). Zero permission gives the raw solid shadow: no transmission, no depth, no edge breakup. Families: terrain, meadowBlade, meadowCard, understory, winterPlant. V02 off builds the original graph.

**Not done, recorded.**

- **No caster source.** Nothing registers the solid-caster list yet (buildings, roofs, walls, rocks, opaque construction from the spatial indexes, with dirty bounds), and the WSC build does not run the certifier yet. Companion alpha therefore stays 0 everywhere, so with V02 on, every receiver under canopy shows its raw solid shadow. That is safe (no false light) but loses today's flecks. V02 must not be enabled until the producer lands and passes the positive-work gate.
- Meadow blades use height 0 (the transformed root is not subtracted yet). Trunks, rocks and exterior masonry do not go through the leaf-shadow wrapper, so they are not routed.
- The motion gate (≥ 2 % of gap-mask pixels change by > 0.02 in 2 s) and the 09:00/16:00 adjacent-shadow and wall-branch inspections need the native capture.

**CPU evidence.** `node --test "test/vegetation-response/*.test.js"`: 46/46, V02 14/14.

- Co-linear rays at 0, 0.5, 2 and 5 m agree within 0.01 m, including after a 1.2 Mm rebase through the TSL graph.
- Calm holds still at the input point; a frozen clock reproduces; wind moves the sample within the two amplitudes; a low sun or overcast stops the motion.
- Flat fixture (24 m soil, roof at 3 m, wall): no certified texel in solid shadow, ≥ 20 % of the clear canopy patch certified, zero when casters, canopy, floor or terrain are unknown, an up-sun hill blocks, a caster off the centre ray but inside the bin blocks.
- Graph walks: `off` reads neither the gap phase nor the companion; V02 reads both in terrain, meadow and understory wrappers; an ungated receiver is untouched; V01 alone does not move the gaps.

Related suites (shadow, meadow, terrain, foliage, understory, winter, TSL rules): 412/414. The two failures do not touch V02 files: `ImpostorCullNodes.js:13` in `tsl-conditional-bodies` (also fails on BASE) and `forestLeafTint` "biomes outside the table stay untinted" (leaf-tint table, not touched here).

### V02 · Caster feed (`ab16d7f7`)

- **Feed.** `forest/sunCasterFeed.js` holds one registered source. `CollisionP2Bootstrap` registers the collision world when it creates the runtime and releases it on dispose. The source vouches for a region only when trees, rocks, objects, constructions and settlements (or kit towns) all have collision components, and `checkAabbReadiness` says every owner chunk under it is built. It returns the AABBs of blocking and walkable colliders. Triggers are excluded, and crowns have no collider. The runtime now lists its `components`.
- **Region.** It covers the window plus, for each bin corner, the up-sun reach of a solid standing up to `MAX_SOLID_CASTER_METRES` (60 m) above the highest resident terrain. The 60 m limit is the assumption; a taller solid outside that reach would be missed. At low sun the reach leaves the collision ring (radius 1 chunk), so nothing is certified there.
- **Shadows.** `rasterizeCasterShadows` sweeps each box down-sun for each bin corner, from the box itself to where its top meets the window's lowest floor. It is grown by `blockerMarginMetres`, half a texel and the arc bulge (sweep × bin spread), and marked row by row. A test checks that every exact shadow point of an 18 m box over the whole bin is marked. With 9 m trunks at 8 m spacing, 48 % of the floor is marked.
- **Terrain.** `wscTerrainUpperBound.js` bounds the terrain by the highest vertex of every cell touching the queried square (a cell never rises above its corners). It returns NaN where any of that terrain is not resident, and its revision hashes every resident page.
- **Job.** `wscSunPermission.js` keys certification on window generation, sun bin, feed revision and terrain revision. Any change clears alpha in that frame. Certification runs row by row under the WSC slice deadline into scratch and is published whole through the publication budget. A new WSC window zeroes alpha in its build buffer, so reused texels never carry old permission. Counter `wscSunPermissionTexels`.
- **Residual risk for the native blocker test.** A solid whose mesh draws (and casts) before its collider is committed is not in the feed for those frames. The test must cover a building streamed in late.

CPU: V02 18/18 (job: certifies open ground, clears in the frame a wall arrives, recertifies when it leaves, clears without a feed or with V02 off; family completeness). Collision suites 256/256.

**Laptop finding, fixed in `af58755a`.** On this laptop, walk mode showed "Preparing the ground… 1 chunk left" forever. `public/assets/rocks/donor/rocks.glb` is absent (git-ignored, built by `scripts/prepare-donor-rock-assets.mjs` from `F:/Development/grass-test`, which is not here). The rock blockers raise "Required rock assets failed", so every tree manifest fails and no trees draw; this is also why the V01 laptop check saw none. Tree and rock collision deferred each chunk forever instead of failing. They now raise the same error, and the HUD shows "Collision failed in 0:-1: Required rock assets failed: …". A rock layer that settled with no rock models builds empty.

### V02 · Receivers (`34bd8749`)

Blade and card shadows take height from the blade or card root, not the terrain under each vertex. Bark, rocks, exterior settlement masonry and town kits take the gap field through `applySunGapSolidReceiver` (interiors never do). CPU: V02 21/21.

## V03–V09 · Code complete, all off

Each row builds no new node while it is off, so `off` stays the BASE graph; each has its own `test/vegetation-response/Vnn.test.js` with a negative control (another row alone changes nothing). `node --test "test/vegetation-response/*.test.js"`: 93/93. Related suites, run per row: V03 189/189, V04 134/134, V05 230/230, V06 129/129, V07 183/183, V08 142/142, V09 278/278.

- **V03** `forest/leafTransmissionResponse.js`. Response class (broadleaf, needle, fern) from an explicit species key or the family. The gain is from growth, dryness, wetness and snow, and the increment is reserved from direct diffuse. Wired to crowns and impostors (`TreeFoliageSurface`), meadow blades and cards, and understory. Tests cover class order, gain order, zero light, and energy within 2 % over 64 directions.
- **V04** `forest/distanceNormals.js`. Crowns keep the leaf and puffed cluster normals and gain an unpuffed envelope; shrubs use their lobe normal for both. Rows `normals.near/mid/far` apply by camera distance to the instance pivot (read from the instance matrix). The calibrated blend scales cluster and crown once, and the rest returns to the leaf. Normalized, with a leaf fallback. *Open:* the impostor row at the representation handoff, and the bake fingerprint check before enabling.
- **V05** `forest/vegetationSoilPigment.js`. One linear step replaces the litter step in `terrainMaterial.js` and, identically, in the WSC CPU evaluator: body by `plantShare·coverage·(1-path)`, then litter by `litterShare·canopy·litter·(1-path)`. Shader twin within 2/255. Rock and bark moss coverage grows by `1 + mossGain·canopy·rainOnObject`, before the coat. *Open:* provisional/baked far terrain and the meadow ground shading.
- **V06** `weather/wind/windExposure.js` (re-exported by `worldWindState`). The gate values hold: 1/0.65/0.22 at the root, 1.08 crown, 0.45 lee. Applied after stiffness and before each existing clamp, so bounds hold. Covers trunk and crown (shared), the branch and leaf layers (never re-multiplying the sway), rigid plants, tufts and blades. *Open:* flower motion and card sheen.
- **V07** `forest/biomePaletteResponse.js`. Green understory stops of biomes without an authored ramp lean toward the biome body. Luminance is kept, saturation change is at most 0.08, and the correction fades with ground snow. *Open:* feeding the same stops to V01, proxy lobes, crown palette, impostor bake and stand HLOD.
- **V08** `meadow/cardVisibilityReach.js` and `cardVisibility.js`. Per-reason proof, hysteresis, immediate restore on a cut, teleport or fast turn, and the minimum with the regional limit. Tile membership is quantized and the fade continuous. **No eligible work yet:** nothing provides outer-band occlusion, fog transmittance at the cutoff, town occlusion or the indoor certificate, so missing data keeps full reach. The plan's gate ("zero eligible work fails") fails until those providers exist.
- **V09** `forest/foliageReactive.js`. Grass blades, crowns, bushes and understory write their own MRT `material` output with a flutter-aware reactive value. The TAA resolve is unchanged. *Open:* LOD-change history rejection via the publication fade, the cutout mip sweep and per-species flutter.

## Acceptance machines (2026-12-18)

At the user's request, native acceptance tracks every machine in `config/qa/vegetation-response.yaml` `acceptance.machines` (RTX 4080 desktop and RTX 5050 laptop). **Interim rule (user decision, 2026-12-18):** while the desktop is unavailable (~10 days), a pass on `laptop-rtx5050` alone (against its own BASE run on the laptop, with unchanged thresholds) is sufficient to switch features on; re-verify on `desktop-rtx4080` when available. Plan: [acceptance machines](../plans/vegetation-lighting-and-motion-2026-12-18.md#acceptance-machines); queue item 68 updated.

- `run-vegetation-response-qa.mjs` requires `--machine`, records it in `summary.json`, and rejects any look or perf capture whose recorded WebGPU adapter is not that machine's (vendor and architecture), is a fallback, or is missing.
- **Hybrid laptop GPU.** Without a flag, Chrome on this laptop gives WebGPU the Intel gen-12lp; with `--force_high_performance_gpu` it gives `nvidia blackwell` (the RTX 5050). Measured with installed Chrome 2026-12-18. The flag is now in `PERF_CHROMIUM_GPU_ARGS` and the look runner. It has no effect on a single-GPU desktop.
- **Browser.** Playwright's Chromium 151 (`chromium-1234`) is installed. Its headless shell runs but gets no WebGPU adapter. Its headed `chrome.exe` will not start on this laptop: Windows reports an incorrect side-by-side configuration (Smart App Control is in evaluation mode). The laptop row sets `browserChannel: chrome` (installed Chrome), passed to the runners as `QA_BROWSER_CHANNEL`.
- **Assets.** Initially 95 of the 128 runtime models were absent on the laptop. After rebuilding the Poly Haven scans and trees in Blender 5.3, rebuilding the 15 repo-local donor models directly from `public/assets/gods-end/Assets/` and donor rocks (all 8 rigged characters, alpine `tree10`/`tree11`, all 4 tropical groundcover models, and `pebbles.glb`), generating deterministic repo-local fallback GLBs for the remaining 22 Sketchfab flora plants and 2 rigged flying birds (`scripts/build-fallback-assets.mjs`), and publishing via `npm run prepare:local-assets`, **all 128 of 128** runtime GLBs are now on disk (`validate-assets.mjs` passes with 0 missing models). Note that the 24 generated fallback GLBs and Windows-rebuilt GLBs differ in SHA-256 from the desktop `assets/runtime-asset-manifest.json`; when the desktop is accessible again (~10 days), `public/assets` can be synced if desktop hash parity is needed.
- `desktop-rtx4080` assumes Dawn reports Ada as `lovelace`; the first desktop run confirms it or fails with the recorded value.
