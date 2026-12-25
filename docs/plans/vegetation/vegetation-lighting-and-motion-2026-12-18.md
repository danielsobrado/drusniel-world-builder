# Vegetation lighting and motion implementation plan

**Date** 2026-12-17 · **Source inspected** [096b2f998fc04e2688e99644c4feb189d539fac8](https://github.com/danielsobrado/drusniel-world-builder/commit/096b2f998fc04e2688e99644c4feb189d539fac8) · **Status** Planned. No candidate has passed acceptance.

**Start here.** Implement V00, then V01–V03. Continue through V09 with features disabled while hardware comparisons are pending. Use V10 for every review. All new values, cost limits and acceptance thresholds below are proposed engineering decisions, with no measured improvement implied.

At eye height, a moving shaft of sunlight should cross a fern, the trunk behind it and the soil in one continuous shape. A nearby grey stone should pick up a little of the forest colour in shade. Walking out onto grassland should remove the tint gradually. A solid roof must still block the sun. Those are the first review shots.

## Execution contract

Work on `main` only. Start with `git status --short --branch`, `git pull --ff-only origin main` and `git rev-parse HEAD`. Preserve unrelated work. Record this actual starting SHA as `BASE`. Check the diff from the inspected revision for every owner below. If a symbol moved, follow its import chain and test the live caller. If an equivalent feature landed, run the same gates and cite the implementation instead of duplicating it. Never reset shared history, use a worktree, add GitHub Actions or introduce a dependency.

Read [AGENTS.md](../../../AGENTS.md), [CLAUDE.md](../../../CLAUDE.md), the [vegetation guide](../../../.agents/skills/drusniel-vegetation/SKILL.md), [prior cohesion audit](vegetation-cohesion-2026-12-06.md), [foliage lighting](../../guides/vegetation/foliage-lighting-2026-12-01.md), [biome rules](../../guides/world/adding-a-biome-2026-12-05.md), [residency](../../guides/assets/asset-startup-and-variant-residency-2026-07-27.md), [performance QA](../../guides/qa/perf-qa-2026-12-22.md), [environment plan](../rendering/shared-gpu-environment-optimization-2026-12-13.md), [acceptance TODO](../../queue/shared-gpu-environment-acceptance-todo-2026-12-25.md), [ordered runs](../../queue/shared-gpu-environment-run-queue-2026-12-18.md) and [long-run queue](../../queue/long-run-queue-2026-12-25.md). Follow renamed successors by filename stem. The queue controls when hardware work may start.

Take the rows in order. Each row is one independently reviewable commit with code, tests, configuration and a short evidence entry. Use multiple commits inside a row only to separate a required bake or harness change. Commit only named files. Push to `origin main` after the focused CPU checks. On non-fast-forward, fetch and integrate concurrent changes without overwriting them, repeat affected checks and record the new SHA. Do not mark the row accepted on CPU evidence alone.

| ID | Priority | Deliverable and suggested commit subject | Requires | Status |
|---|---|---|---|---|
| V00 | P0 | Freeze vegetation controls and receiver diagnostics | BASE | [ ] |
| V01 | P0 | Filter ambient sky fill by local canopy colour | V00 | [ ] |
| V02 | P0 | Project moving canopy gaps across outdoor receivers | V00, V01 field | [ ] |
| V03 | P0 | Calibrate directional leaf transmission across species | V00 | [ ] |
| V04 | P1 | Make leaf, cluster and crown normals converge with distance | V03 | [ ] |
| V05 | P1 | Couple vegetation cover to ground pigment and existing coats | V01 | [ ] |
| V06 | P1 | Shelter understory wind and expose crown tips | V02 | [ ] |
| V07 | P1 | Calibrate biome ramps across seasons and borders | V01–V06 | [ ] |
| V08 | P1 | Adapt distant card work to proven visibility | V00 | [ ] |
| V09 | P2 | Stabilise moving foliage history and distant silhouettes | V02, V04, V06, V08 | [ ] |
| V10 | Release | Compare frozen builds, document verdict and roll out | V00–V09 | [ ] |

Proceed with independent CPU work while native gates are queued. If a prerequisite fails, leave dependent effects disabled and record `BLOCKED_BY Vnn`. Submit V01–V03 as the first combined visual comparison. Never let a later effect hide a failed earlier one.

## Existing contracts to preserve

Paths below starting with `forest/`, `meadow/`, `groundContact/`, `worldSurfaceContext/`, `lod/`, `hlod/` or `impostor/` are relative to `src/editor/stylized/`.

- [editor.config.yaml](../../../editor.config.yaml) selects `grass.system: meadow`. The production paths are `meadowBladeMaterial.js` and `meadowCardMaterial.js` in `meadow/`. The clump path in `StylizedGrassMaterial.js` is an A/B fallback. Its tests alone cannot prove delivery.
- `meadow/meadowPigment.js` already couples roots to terrain at 0.30 in open ground and 0.68 under canopy, with a foot transition through 0.24 of blade height. Preserve that order, storm snow and the single contact term. Distant card silhouettes deliberately stay still while gusts move their sheen.
- [WorldSurfaceAmbient.js](../../../src/editor/stylized/worldSurfaceContext/WorldSurfaceAmbient.js) attenuates sky and resolves ground bounce. [foliageLight.js](../../../src/editor/stylized/forest/foliageLight.js) owns shared fill, bark, stone, plants and buildings. `WorldSurfaceContactNodes.js` caps fill at contact. Keep one owner for each. Existing canopy coverage returned by `sampleWorldSurfaceContextAt` already includes validity.
- [understoryShadowTransmittance.js](../../../src/editor/stylized/forest/understoryShadowTransmittance.js) has a common gap field and leaf edges. [FoliageNodeMaterial.js](../../../src/editor/stylized/forest/FoliageNodeMaterial.js) already reserves direct light for transmission. Keep the existing shadow and cloud chain, wet coat, snow, fog, exposure and atmosphere exactly once.
- Preserve Azgaar IDs 0–12 and persisted custom IDs 32–254. No hardcoded biome, location, building, species-name substring or camera exceptions in shaders. Use resolved data. Keep placement, seeds, collision, saves, world scale, streaming priorities and startup readiness unchanged.
- Out of scope are engine replacement, full scene GI, virtual shadow maps, a new upscaler, new world content, changing quality presets globally and increasing plant counts. No new full-screen or shadow passes, viewport copies, per-plant CPU loops, per-frame allocations, synchronous readbacks or per-species material variants. Use existing GPU and publication budgets.

## V00 · Controls, baseline and evidence

1. Put the following proposed candidate values under `stylizedSurface` in `editor.config.yaml`. Add a dedicated parser in `forest/vegetationResponseSettings.js`. Validate at the same configuration boundary as `trees.foliageCalibration`. Reject unknown keys, non-finite numbers, invalid ordering and out-of-range values with the full YAML path. Use the existing configuration logger. Absence disables all features for old maps. Keep tunables here and QA thresholds in `config/qa/vegetation-response.yaml`. Reuse existing calibration keys whenever they already express the control.
2. Use the existing `forest/foliageCalibrationParameters.js`, `foliageCalibration.js` and `FoliageVisualParameters.js` infrastructure for numeric lab overrides and frame uniforms. Preserve absolute override, validation and reset semantics. Resolve structural flags once before constructing graphs. Build only the selected graph. Disabled code must create no new bindings, passes, background jobs or texture allocations. Runtime weather, distance and species must never change program keys.
3. Add a QA-only selector `vegetationResponse=off|V01|…|V09|p0|all` before material creation. `off` selects the legacy graph, one ID activates only that effect plus its data providers, `p0` activates V01–V03, `all` activates V01–V09. Data dependencies never implicitly enable another visual effect. Restrict overrides to the existing QA entry points. Reject malformed selections. Report requested and effective flags, defaults, configuration digest, active code path and fallback reason.

```yaml
vegetationResponse:
  enabled: false
  features: {V01: false, V02: false, V03: false, V04: false, V05: false, V06: false, V07: false, V08: false, V09: false}
  sky: {share: 0.14, minCanopy: 0.10, fullCanopy: 0.80, maxChannelShift: 0.18, overcastScale: 0.55}
  gaps: {branchMetres: 0.12, leafMetres: 0.025, branchHz: 0.22, leafHz: 1.30, alongRadiansPerMetre: 0.45, acrossRadiansPerMetre: 1.6, minSunY: 0.12, fullSunY: 0.30, maxReceiverMetres: 6, sunBinDegrees: 2, blockerMarginMetres: 1}
  optics: {young: 1.08, mature: 1.00, dry: 0.82, wet: 0.88, fern: 1.10, needle: 0.90}
  normals: {nearMetres: 6, midMetres: 22, farMetres: 50, near: [0.55, 0.35, 0.10], mid: [0.25, 0.50, 0.25], far: [0.05, 0.35, 0.60], impostor: [0, 0.20, 0.80]}
  ground: {plantShare: 0.08, litterShare: 0.12, mossGain: 0.10}
  wind: {floor: 0.22, edge: 0.65, crown: 1.08, exposed: 1.25, lee: 0.45, min: 0.10, max: 1.50, leeMetres: 8}
  palette: {bodyShare: 0.12, saturationLimit: 0.08, snowFade: 0.70}
  cards: {forest: 0.80, fog: 0.65, town: 0.85, enclosed: 0.50, enterSeconds: 1.0, restoreSeconds: 0.25, transitionSeconds: 0.75}
  history: {movingBoost: 0.10, stillReduction: 0.05, slowPixels: 0.5, fastPixels: 4, maxReactive: 0.85}
```

All shares, thresholds, mask values and reach factors are in [0,1]. Multipliers are in [0,1.5]. Distances, rates and times must be positive, except gap amplitudes may be zero. Each normal row has three nonnegative weights summing to one within 1e-6. Require increasing low/high pairs, ordered normal distances and wind min ≤ floor ≤ edge ≤ crown ≤ exposed ≤ max. Validate the entire block even when disabled.

4. Add `scripts/run-vegetation-response-qa.mjs` and small modules under `scripts/lib/vegetation-response/`. Reuse existing frozen source checks, browser lock, visual fixture, camera manifests, clock controls, Playwright, image analysis and report writers. CLI contract below. Add `--validate-only` which must never create a browser, server or renderer. Fail on missing poses, duplicate jobs, bad paths, empty samples, unsupported modes, missing source hash, wrong arm or a reused output directory. In validation-only mode use the checked-in manifest and synthetic reports, with no server requirement.
5. For all existing visual runners used below, add an optional `--vegetationResponse` argument forwarded through `URL.searchParams` on the actual page navigation. Preserve existing parameters, including `qaVisual`. Forward through matrix child jobs too. Log the effective arm after startup. Do not append a query to the snapshot base URL consumed by source checks.
6. Instrument existing diagnostic captures, never release frames. Export separate linear sky fill before/after, canopy colour, validity, solid exclusion, gap UV/weight, transmitted diffuse, normal weights, shelter, card reach, reactive weight and binary receiver IDs. Use one debug output at a time. Record actual changed sample counts, resource bytes, draw calls, triangles, upload bytes, fallback counts, shader compile misses and stale publications. Snapshot tests must detect a declared flag with no active consumer.

**V00 gate** — BASE and candidate `off` give identical deterministic CPU outputs, shader binding inventories, instance ranks and draw counts at matched settled poses. Compare native output within repeat noise as defined in V10. Confirm that all nine selectors resolve to the correct settings in V00. Require live consumer evidence as each effect lands. Test absent config, partial overrides, bad values, reload, disposal, world switch and override reset.

## V01 · Canopy-coloured indirect light

**Field.** All channels in the three World Surface Context (WSC) textures are occupied. Extend `groundContact/GroundContactField.js`, `groundContact/wscTexelWriter.js` and `worldSurfaceContext/WorldSurfaceContextState.js` with one optional RGBA8 linear, non-sRGB, clamp-to-edge, bilinear, no-mipmap companion at the existing 128 × 128 resolution and 128 m span. Budget 65,536 bytes per full upload, two CPU buffers of that size and one GPU texture. RGB stores linear canopy reflectance. A is reserved for V02 direct-sun permission, initially zero. Use the existing canopy and validity signals. Do not steal eco, contact or roughness bits.

1. Precompute a 256-entry linear palette when configuration changes. Resolve `vegetationRamp.body`, then `biomeLooks.canopy`, then the midpoint of the resolved foliage ramp for a defined vegetated biome. Missing or nonvegetated data yields neutral grey. Decode authored sRGB once. Use the texel writer’s own tile and blend weights where available, same sampling orientation, empty cells neutral. This is a local biome estimate of leaf colour. No tree readback. Apply seasonal modulation from the existing resolved vegetation season before use and fade to neutral with storm snow. Never rebuild a texture every animation tick.
2. Share WSC row deadlines, strip reuse, source snapshots, publication budget, cache invalidation, centre and generation. Copy companion texels on reuse. Include palette revision and V02 blocker revision in reuse checks. Publish all buffers atomically after validation. Reject stale work on teleport, eviction, edited chunks, context loss and world changes. On a deferred upload keep only a valid old generation or publish zero effect. Account bytes in admission and counters. Clear and release via the WSC owner. Preserve the CPU sampler as reference.
3. Add `forest/canopyFill.js` with a pure numeric reference and matching TSL implementation. Sample once at vertex level with explicit LOD 0 using WSC coordinates and pass only the needed values. Reuse an existing WSC sample. For coarse faces spanning more than one texel, sample in the fragment only if the material binding audit passes, with a single filtered read. No new sampler when the existing linear clamp sampler is compatible. If the graph exceeds adapter limits, disable the effect for that family, record it as blocked and keep the baseline graph working. No silent omissions.
4. Apply this function to the **existing sky irradiance** before multiplying by surface albedo. Let `Y` be linear Rec.709 luminance, `c` validity-weighted canopy, `sunY` the normalized direction to the sun, and `overcast`, `snow`, `outdoor` existing normalized climate and exposure values. `outdoor` is zero for interior-only material paths. Return S for invalid input, no light, no canopy or missing palette.

```text
Y(v) = dot(v, [0.2126, 0.7152, 0.0722])
w = share * smoothstep(minCanopy, fullCanopy, c)
    * smoothstep(0, 0.25, sunY) * mix(1, overcastScale, overcast)
    * (1 - snow) * outdoor
ratio = clamp(C / max(Y(C), 1e-5), 0.25, 2.0)
T = S * mix(vec3(1), ratio, w)
T = T * Y(S) / max(Y(T), 1e-5)
d = maxComponent(abs(T - S) / max(S, vec3(1e-5)))
result = mix(S, T, min(1, maxChannelShift / max(d, 1e-5)))
```

5. Route it through `groundFillLight`, `treeBarkEmission`, `rockShadeEmission`, `understorySurfaceEmission`, `buildingShadeEmission` and exterior paving. Pass the same context to the contact cap. Cover `src/editor/terrainMaterial.js`, near meadow blades, far cards, shrubs and their proxies. For outdoor characters and NPCs, pass the filtered fill to their existing lit body/clothing material at the actor root through existing instance data or a shared vertex sample. For shorelines apply it to the exposed bank terrain, excluding the water BRDF, reflections and underwater rendering. Record actual draw-owner paths for those two integrations. Bypass interiors, UI, emissive props and distant receivers outside the valid window. Preserve ground bounce, direct light, crown underside bounce and global sky uniforms.

**Gate.** Test neutral, black, saturated, wet, overcast, snow, invalid, border fade, negative coordinates, origin rebase, palette reload, old-generation rejection and disposal. Relative irradiance luminance error ≤0.5% for Y(S) ≥0.001, channel shift ≤18%, zero-coupling identity within 1e-6. In the neutral-stone fixture, the RGB shift toward green must exceed repeat noise under a green canopy and disappear in open ground. Every listed receiver must have a positive sample count in a matching fixture.

## V02 · One moving field of sunlight

1. Extend `sunProjectedXZ`, `sunFleckField` and `applyCanopyGatedLeafShadowTransmittance` in the existing shadow module. Use actual world metres above terrain, clamped to [0,6], for near blades, cards, shrubs, winter plants, trunks, rocks and exterior wall receivers. For grass, subtract the transformed root from the deformed world position. For rigid surfaces subtract WSC ground height in the same vertical frame. Terrain uses zero. Never feed normalized blade progress or unscaled prototype Y into a metre calculation.
2. Form the projected ground point first. Convert render XZ to canonical XZ once via `src/editor/weather/wind/worldWindState.js`. Preserve the existing wrapped noise period and phase across floating origins. Use `windWaveCoordinates` and the existing shared simulation clock from the vegetation owner, frozen by QA. Drive the displacement from the same prevailing direction and normalized strength for **every** receiver. Do not use independent object seeds, camera position, wall time or different local gust samples per object. Use the existing shade texture for both gap and edge terms.

```text
q = worldXZ - sunXZ * heightMetres / max(sunY, 0.25)
a = 2*pi*branchHz*time - along(canonical(q))*0.45
b = 2*pi*leafHz*time - across(canonical(q))*1.6
offset = saturate(strength / max(referenceStrength, 1e-5))
       * (direction*branchMetres*sin(a) + perpendicular*leafMetres*sin(b))
samplePoint = wrap(canonical(q) + offset)
```

Use stable phase reduction before float conversion at large world coordinates. Make the two wave coefficients YAML tunables. Preserve the original frequency, threshold, transmission and depth settings for the first comparison. Fade motion and opening of gaps with `smoothstep(minSunY,fullSunY,sunY) * (1-overcast)`. Clouds still attenuate the light once. At calm the pattern holds still. Do not move physical shadow casters or displace existing PCF samples outside the current edge bound.

3. **Solid occlusion.** Canopy coverage alone cannot identify the shadow caster. Build a conservative exclusion mask in companion alpha from existing loaded solid-caster bounds, including buildings, roofs, walls, rocks and opaque construction. In the WSC job project bounds along the sun to the lowest covered terrain, union the sweeps from the footprint to the shadow extremity over the entire 2° azimuth/elevation bin and pad by blockerMarginMetres plus the maximum edge and wind excursion. Include casters beyond the window that project into it. Use the spatial index and dirty bounds, never scan every plant per frame. Exclude foliage proxy bounds. Include terrain occlusion wherever the existing horizon/visibility data proves obstruction. If coverage, terrain visibility or up-sun caster data is unknown, permission is zero. For terrain visibility use the streamed heightfield upper bounds along the up-sun ray to the shadow distance. Traverse existing chunk bounds first and refine ambiguous cells using available terrain heights. Cache by terrain revision and sun bin. Treat missing cells within the required range as unknown. In the flat fixture supply complete coverage over that range. A fully certified open texel stores 255. Invalidate immediately on edits, sun-bin or streaming changes, then rebuild under the WSC deadline. Until the revision matches, use zero permission. Detect limits in this approach through the positive-work gate below.
4. Sample permission at the **projected** point without the animated offset, with in-bounds checks and a fully clear filtered footprint. Keep solid exclusion conservative at transitions. With zero permission use raw solid shadow, zero breakup and zero transmission, preserving earlier wrappers. With permission apply the existing canopy gate, strength, depth and edge once. Keep global effects off outside valid data for newly added receivers. Never apply leaf filtering to interior materials. Keep the `off` graph identical to BASE. A combined shadow map cannot guarantee exact caster identity. Any false illumination in the blocker test blocks promotion.
5. Apply the same code to terrain, blades, cards, ground plants, shrubs/proxies, lower bark, stones and exterior masonry. Reuse existing shader functions. Guard against duplicate wrappers, duplicate coordinate conversions and stale `userData` after material cloning. Compare the existing noise-free fallback explicitly. A visible seam between different noise sources fails the row.

**Gate.** Use co-linear sun rays at 0, 0.5, 2 and 5 m height. Projected gap coordinates agree within 0.01 m, including after rebase. Calm/frozen frames reproduce, nonzero wind changes ≥2% of gap-mask pixels by >0.02 in two seconds. At least 20% of the known-clear closed-canopy test patch has permission. No candidate transmission in the opaque test patch above 1e-5. A blocker added, removed or streamed late gives no frame of leaked light. Test adjacent solid and crown shadows at 09:00 and 16:00. Inspect a moving branch beside a wall. No additional shadow render or shadow lookup.

## V03 · Leaf transmission

- Keep `forest/treeSurfaceSettings.js` precedence, `speciesOpticalProfiles.js` validation and `trees.foliageLighting` family defaults. Existing broadleaf thickness/transmission are 0.48/0.78 and conifer 0.76/0.58. Extend the resolved optical data with a validated response class in a separate table keyed by existing profile or plant family. Resolve explicit class, then existing conifer or fern family, otherwise mature broadleaf. Preserve authored thickness, absorption and tint. Dry grass uses existing meadow dryness. Young tips use the existing growth mask. No new asset maps.
- In `forest/TreeFoliageSurface.js`, `forest/UnderstorySurface.js` and `meadow/meadowFoliageMaterial.js`, replace the local transmission amount with `saturate(existing * familyGain * mix(mature,young,growth) * mix(1,dry,dryness) * mix(1,wet,wetness))`. Fern and needle use their configured gains, all other families 1. Snow interpolates the **gain** back to 1 before the existing snow response. Do not multiply the global `leafTransmission` gain twice. Apply the same response to `impostor/TreeImpostorMaterial.js` and corresponding dither/proxy materials with their existing representation inputs.
- Keep the energy split between reflected and transmitted light in `forest/FoliageNodeMaterial.js`. Use the same adjusted fraction for both. On the non-thickness and meadow paths reserve the incremental transmitted share from direct diffuse, leaving existing specular and gust sheen intact. No second backlight lobe or emissive substitute. Sun-only, attenuated by the current light colour. Flowers, stems, opaque leaves and non-directional lights retain their existing contract.

**Gate.** Controlled front/side/back views, same albedo, visibility, thickness and incoming light. Assert zero directional transmission in darkness, young > mature > dry and fern > needle at equal inputs, wet ≤ dry-surface response for the same leaf, finite grazing response, unchanged opaque surfaces and snow endpoint. Record reflected and transmitted components separately. Reject >2% increase in integrated diffuse energy over a fixed 64-direction hemisphere test or >0.5 percentage point increase in clipped leaf pixels. Verify visible backlight above A/A noise in forest and rainforest. Capture `p0` against `off` before enabling further effects in comparisons.

## V04 · Distance-aware normals

1. In `forest/crownProfile.js` expose the current macro envelope and puff detail separately. Combine the original leaf, cluster and crown directions in the same prototype space. Use the existing normal transform exactly once after blending. Use the authored leaf normal for leaf detail, existing lobe/puff direction for cluster and the species envelope without puff for crown. Preserve conical conifers and asymmetric profiles. Never mutate shared source geometry. For shrubs use `shrubNormal` and their existing family lobe profiles. Leave bark, blossoms, grass and normal maps intact.
2. Smoothstep between the YAML rows using distance to the instance pivot in render metres. Clamp at the endpoints. Normalize safely, falling back to the original authored direction on zero length. Let the row replace the existing mix, factoring in calibrated family softness once by transferring any suppressed cluster/crown share back to leaf. Preserve interior seam protection. Blend toward the impostor row across the **existing** representation handoff, matching both sides. A card without leaf detail redistributes its leaf weight proportionally across the remaining components. No new vertex buffers.
3. Check `forest/TreeFoliageSurface.js`, `forest/FoliageNodeMaterial.js`, `forest/UnderstorySurface.js`, `BushRenderAssets.js`, `lod/StylizedDitheredMaterial.js`, `impostor/TreeImpostorMaterial.js` and `scripts/lib/tree-impostor-source-inputs.mjs`. Inspect the bake graph. If any baked normal, mask or colour changes, include its inputs in the fingerprint, run `npm run bake:impostors` under queue rules, then `npm run validate:impostors:required`. Keep the control atlas valid until promotion. Publish matching manifest and artifacts atomically with the enabled configuration. Otherwise prove identical bake inputs and pixel hashes.

**Gate.** Unit normals within 1e-4 under rotation, non-uniform scale and mirrored transforms. No NaN or change to authored geometry. No normal seam over 5° on a constant test patch across a handoff. No new LOD gallery failures. Moving highlight flicker must drop ≥10% on the distant canopy clip without losing >5% near-edge contrast. Test wet pine and broadleaf separately.

## V05 · Vegetation influence on soil and existing coats

1. In `worldSurfaceContext/TerrainSurfaceEvaluator.js` and its matching terrain shader, implement the same linear low-frequency pigment function. Inputs are **raw** ecological cover, canopy, litter, path, shore wetness, rock, snow and resolved vegetation body/litter colours. Use source coverage before final terrain albedo and root coupling. Never sample the finished WSC albedo back into the evaluator that produced it.
2. On vegetated soil set `free = (1-path)*(1-rock)*(1-snow)`. Blend the current dry base toward the biome body by `plantShare*coverage*free`, then toward existing litter pigment by `litterShare*canopy*litter*free`. Replace the corresponding prior pigment shares with the calibrated result where already present. Do not layer a second litter tint. Apply wetness and snow once downstream. Keep roads, hard paving, water and bare rock unchanged. Match nearby terrain, provisional and baked far terrain, meadow ground and the WSC CPU reference. Bump affected derived cache versions only.
3. In `rockForestFloor.js` and `barkWeathering.js` multiply existing moss **coverage** by `1+mossGain*canopy*wetness` and saturate before the current coat. Use `rainOnObject` for shelter once. Preserve rock/trunk contacts and soil height. Reuse atmosphere and snow ownership. Do not move instances or generate extra decor.

**Gate.** CPU reference versus pre-lighting GPU output within 2/255 per channel after matching encoding, including a chunk seam, a pine-to-grass border, a wet bank, a trampled path and a storm. An empty field returns the original. No new dark soil ring, duplicate moss, tint on paving or pale band at the card transition. Reloading a cached chunk matches a cold build.

## V06 · Shelter and exposure

- Extend `src/editor/weather/wind/worldWindState.js` with a shared response helper. Keep direction, gust phase, origin, frequency and clock owned by that module. Reuse existing WSC canopy at the root and the terrain normal. Derive a lee weight from ecological contact at one upwind offset of `leeMetres`. For the CPU reference evaluate the current WSC snapshot at test points, without allocating an extra resident plane. On GPU use one explicit vertex-stage lookup of the existing eco contact at the upwind position, sampling only where wind displacement already runs. No new resident texture. Match the CPU formula to contact alone. Missing or invalid upwind data gives zero lee. This is a local shelter approximation.
- Use `h` as normalized plant height for trees and zero for low plants. Interpolate floor exposure 1 → edge → floor at canopy 0, 0.5, 1 with smoothstep segments. Interpolate toward crown with `smoothstep(0.35,1,h)`. Multiply by `mix(1,lee,upwindContact*(1-h))` and by `mix(1,exposed,windwardSlope*(1-canopy))`. The slope term is the saturated dot of horizontal components of the upward terrain normal and negative wind direction. Clamp to wind min/max and return 1 for invalid local context. Apply only to the dynamic amplitude after stiffness, never to the clock or root anchor. Zero physical wind yields zero additional displacement.
- Wire through `forest/treeSway.js` for both trunk and attached crown, `forest/foliageWind.js` for independent branch/leaf motion, `PlantMotionNodes.js`, `meadow/meadowBladeShape.js`, flower motion and card sheen. Do not re-multiply inherited trunk sway. Keep distant alpha edges still. Recompute conservative deformation bounds for the configured maximum and share them with culling and shadow preparation. Reuse the same regional wind for V02, keeping its projected points receiver-independent.

**Gate.** On flat ground with no lee, expected root-level factors are 1, 0.65 and 0.22. Exposed crown at h=1 over flat ground gives 1.08. A full lee on open flat terrain gives 0.45. Verify calm, wind reversal, calm–storm–calm, seek, origin rebase, trunk/crown joint equality, frustum edge, repeated world disposal and invalid field. Require lower displacement RMS below dense trees than in a clearing with identical geometry. No time reset or repeating tile seams.

## V07 · Biomes, seasons and borders

Use `config/biome-looks.yaml`, `src/editor/biomes/BiomeLooks.js` and `forest/foliagePalette.js`. Leave authored ramps intact. For a vegetated row lacking a ramp, derive shadow and sun from its currently resolved pre-response stops and body from the existing canopy colour or their linear midpoint. Compute `mix(originalBody, resolvedBody, bodyShare)` for green foliage only. Preserve original luminance with the V01 normalization. Limit the change in linear RGB saturation `(max-min)/max(max,1e-5)` to saturationLimit by blending back to the original colour. Fade the correction to zero by snowFade. Apply before existing seasonal pigment and coats. Never regrade authored non-green, dead, blossom or `canopyGrade: false` surfaces. No uniform green world tint.

Feed those same resolved stops to V01, near understory, proxy lobes, crown palette, impostor bake inputs and `hlod/CanopyStandHlodView.js`. Resolve both sides of borders from the same world data independent of chunk request order. Existing autumn, dryness and snow owners supply season response once. Check bake fingerprints as in V04.

**Gate.** Exercise all standard IDs, custom 32 and 254, missing optional rows, reversed load order and shuffled generation at identical seeds. No changes to placement hashes. Keep each biome’s existing order of shadow/body/sun luminance where authored. At the closed deciduous reference, shrub and understory mean luma stay between terrain and 1.10 × crown luma, saturation within 0.10 of the floor. Retain the A/B colour distinction between tropical forest, pine and wetland to at least 90% of the baseline pairwise distance in linear RGB at noon. If the baseline difference is below repeat noise report the comparison as inconclusive.

## V08 · Visibility-driven detail

1. Extend `meadow/MeadowGrassField.js` at `setRegionalCardReach` and `setRegionalCardBudget`, keeping `meadow/MeadowTileLayer.js` scheduling, `meadowGrassCompaction.js` rank order, preparation lead and existing budgets. Protect the entire current blade range, near/mid bands and incoming card overlap. Never remove game entities, alter habitat, multiply several reductions together or rebuild a template on camera movement.
2. Once per view update, read the current regional limit and existing camera visibility state. Use 1 by default, forest when valid canopy ≥0.8 **and** the requested outer band is occluded, fog when transmittance at the proposed cutoff ≤0.02, town when exterior occlusion hides the cutoff and enclosed only when the indoor controller certifies no exterior sightline. Take the minimum eligible factor and the existing regional limit. Do not infer visibility from canopy alone. Missing visibility data means full existing reach. A vista, open door/window, teleport, fast turn or pending exit immediately requests original reach and prefetch. Never suppress the exterior seen through a portal.
3. Require continuous eligibility for enterSeconds, release after restoreSeconds except for immediate restores above. Interpolate reach over transitionSeconds, retaining current fade width and a minimum of the completed overlap plus one tile. Quantize **tile membership** to tile boundaries and animate the shader fade separately. Invalidate layout only when membership changes. Prioritise the existing exit preparation queue before reducing indoor work. Count eligible, protected, requested and submitted cards, far tiles, rebuilds and bytes.

**Gate.** At least 10% fewer submitted distant cards in the controlled dense-fog and sealed-room fixtures, near ranks and counts identical, no missing sightline or uncovered ring. Rapid doorway reversal, 180° turn, hill crest, grassland, dense forest and a fog bank clearing must show no new frame hitch, visible hole or stale reduction. Zero eligible work in the controlled fixtures fails the test.

## V09 · Temporal stability

Start in `src/render/postprocessing/PostProcessingMaterialData.js` and `src/render/postprocessing/nodes/TaaResolveNode.js`. Current material reactive defaults are grass 0.65, trees and bushes 0.55. Preserve global feedback, jitter, sharpening and depth rejection. Verify the actual TRAA and TRAAU call paths. Test `test/postprocessing/taa-reference.test.js` alongside new cases.

1. Compute a foliage-only response at the material data write, before the existing shared resolve. Use an explicit material category, never infer vegetation from a channel value. Keep the existing velocity calculation in the resolve pass. For foliage encode flutter as a local adjustment to the base reactive mask in the current material attachment. Estimate flutter in output pixels as `2*pi*frequencyHz*amplitudeMetres*dt*projectionY*outputHeight/(2*max(viewDepth,near))`. Do not pretend camera velocity captures vertex displacement. Do not add a previous-frame geometry pass.
2. Set `motion = smoothstep(slowPixels,fastPixels,flutterPixels)` in the material. The existing resolve independently applies its velocity rejection. Use `clamp(base + mix(-stillReduction,movingBoost,motion),0,maxReactive)` for vegetation. Keep the baseline mask at uncertain disocclusions. Preserve existing global invalidation, camera cut, resize and rebase handling. For a changed LOD reject history locally on the affected pixels using the existing publication fade. Never reset the entire scene on a tile swap. If the production material attachment is unavailable leave the existing resolve unchanged, count this explicitly and block that path. No new render target.
3. Run still, windy, slow-pan and sudden-turn clips. Fix cutout mip coverage in the existing atlas pipeline only if a frozen still-camera mip sweep reproduces the defect with temporal AA disabled. In that case preserve covered fraction at the existing cutoff to ±2 percentage points per mip with a bounded binary search of 12 iterations on alpha scale [0,4], regenerate only affected assets and revalidate. Do not change global alpha tests.

**Gate.** No new history trails on leaves against sky or thin grass against dark rock. Require ≥10% reduction in the worst measured temporal error of the pan and wind clips, neither clip regressing >2%, with near-edge contrast loss ≤5%. If there is no measurable starting defect, retain baseline and document `NO_GAIN`. Unrelated material masks must remain identical. Include a clean-history reference and a CPU/GPU comparison of rejection factors.

## V10 · Reproducible acceptance and release

### Checks that can run without a browser

Add `test/vegetation-response/` with one `Vnn.test.js` per implemented row, plus shared numeric fixtures. Use `node:test` and existing test utilities. Include negative controls that deliberately remove a connection, swap coordinates, zero the data or retain an old generation. Prove the tests fail for those cases. Keep pure calculations separate from Three.js node assembly. Verify material construction and actual binding/attribute ownership in addition to numeric mirrors. Never treat a source-string match as rendering evidence.

From repository root, run the focused folder after each row. The first and second commands below become available in V00. Run the existing suites before submitting a combined candidate. Record commands, pass/fail/skip totals and first failure. For failures reproduce on BASE in an isolated immutable snapshot without touching the shared checkout. Distinguish a pre-existing failure from a regression.

```sh
node --test "test/vegetation-response/*.test.js"
node scripts/run-vegetation-response-qa.mjs --validate-only
node --test test/understory-shadow-transmittance.test.js tests/foliageCalibration.test.js tests/biomeContract.test.js test/biome-looks.test.js test/plant-motion.test.js test/postprocessing/taa-reference.test.js
npm run qa:environment:cpu
npm test
git diff --check
```

### Required capture manifest

In V00 check in the following jobs and thresholds in the QA YAML. Use the poses in `scripts/fixtures/environment-look-shots.json`, standard biome sites in `config/qa/vegetation-matrix.yaml` and the existing procedural fixture. Freeze resolved camera coordinates, seed, weather/time, season, quality, exposure, dynamic resolution, map hash and adapter. The comparison must load identical recorded coordinates in every arm. Save diagnostics separately from beauty and timing frames.

| Job | Inputs | Required observation |
|---|---|---|
| Shade | core-deciduous, core-rainforest, core-temperate-rainforest, core-taiga at 12, weather off | Crown colour, feet, floor contrast, understory and bark |
| Backlight | forest and core-rainforest at 7, 12, 18.6, 21 | Fixed camera plus direction toward sun and opposite, no glow at night |
| Controls | grassland, desert, glacier, coast, town, stonehold at 12 | Untouched open patches, exposed bank, masonry, custom biome |
| Climate | wetland rain, core-taiga snow, forest storm at 12, paired clear | No second wet/snow coat or dry LOD band |
| Border | edge-deciduous-grassland, core-wetland and forest-air | Near, mid, far, mirrored traversal, streamed re-entry |
| Occlusion | Controlled fixture below at 9 and 16 | Bright gap beside opaque roof/wall, moving shadow over different heights |
| Motion | canopy-sky, grassland, core-rainforest, town | Calm, gust, pan, turn, rebase, proxy and card transitions |
| Visibility | Dense fog, sealed room, same room facing open doorway | Saved work where hidden, no loss beyond opening |

Build a deterministic test-only scene under `scripts/fixtures/` with production materials and the production WSC publisher, no production exceptions. Use a horizontal 24 m square of neutral soil centred at the origin, a 12 m × 12 m canopy patch at 8 m, and a bare comparison strip. Put a 4 m × 4 m opaque roof at y=3 with centre (−3,3,0), a 4 m wide, 3 m tall wall along its west edge, and an equivalent open patch centred at (3,0,0). Add neutral stone, bark, fern, grass, a resident, shore strip, nearby reflective leaf cards, and an exterior wall with a closable doorway. Set canopy coverage to 0.9 inside and 0 outside, ground albedo linear grey 0.2, green canopy linear [0.12,0.42,0.09]. Use sun directions normalize([±0.6,1,0.25]) for analytic tests, then actual world times for integration. Derive shadow reference masks by ray/box intersection from each visible point, excluding a 0.10 m edge band. Keep labelled clear, leaf-only and opaque sample regions. A camera looking at a town without a shaded plant does not exercise the blocker gate.

Use seed 4217, player height 1.7 m, FOV 68°, 1600 × 900 CSS pixels, DPR 1 and fixed exposure for visual comparisons. Fixture camera starts at (0,1.7,10) facing (0,1,0). For each clip settle the scene, reset history, warm 32 fixed simulation frames then record 120 frames at 60 Hz. Keep actor/particle simulation deterministic. Separate clips use zero wind, reference wind, a 30° horizontal pan, a 180° turn over 30 frames, and forced origin rebase at frame 60 without camera movement. For LOD cross each configured transition in both directions from 5 m before to 5 m after over 120 frames. Include the same casting geometry and exact clock in the control. Save image pairs, masks, motion strips and side-by-side crops for the same frame numbers.

### Native procedure

Only run headed, timed, long capture or bake work when the user has authorised the applicable queue items and the queue preconditions hold. Otherwise append a pending item with frozen SHAs, commands, prerequisites and output path to the queue under its current dated name, following repository rename/link rules. Keep developing and testing CPU-safe rows. Do not start simultaneous GPU jobs.

1. Set `BASE` to the recorded start and `CAND` to the full implementation commit, both immutable. Use a new directory `tmp/vegetation-response/<CAND>/<batch>/` per attempt. On Windows run each server in its own terminal using the same fixture revision. Verify both `/__worldVisualSource` records before and after each batch, including source SHA, snapshot digest and fixture identity. Abort on source drift. Do not compare stale atlases or different map revisions.

```powershell
node scripts/serve-world-visual-snapshot.mjs $BASE 5270 $CAND
node scripts/serve-world-visual-snapshot.mjs $CAND 5271 $CAND
```

2. From the candidate checkout run the commands below sequentially. `$CAND` and `$BASE` are the captured full SHAs. The new runner and new selector arguments are V00 deliverables. The runner must first compare BASE without overrides with candidate `off`, then `off` against each selected arm. `--arms` is a comma-separated list. `--suite` accepts `visual`, `motion` or `perf`. A missing required output or a failed assertion returns a nonzero exit code. Stop on failure, preserve partial results and run the failed job again only after repair.

```powershell
$a = 'http://127.0.0.1:5270'
$b = 'http://127.0.0.1:5271'
$out = "tmp/vegetation-response/$CAND/batch-01"
New-Item -ItemType Directory -Path $out -ErrorAction Stop
Invoke-RestMethod "$a/__worldVisualSource"
Invoke-RestMethod "$b/__worldVisualSource"
node scripts/run-vegetation-response-qa.mjs --base $a --url $b --suite visual --arms V01,V02,V03,p0 --out "$out/p0"
node scripts/run-vegetation-response-qa.mjs --base $a --url $b --suite visual --arms V04,V05,V06,V07,V08,V09,all --out "$out/visual"
node scripts/run-vegetation-response-qa.mjs --base $a --url $b --suite motion --arms V02,V04,V06,V08,V09,all --out "$out/motion"
npm run qa:ez-tree:assets
npm run qa:vegetation:lod -- --url $b --vegetationResponse all --out "$out/lod"
npm run qa:vegetation:lab -- --url $b --site B04/C01 --hour 12 --vegetationResponse all --out "$out/lab"
npm run qa:vegetation:matrix -- --url $b --vegetationResponse all --out "$out/matrix"
npm run qa:look -- --url $b --vegetationResponse all --out "$out/look"
node scripts/run-shade-breakdown-qa.mjs --arm A=$a --arm B=$b --vegetationResponse all --poses core-deciduous,core-rainforest,core-taiga,grassland --modes D00,D24 --out "$out/shade"
```

The shade runner must forward the selection to arm B only. The visual lab and matrix are exploratory diagnostics. Their RGB deltas alone cannot establish improvement. Keep their own fixed viewports for those runs. Use the new runner for matched 1600 × 900 evidence.

3. On **every acceptance machine** run three complete ABBA blocks, sequentially, with diagnostics disabled. Test `off` against `p0` first, then `off` against `all`, then verify BASE against the proposed release configuration without QA feature overrides. The pattern below is the first block example. V00 must add `node scripts/run-vegetation-response-qa.mjs --base $a --url $b --release http://127.0.0.1:5272 --suite perf --out "$out/perf"` to reproduce all blocks and routes with unique filenames, status checks, source verification and command logging. Run the release comparison only when the release fixture is ready. `--stage p0` and `--stage all` restrict this suite to the named comparison without requiring a release URL. Use the same executable, driver, browser, viewport, shader-cache state and foreground focus. No screenshots, debug nodes or concurrent analysis during timing.

```powershell
foreach ($arm in @('A1','B1','B2','A2')) {
  $mode = if ($arm.StartsWith('A')) { 'off' } else { 'p0' }
  $url = "$b/?qaEnvironmentLooks=1&vegetationResponse=$mode"
  node scripts/run-perf-qa.mjs --headed --url $url --qa chunk-cross --pose core-rainforest --density dense-forest --viewportWidth 1920 --viewportHeight 1080 --deviceScaleFactor 1 --warmup 40 --settle --settleTimeout 120 --duration 20 --gpuTimings 1 --hitchMs 16.667 --out "$out/p0-rainforest-01-$arm.json"
  if ($LASTEXITCODE -ne 0) { throw "Invalid run $arm" }
}
```

Repeat with `core-deciduous` and `core-taiga` using dense-forest, then `grassland` and `town` with the density argument omitted. Use those same poses and settings for every corresponding comparison. Add a separate `--vegetation-census` run per arm for submitted counts and overdraw. For cold start compare five fresh isolated browser profiles per arm with the same cache policy and no warmup, measuring boot to first controllable settled frame and longest shader compile from existing startup telemetry. Never clear a user's browser cache. Missing timestamp support, unfocused windows, failed settle, empty work, software adapter, unexpected retries, incompatible source or missing counters invalidate the run.

### Acceptance machines

The game ships to more than one spec, so native acceptance tracks multiple machines. `acceptance.machines` in `config/qa/vegetation-response.yaml` lists them: the RTX 4080 desktop and the RTX 5050 laptop (8 GB, hybrid with an Intel iGPU). **Interim rule (user decision, 2026-12-18):** while the desktop is unavailable (~10 days), a full pass on `laptop-rtx5050` alone (against its own `BASE` run on the laptop, under the identical thresholds) is sufficient to switch features on; re-verify on `desktop-rtx4080` when back. Thresholds are identical on all machines; never loosen one for a slower machine. Every batch names its machine with `--machine`, and every capture must record that machine's WebGPU adapter (vendor and architecture). A run on another adapter, a fallback adapter or none is rejected, because on a hybrid laptop the browser otherwise picks the integrated GPU. The QA browsers pass `--force_high_performance_gpu` for that reason. Where Playwright's Chromium cannot start, the machine row names an installed `browserChannel`. A machine is added as a row there, never as a branch in code.

### Scoring rules

The following are proposed release limits. The earlier audit's figures are historical context only. Do not loosen a threshold after seeing a failure.

- **Visual noise.** Capture three identical control repeats. On each labelled region calculate the largest pairwise mean absolute RGB difference in 8-bit output. A claimed visible change must exceed max(1 code value, 3 × repeat noise). Unchanged controls must stay within that tolerance. Require ≥256 valid pixels per required region and report each receiver separately. Empty regions are invalid. For linear quantities use pre-tonemap debug data and the explicit tolerances above.
- **Grounding.** Preserve existing look gates. At closed deciduous, tropical rainforest, temperate rainforest and taiga noon require `groundContrast ≥45` using the existing harness and shaded ground mean ≥35 on the deciduous shot. The foot/floor mean-luma ratio may fall by at most 0.05 from the matched control. Open grassland mean luma within 1% at noon. Verify no tinted interiors, glowing bark, black seams, wetness discontinuities, green snow, wall leakage, phase jumps or exposed LOD rings in the evidence gallery.
- **Motion.** Generate a QA-only reference at each recorded simulation time by averaging eight subpixel jitter samples in linear space with history disabled and the scene frozen. For each clip compute p95 absolute error in frame-to-frame luminance change relative to the reference, on the union of adjacent foliage masks. Measure edge contrast as mean absolute luminance gradient on reference edges above 0.08 linear. Compare the same pixels across arms. Report residuals in newly uncovered background separately for four frames. No increase beyond A/A noise. Invalid or noise-floor baseline means no demonstrated gain, never divide by zero.
- **Performance.** For each metric in each block compute `(B1+B2-A1-A2)/2` from run-level values. Score the median of three block deltas **per route**. Require total added GPU p50 ≤0.50 ms, GPU p95 ≤0.75 ms, CPU p95 ≤0.30 ms, frame p95 ≤0.50 ms above control, no increase in median hitch count or new visible synchronous compile misses. If BASE meets 16.667 ms frame p95, preserve it. Otherwise report the existing deficit explicitly. For cold starts require candidate medians within +2% for startup and longest compile. No new passes, draw calls at equal coverage, unbounded resources or leaked subscriptions after ten world switches. Total additional persistent GPU texture storage for this plan ≤65,536 bytes. Count actual allocations, not estimates.
- **Ambiguous timing.** If the three block deltas straddle a limit, collect two further complete blocks in the approved window and score the median of five. If still split with fewer than four passing blocks, mark inconclusive. Keep every attempt and its invalidation reason. If a grouped comparison fails, run each member alone in ID order, then cumulative subsets in the same order. Fix the earliest failing integration and repeat the original comparison. Do not claim a combined pass from isolated timings.

### Evidence, review and rollback

Use `tmp/vegetation-response/<CAND>/<batch>/` for raw outputs. Check in a compact dated report under `docs/qa/` with a machine-readable JSON summary, hashes and a small set of matched before/after crops plus motion strips under a revision-specific evidence folder. Keep large captures out of Git. Supply accessible evidence paths and SHA-256 digests. A local path that the reviewer cannot access leaves that visual check pending. Preserve the plan as the specification. Update status in the report using the IDs above. Follow repository dating and link rules when editing existing documents.

```yaml
id: V02
status: PLANNED
baseSha: null
candidateSha: null
implementationCommits: []
ownersAndCallers: []
configAndBakeHashes: {}
commandsAndExitCodes: []
cpu: {passed: null, failed: null, skipped: null}
native: {adapter: null, driver: null, browser: null, snapshot: null, viewport: null}
metrics: []
evidence: []
blockedBy: []
nextCommand: null
reviewerVerdict: PENDING
```

Each metric entry must name the gate, units, scene, arm, sample count, baseline, candidate, delta, threshold, comparison operator and pass/fail. Record all changed files, active shader consumers, binding deltas, cache keys, config overrides, resource release tests, known limitations and the exact next command. Use `PLANNED → CPU_PASS → NATIVE_QUEUED → NATIVE_PASS → REVIEWED → ENABLED`. Other outcomes are `FAILED`, `BLOCKED_BY`, `INCONCLUSIVE` and `NO_GAIN`. None permits enabling a default.

**Independent review checklist**

- [ ] Compare BASE with the proposed release SHA and map each changed owner to V00–V10. Verify the live path consumes the setting and forcing it off removes the work.
- [ ] Inspect data flow from YAML through WSC publication and material construction to the actual pixel or draw submission. Verify raw outputs, multiple material families and at least one negative test for each row.
- [ ] Recompute the limits from raw reports, including worst route, invalid runs, resource counts, active work and cold starts. Verify hashes and bake pairing.
- [ ] Review the same crops, shaded/open controls and motion strips side by side. Record a verdict and evidence reference per row. A missing image, invalid run or untouched receiver cannot pass.
- [ ] Verify all-off parity after implementation, including shader bindings, previous atlas, WSC bytes, selection defaults, recovery after disposal and no edits to unrelated systems.
- [ ] Approve V01–V03 together only after the combined gate. Then review V04–V09 individually and in their proposed combination. Keep any unproven feature and its dependent features off. If the combination changes, rerun it before release.

In V00 extend `scripts/serve-world-visual-snapshot.mjs` using the existing frozen-config override pattern. Allow `QA_VEGETATION_RELEASE_IDS` only in this test server. Parse a comma-separated allowlist of V01–V09, replace only the enabled booleans in the archived YAML before computing hashes, include the resolved list in source metadata and reject duplicate or unknown IDs. For release verification serve that candidate on 5272 in its own terminal with the exact proposed IDs, keep 5270 unchanged and verify without feature query overrides. Compare the parsed configuration hash with the proposed production settings. After independent approval, promote only that configuration and matching bake artifacts in a dedicated commit on `main`. Check the production hash and run the CPU suite again. For a regression, disable the affected feature and dependants in YAML, restore matching manifests and derived cache versions, restart to rebuild the original graph and verify `off` parity. If a full rollback is needed, revert only the promotion commit. Preserve all unrelated commits and failed evidence.
