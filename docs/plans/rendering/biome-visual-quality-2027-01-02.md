# Biome visual quality from the walking camera to the horizon

2 January 2027 · [Review baseline b86f30185](https://github.com/danielsobrado/drusniel-world-builder/commit/b86f30185012073b2fa55e0bd980845aa85c09e6) · [Project status](../../status.md)

Start with two cheap experiments. Keep the middle distance in focus and narrow natural paths. A forest should look deeper when the player can see individual trees beyond the first clearing, and a dirt track should leave room for the forest floor. Then fix the waterline and give plants, snow and rock a reason to be where they are.

The target is [painterly naturalism](../../guides/world/look-bible-2026-12-02.md). At walking height a player should recognise the country from the silhouettes, ground cover and light, even without the sky. From above, the same stands, openings and watercourses should explain the landscape. A moving camera must preserve both readings.

This plan defines the implementation order for the [14 outdoor scenes](../../../config/screenshots.yaml). Use the [lab plan](../libraries/lab-scenes-to-biomes-2027-01-02.md) for asset comparisons and exports. Its package numbers below identify shared work. Implement each feature once. Track delivery, evidence and decisions in the project status page.

## 1. Establish the control

The [0.11 pictures](../../../screenshots/0.11) come from several builds. Read the Markdown beside each picture. A screenshot score describes that image only. The [January Gauntlet](../../reports/libraries/biome-gauntlet-2027-01-02.md) predates several fixes. Its game-store comparisons used recognisable, composed images. Use those comments to find faults, not as an acceptance baseline.

| Evidence | What could mislead the next comparison | First check |
|---|---|---|
| Grassland and savanna, 3f106903b with local changes | bc03ad44c raised grass and reduced bushes in grassland. The pool may also differ on a clean build. | Recapture both. Count shrubs, check stems and establish whether the pool has a shaded water surface. |
| Desert and Stonehold mountains, 65b0c02b2 | Dunes and far-air changes landed in 62917ea1 and 76ec5e8d. | Compare dune silhouettes, wind ripples and the far ridge on current main. Check the mountains separately in snow. |
| Woods, wetland, coast and tundra, f5baf5090 | Tree spacing, flower masks, contact fade, grain, ridge shape and log seating already changed. | Keep this density as control. Distinguish reflective puddles from detached white flowers and canopy defects from camera blur. |
| Glacier, 2034990d4 | The ice material changed before this picture. Crag collision changed later in 6094c4914. | Inspect the empty slope at distance, then approach the ice and solid rock. Test silhouette and contact separately. |

For each implementation slice freeze the immediate parent as A, the changed build as B and the settings diff. If main moves, repeat both with the same intervening changes. Save A outside the reference folder before B writes it. Keep the original poses. Use a second place and another seed as holdouts, selected before seeing B. For imported worlds also use a second region with the same terrain type. Never adjust placement to screenshot coordinates.

### Order and expected return

Scores rank expected visual benefit per effort. They are estimates. XS is a setting, S a local change, M crosses several owners and L includes new baked assets. The rank is independent of dependencies. Build P0 and P1 in one development cycle with separate switches and commits so each effect can be judged alone.

| Rank | Slice | Return / 10 | Effort | Expected cost and main risk |
|---:|---|---:|---|---|
| 1 | P0.1 Walking focus | 10 | XS | Fewer taps, may expose poor distant meshes |
| 2 | P0.2 Natural tracks | 10 | XS then S | Same shader for width, extra plants on verges |
| 3 | P1.1 Water and banks, lab 5 | 10 | M | Existing optics and instances, dry-land leakage |
| 4 | P0.3 Middle-distance air, lab 4 | 9.5 | S | Shared fog arithmetic, double haze |
| 5 | P1.2 Forest floor, lab 2 | 9.5 | M | Alpha overdraw and cell turnover |
| 6 | P1.3 Conifers and snow, lab 3 | 9.5 | M | Atlas size and mesh transition |
| 7 | P0.4 Repeated vegetation | 9 | S | Redistribution at constant budget |
| 8 | P3.1 Light through crowns | 9 | S–M | Shadow shimmer and crushed shade |
| 9 | P2.1 Terrain materials | 9 | S–M | Texture bandwidth and repetition |
| 10 | P2.2 Landmarks and vegetation layers, labs 6–9 | 9 | M–L | Asset residency, collision and silhouettes |
| 11 | P2.3 Biome boundaries | 8.5 | M | Halo cost and mismatched levels of detail |
| 12 | P3.2 Rain | 8 | S | Transparent fill and temporal aliasing |

## 2. Shared implementation rules

All numbers below are first candidates or proposed guardrails unless marked as measured or existing. Store tuning in validated YAML. Preserve the existing values as the control. Give each slice an independent comparison, using existing switches first. For new switches use the existing render enhancement loader and URL override convention, with tests for precedence and invalid values. The slice IDs in this plan are labels, not working query parameters. Follow the repository's candidate-on policy and leave previously rejected features off.

### One set of environmental inputs

| Input | Existing owner | Consumers and contract |
|---|---|---|
| Terrain identity, soil, crown, frost, aridity | [Biome looks](../../../config/biome-looks.yaml), BiomeLooks and applyBiomeLooks | Keep Azgaar 0–12 and stable custom 32–254. Use rows for looks. Preserve story, map, road and water IDs. |
| Canopy, edge, slope, moisture, shelter, glade | [ForestHabitatField](../../../src/editor/stylized/forest/ForestHabitatField.js), existing forest and regional fields | Sample at canonical world positions. Share coarse continuous values with ground, foliage and placement. Keep exact slope and support checks at each foot. |
| Paths and wear | naturalTrailMath, StylizedNoiseNodes, MeadowPathSampler, PathClearanceField | One contour for terrain, grass, flowers and obstacle clearance. Preserve edited and imported roads. |
| Depth, flow, coverage, shore and exposure | TerrainWaterQueries, WaterSample, WaterAppearance, water field publication | Water kind and navigation stay authoritative. Derive visual bands only where water actually exists. |
| Sun, air, precipitation and accumulation | regionalSkyLook, sunHaze, storm fields, foliageCalibration, existing snow and moss coats | One light direction, fog colour and coverage source per effect. Weather changes appearance without moving plants or regenerating chunks. |

1. Inspect the available channels before adding storage. Use the existing chunk worker for static placement, GPU fields and TSL for visual response, and instanced draws for repeated assets. Avoid new per-frame CPU scans, readbacks, full-screen passes, reflection renders, viewport copies and texture mip chains. No GPU result may be needed for collision or gameplay.
2. Hash world seed, canonical cell, layer and stable candidate index. Use independent hash streams for location, variant and orientation. A neighbour unloading, a camera turn or a rejected plant must never reshuffle other instances. Select across the halo before clipping output to the owning cell.
3. Reuse cache revision keys. Include changed placement settings, source edits, biome definitions and prototype revisions in the relevant keys. Invalidate edited regions plus the largest affected halo, discard late work from older revisions and release resources on world or device change. Test reload, eviction and origin rebasing.
4. Keep one implementation of every asset. Import through `src/labs/`, pin the source, bake offline, record licences and append to the existing registry. Follow [variant residency](../../guides/assets/asset-startup-and-variant-residency-2026-12-31.md). Keep the previous draw set until replacements are ready. Use StreamedDrawPreparation for new pipelines and the existing WebGL fallback.
5. Record candidate, accepted, rejected by cause, drawn, dropped and uploaded counts using existing diagnostics. Use CPU placement counts and existing GPU timing facilities. Mark unavailable measurements as such. Avoid synchronous counters in the render loop.

## 3. P0 — recover depth and remove repetition

### P0.1 Walking focus

Change [walking-view.yaml](../../../config/walking-view.yaml) under `softBackground`. The walking frame uses StylizedGodRaysPostProcess and [softBackground.js](../../../src/editor/stylized/softBackground.js). A change to the cinematic post-processing graph would miss it.

| Setting | A | B |
|---|---:|---:|
| nearestMeters | 26 | 55 |
| fullAt | 2 | 3.5 |
| radiusPixels at 1080p | 4 | 1.5 |
| taps | 20 | 12 |
| highlights | 1.5 | 1.1 |

Hold reach at 260 m, settle at 2.5, look interval at 120 ms and resolution scale at 0.5. Compare both to `?softBackground=0`. At minimum focus the current full blur begins at 52 m and B reaches it at 192.5 m. Keep depth rejection, the no-ground fade and the sharp flying, editing, room and cave views. Leave dialogue cameras alone.

Check 26, 55, 100 and 193 m using the existing blur reference. Pan from a close trunk to open sky and back. Reject halos, pumping, soft interfaces or a harder tree LOD switch. If the same tree is smeared with blur off, inspect the impostor atlas and mip selection before changing focus again.

### P0.2 Natural tracks

First change only `stylizedSurface.path.naturalTrail.width` in [editor.config.yaml](../../../editor.config.yaml) from 0.038 to 0.020. Hold scale 0.018, softness 0.035, warp 0.9 and clearThreshold 0.42. Near a regular contour the full tread width is approximately `2 × width / scale`. The contour gradient floor limits that approximation at critical points.

| Sample normal through the nearby trail | A fully worn | B fully worn | B above placement threshold |
|---|---:|---:|---:|
| Deciduous | 4.22 m | 2.23 m | 4.38 m |
| Rainforest | 4.23 m | 2.22 m | 4.38 m |
| Wetland | 4.23 m | 2.22 m | 4.37 m |

These figures come from the CPU mask sampled at 1 cm intervals near the reference positions. The visible gap can be wider. MeadowPathSampler also clears 0.5 m and thins a 1.5 m shoulder. Check both the bare strip and the first upright blades.

- Retain `max(authoredRoad, naturalTrail)` in terrainMaterial. Preserve road grading, intersections, bridges, pathfinding, collision and deliberate clearings.
- If the verge remains too regular, apply a second, separately measured change. Vary natural width by ±15% over roughly 12 m using a stable shared scalar. Match CPU and TSL exactly, including coordinate wrapping. Update the conservative early-out bound with the maximum width and refresh cached path signatures.
- Reuse edgeWarp, wear, fringe and rut controls. Bias existing small litter, pebbles and root fragments toward the outer shoulder. Leave the tread empty. Darken wet soil through its wetness response. Reduce meadow clearance only on decorative paths if the comparison still shows a shaved line.
- Compare mask and clearance samples across positive and negative chunk edges, bends and authored crossings. Fail for a severed path, a stem in the clear core or any changed authored road width.

### P0.3 Atmospheric depth

First evaluate focus with the shipped haze. Then hold focus fixed and compare haze alone. Extend [sunHaze.js](../../../src/editor/stylized/sky/sunHaze.js) through regionalSkyLook. Reuse its sun-facing colour, overcast lid, exterior gate and horizon inputs. Keep sea, far terrain, impostors and vistas on the same air model.

Start with `m = smoothstep(20,105,distanceMetres)` and `f = base + max(0,0.90 - base) × m × gain` where base is the existing fog fraction. This preserves denser weather. Start gain at 0.12 for humid woods, 0.08 for deciduous and taiga, 0.04 for open grass and savanna, 0.02 for arid or icy ground. Blend the row by existing regional weights. Fade the addition to zero under heavy storms, underwater and inside. Replace 0.90 with the lower existing cap where one applies. Apply the curve once to the combined exterior fog weight, with no extra fog layer. Check that fog stays monotonic, reaches the original far limit and never exceeds the configured cap.

Require readable near trunks, a separate middle stand and a legible far ridge. Check noon, low sun, the moonlit forest and a grey storm. Reject a milky horizon, blue haze below a grey lid or a step at a portal.

### P0.4 Vegetation variation

Retain the recent tree spacing and grassland stand changes. Compare at equal candidate count and projected coverage. In ForestSpeciesRegistry, biome profiles and shrub variant rows, choose a dominant compatible family for each 12–24 m patch. Start with 70% dominant family, 25% other compatible families and 5% permitted accents. Renormalise missing groups. Preserve protected species shares, including the existing House Lab grove policy.

Within a family vary height by 0.85–1.15 of its local median within authored limits. Correlate width with height, vary yaw independently and keep colour on the biome ramp. Break repeated outline and single-stem shrubs through variant choice first. If flat leaves remain obvious at 2–8 m, compare a curved, branched near variant from the source library at equal leaf coverage. Keep distant cost unchanged. Check repeated silhouettes across three seeds, seed-head variation in meadow patches and overlap on slopes.

## 4. P1 — water, understory and snowy crowns

### P1.1 Water that meets land

**Diagnose before shading.** At the savanna pool, wetland and a second still lake, inspect canonical samples from centre to dry land. Log kind, coverage, depth, current, shore distance, published feature flags, quality tier and active reflection source. Use the existing field inputs or a developer-only visualisation. Do the same across an edited shore and chunk boundary.

1. If the centre has no water, determine whether this is a terrain stain or a missing body. Correct a generation or publication fault at its owner. Keep an intentionally dry depression dry and add a real pool control. A Fresnel change cannot create water.
2. For a valid body check the INLAND path, depth fade, normals, sky fallback and reflection visibility in [StylizedWaterMaterial](../../../src/editor/stylized/StylizedWaterMaterial.js). Verify that flow and depth optics select [RiverSurfaceShading](../../../src/editor/stylized/RiverSurfaceShading.js). Inspect a low tier separately. Test the bank first with existing reflection settings.
3. **Wet side.** Require water kind, coverage and positive depth. Preserve shorelineFadeDepth. Use the field's nonnegative shore distance for underwater plants. Use the interpolated shoreline contour and depth for a narrow optical edge. Keep the shallows translucent enough to see the bed.
4. **Dry side.** [WaterSample](../../../src/editor/water/WaterSample.js) returns zero shore distance for no water. Treat this as invalid. Reuse a valid distance-to-water query or derive nearest valid coverage contour in the existing chunk bake with a 4 m halo plus a filter cell. Interpolate crossings at coverage 0.5, measure horizontal distance in metres and reject steep banks well above the surface. Missing neighbours give no wet band until valid. Carry a valid bit or an out-of-range sentinel. Never paint from zero alone.
5. Apply the following bands as overlapping ramps, with small stable variations along the bank. A 2 m terrain grid cannot resolve a 15 cm strip by cell classification alone. Evaluate the final narrow ramp per fragment with derivative filtering from the interpolated contour. On a coarse fallback soften or omit it.

| Side and distance | Response |
|---|---|
| Wet edge to 0.15 m | Thin water, broken highlights and existing impact rings. Foam only under actual waves, flow or impacts. |
| Dry 0–0.60 m | Peak dampness near contact, easing out by 0.60 m. Try up to 15% darker linear albedo and 0.12 lower roughness through the existing wetness owner. Avoid double darkening under rain. |
| Dry 0.60–1.50 m | Broken groups of low stones, exposed roots, sedges or dry rushes. Keep open approaches to water. |
| Dry 1.50–4 m | Fade extra moisture influence into local habitat. Keep a dry savanna bank distinct from a peat bog. |
| Sheltered water | Existing AquaticPlacement depth, current and kind rules decide rooted versus floating plants. Bias candidates to eligible shallow cells before increasing counts. Keep out of fast channels, sea and ice. |

For a second optical comparison use `u = 1 - saturate(dot(normal,view))`. Compare existing `0.85 × (0.02 + 0.98 × u^5)` with `0.035 + 0.92 × u^4.2` on still inland water only. Interpolate back to the current response using the existing river current weight. Keep foam, waterfalls, visibility, frozen water and fallback gates intact. Avoid a second Fresnel factor. Inspect grazing and steep views at noon and in rain.

For the coast inspect exposure, swell, wet sand and the existing swash mask at the reference bay and an exposed coast. Break foam into short runs tied to the advancing wave. Leave sheltered bays calm. Preserve sky reflections in puddles. Follow the [ocean gates](../../queue/ocean-gpu-acceptance-todo-2026-12-25.md) before any ocean changes. Leave experimental FFT geometry and horizontal chop untouched.

**Pass** when the still surface, shallow bed and irregular bank are identifiable in a still and during a walk. No halos on dry terrain, hovering reeds, reflective cliffs, foam around ponds, cracks after an edit or changes to swimming depth.

### P1.2 Forest floor in three layers

Use [StylizedGroundDetailView](../../../src/editor/stylized/StylizedGroundDetailView.js) and its [existing visibility and detail system](../../guides/vegetation/ground-detail-drawing-2027-01-01.md). The earlier 2.5× plant and 2× debris experiment barely helped. Spend triangles on readable groups near the player.

| Layer | Full strength and fade | Placement |
|---|---|---|
| Small debris | 0–8 m, fade by 10 m | Broken sticks, needles, leaf islands and mushrooms near existing logs and roots. Use substrate shading beyond this range. |
| Ground plants | 0–30 m, fade by 45 m | Fern, oxalis, moss cushion, straw or broadleaf colonies. Start with 16 m world cells, max eight plant kinds per biome in this layer. |
| Structure | Use existing shrub, tree and debris LODs, judge out to 80 m | Young trees and fallen timber break long sightlines. Keep clearings and traversable gaps. |

- Reweight existing variants first, including `forest-fern-02`, tropicalKit and forestDebris. Add missing shapes through lab package 2 only after an equal-coverage comparison. Keep the existing per-prototype level selection and no new shadow casters.
- Use stable patch centres and a deterministic ranked subset of eligible points. Start with colonies of 3–7 plants at 0.4–1.8 m radius. Reject incompatible habitat, support, clearance and overlap before selection. Use stored log and tree proximity, never a scan over all props for each candidate.
- Prefer moss and ferns on shaded damp ground near logs and rocks, litter at roots, shrubs near edges and grass in glades. Reduce grass locally under accepted large rosettes through shared placement data. Do not suppress grass where a missing asset leaves a gap.
- Try 125 then at most 250 visible ground plants per 1,000 m² of suitable closed wood. At the upper density a full 30 m disk holds about 707 before exclusions. Include the fade annulus in the draw budget. Start at 0.7 million additional visible triangles **maximum** for the combined near layer, then lower the cap if overdraw or timing fails. Prioritise silhouette and projected area over extra small leaves.
- Build entering cells incrementally with a one-cell preparation margin. Retain the previous visible set through handoff. Use stable world-anchored thinning in the fade zone. Validate a fast turn, reverse walk, teleport and repeated eviction. Check no stale plants remain after removing a supporting log.

### P1.3 Conifer silhouettes and branch snow

First inspect a single spruce beside its impostor in clear weather, snow and thaw. Isolate missing needles from an exposed leader, texture alpha loss, wrong prototype bounds, mesh hiding and snow shading. Keep the excluded broken primary prototypes excluded. Do not solve missing needles by whitening the trunk.

1. In [canopySnow.js](../../../src/editor/stylized/forest/canopySnow.js) keep the shared ground, biome and storm supply. Compare the current whole-crown normal blend (0.65) with 0.30 for tiered conifers only. Use the existing species profile to select it. Preserve the broadleaf path. Check card back faces before accepting a change.
2. For a stronger silhouette bake two variants each of spruce, fir and pine through the Valley Lab path. Begin with level 2, retain game bark and branch attachment, and verify the exported snow pad UV marker (`uv.x >= 4` in the lab plan) against the pinned library before decoding. Isolate marked pads from normal leaf texture addressing.
3. Drive pad reveal by the existing supply with a stable per-bough threshold and a soft reveal interval. Prefer upward branches and junctions. Give undersides only frost. At zero supply hide pads completely in colour, depth and shadow. Never add a second snow field. Preserve regional snowfall triggers.
4. Bake matching bare and snow-covered atlas endpoints for affected conifers only. Blend with the same supply in TreeImpostorMaterial. Match opacity, tint, fog and coverage through transition. Check atlas capacity and eviction before expanding the species pool. If two endpoints exceed budget, use a packed snow mask on the existing atlas and repeat the comparison.
5. Run `npm run bake:valleys-trees` after library changes, then `npm run bake:impostors` for changed baked pixels. Run `npm run bake:detail-levels` after ground geometry changes and include its generated outputs. Verify manifest revisions, bounds and alpha coverage.

**Pass** when the top leader is plausible, dark needles remain between snow shelves and there is no horizontal colour cut, white tree beside an identical bare one under equal conditions, floating pad or flash at a mesh switch. Compare storm onset, steady snow, thaw and summer in motion.

## 5. P2 — give each landscape its own structure

### P2.1 Break up terrain materials

Use the existing soil, arid substrate, meadow, wear, moss and snow owners. Work in canonical metres. Start with one broad 24–64 m patch signal changing material weights, one 2–6 m signal responding to slope and shelter, and the existing close relief for grains and small cracks. Reuse sampled channels first. If needed, pack tileable CC0 noises from `assets/source-library/noise/` into one on-demand texture. Avoid per-pixel noise stacks.

Start with ±6% linear luminance and ±0.06 roughness variation on exposed substrate. Renormalise nonnegative layer weights, keep roughness in the material's range and preserve the biome hue ramp. Correlate the signals with drainage and exposure. Protect road centres, snow, buildings and authored stone. Let near detail fade into a matching macro average. Check flat and grazing angles, repeating stripes, negative coordinates, chunk borders and the far terrain handoff.

### P2.2 Landmarks and plant layers

Start by regrouping existing instances. For larger formations try one deterministic candidate per 128 m cell. Compare with candidates in neighbouring cells, keeping the highest stable priority within 80 m. Use the complete exclusion radius as the halo. Rank by local habitat, slope break and suitable space. An unsuitable cell stays empty. Check every footprint against the surface, water, settlement, infrastructure, traversal and collision data. Reuse the current solid crag rules. Only the owning cell publishes an accepted formation.

For new formations use Stone Lab exports with collision and a starting ceiling of 15k near and 2k far triangles per formation. Add smaller fragments downhill using existing budgets. For rainforest layers and new tree families follow lab packages 7–8. Use a single existing wind field for leaves, grass and seed heads. Keep distant silhouette, colour and shadow ownership coherent across LODs. Avoid hero meshes built during play.

| Terrain row | Foreground signature | Middle distance and negative space |
|---|---|---|
| 0 Marine and coast | Wet rock, shells, driftwood above swash | Exposed shelves and stacks, sheltered reaches with no foam |
| 1 Hot desert | Fine wind-aligned ripples and lee deposits | Asymmetric dune groups and weathered sandstone. Keep open sand between ridges. |
| 2 Cold desert | Frost fractures, gravel and sparse dry tufts | Wind-scoured mineral flats and low broken ridges |
| 3 Savanna | Grass islands, occasional termite mounds, bare drinking approaches | Flat-topped acacia groups, dry channels and long gaps |
| 4 Grassland | Rye, fescue, seed heads and small flower patches | Wind bands across open meadow, occasional shrub groups at edges |
| 5 Tropical seasonal forest | Dry litter and seasonal broad plants | Interrupted canopy and bright openings following moisture |
| 6 Temperate deciduous | Flared oak roots, litter, fern and bluebell islands | Irregular mixed stands around glades, broken paths of light |
| 7 Tropical rainforest | Large leaves, buttresses and vines | Emergent giants over a middle canopy and young trees. Preserve mist and small sky windows. |
| 8 Temperate rainforest | Mossed logs, fern fans, oxalis, needle litter | Layered fir and spruce, damp hollows with open routes |
| 9 Taiga | Straw, young spruce, needle beds, drifts at sheltered roots | Tiered conifers, occasional gaps, broken branch snow |
| 10 Tundra | Lichen, exposed stone, low scrub in sheltered pockets | Preserve the strong snow-rock contrast. Let wind reveal rock along crests. |
| 11 Glacier | Dirty compressed ice, fracture seams, moraine chips | Group weathered blocks at slope breaks. Seat ice fronts at steep edges or water. Keep traversable snowfields. |
| 12 Wetland | Exposed roots, sedges, duckweed and lily groups | Cypress or willow stands with reflective channels between them |
| 32 Stonehold badlands | Pale deposits at cliff feet and broken scree | Bedded mesas and broken canyon walls following local climate |

For other custom rows inherit the configured surface and habitat traits. Verify the actual terrain at each camera. A mountain view may cross several biomes. Glacier cracks are shallow material cues unless collision, navigation and terrain geometry all support a real opening.

### P2.3 Borders and aerial continuity

Audit existing blending before widening anything. [BiomeFieldBlur](../../../src/editor/world/BiomeFieldBlur.js) already uses a triangular radius of five cells, ±10 m at the current tile size. Feed missing continuous channels through the same kernel and chunk halo. Compare point queries with baked results. Blend soil, litter, density and snow weights, never IDs, water kinds or game rules.

Select transitional species by stable weighted choice among eligible neighbours. Keep hard exclusions for ice, open sea, roads and climate limits. Use the same distribution in distant coverage and impostors. Test the deciduous–grassland, taiga–tundra, glacier–tundra and wetland–dry borders from the ground and at 60 m. Require no straight density line, halo of wrong plants, colour jump, double population or change to stored map IDs.

## 6. P3 — light, weather and finishing

### P3.1 Directional light and canopy shadows

Start from [foliage calibration](../../guides/vegetation/foliage-lighting-2026-12-01.md). In `stylizedSurface.trees.foliageCalibration` compare leafSunFleck 0.35 and 0.45 with scale 0.9 and threshold 0.5 held fixed. Compare a second arm changing only leafShadowTransmittance from 0.15 to 0.18 if the understory loses detail. Leave leafShadowEdge at zero. Use the existing sun shadow plus a single canopy term. Keep all foliage layers, proxy crowns and impostors on the same sky fill and transmission model.

- At clear noon compare groundContrast, shaded median luma and hue against the [look bible](../../guides/world/look-bible-2026-12-02.md). Its draft guides are 45 contrast under canopy, 70 in open ground and shaded luma around 35 at 480×270. Preserving shaded colour takes precedence over a contrast score.
- At dawn verify one consistent low sun across grass tips, trunks and ground. Keep existing wind phase on neighbouring patches. At dusk preserve the rainforest mist and warm shafts. Under cloud reduce directional contrast with the existing cloud response.
- At night compare sky gaps, moon-facing edges and the walking route. Try at most 5% more directional sky fill through the night look if silhouettes merge. Protect the dark floor, stars and fireflies. No global exposure lift.
- Reject crawling sun flecks, glowing leaf backs or shade applied twice. Check fast turns, a sunlit clearing seen from shade and outdoor-to-indoor adaptation. Rebuild impostors if baked calibration changes.

### P3.2 Rain that fits the scene

Use [weather-effects.yaml](../../../config/weather-effects.yaml) and the existing rain system. Keep counts, fall speed, wind, splash events and water rings fixed. First compare rain opacity 2 versus 1.6. Independently shorten the near layer from 0.50–0.90 m to 0.35–0.65 m and the far layer from 2–4 m to 1.5–3 m. Keep the middle layer as control. Judge from still frames and normal-speed clips before combining.

If lines still read as a screen overlay, derive streak direction from current wind and fall velocity, vary length with a stable instance seed, soften near-camera entry and use the existing fog response for distant sheets. Keep rain out of sheltered interiors. Confirm no rain draws at clear level, no extra particles, no clipping behind silhouettes and no wetness or splash change during a visual-only comparison.

## 7. Verification and rollout

### Evidence by scene

Each row names a defect to remove and something valuable to keep. For one change use at most four poses including the control. Run the complete outdoor set and the wider 24-pose matrix only at a combined milestone. Use the same scene names as the [capture manifest](../../../config/screenshots.yaml).

| Reference | Primary check | Preserve |
|---|---|---|
| forest-deciduous | Irregular leaf banks and readable middle crowns | Walkable trail and lit glades |
| forest-rainforest-dusk | Narrow tread and more than one canopy height | Warm backlight and mist |
| forest-temperate-rainforest | Fern groups, moss and supported log ends | Open pockets and ground readability |
| forest-taiga-snow | Needles between branch snow, stable distant trees | Soft storm depth and snow cover |
| forest-from-above | Blended borders, stable stands on descent | Glades and recognisable region boundaries |
| forest-night | Separate trunk silhouettes and readable route | Darkness, stars and fireflies |
| grassland-morning | Distinct shrub silhouettes, knee-high stands and low-sun direction | Open horizon and wind movement |
| savanna | Reflective centre, shallow shelf and irregular bank | Dry grass, open approaches and long sightlines |
| desert | Varied ripple scale, dune relief and separated ridge | Large areas of bare windblown sand |
| wetland-rain | Broken plant colonies, exposed roots and visible channels | Rain rings and reflected sky |
| coast-storm | Moving contact line where exposed, quiet water in shelter | Existing sea and grey cloud lid |
| tundra | Patchy wind exposure, rock contact, no new creases | Original snow-lit slope and rock silhouettes |
| glacier | Recognisable glacial structure at walking height | Weathered opaque ice and safe footing |
| stonehold-mountains | Scree at slope breaks and layered valley walls | Scale, wildlife visibility and navigable floor |

### Checks with each code change

1. Validate config types, bounds and missing-row defaults. Run focused Node tests, `npm run qa:environment:cpu` and `npm run test:fast`. Follow [repository test scope](../../../AGENTS.md) for shared changes, including `npm test` when required. Use `npm run audit:placement` for placement changes. No GitHub Actions.
2. Add fixtures for focus falloff, mask parity and crossing clearance, dry and edited shore samples, snow endpoints, negative-coordinate cells and cross-border kernel equivalence. Assert stable accepted IDs after reverse traversal, unload and reload. Test zero-capacity fallback, missing variants and stale revisions. Use fixtures for behaviour and explicit contract tests for shipped settings.
3. Record any changed bake commands, registry revision and generated manifest. Verify a fresh install can load them. A missing asset must keep the last safe representation and report the affected asset once through the existing logger.
4. When a slice has an implementation SHA, add the exact A and B, switches, servers, commands, preconditions and pass criteria to the [local queue](../../queue/long-run-queue-2027-01-02.md). Reuse results from items 119, 121 and 122 only for their stated changes. They cannot establish the cost of these additions.

### Local visual run sheet

Use the queue when the PC is released for headed, timed or long runs. Check for stale QA processes first and clean up the servers and browser profiles owned by the run on every exit. Keep the user's browser untouched. Follow the [performance guide](../../guides/qa/perf-qa-2027-01-01.md) and [flicker guide](../../guides/qa/flicker-qa-2027-01-01.md).

For reference updates start `npm run dev` on the tested checkout, then choose one applicable line. These commands write versioned JPEG and Markdown pairs. Preserve A separately. Include affected references with the visual change as specified by the repository.

```sh
npm run screenshots -- --only grassland-morning,savanna,desert,stonehold-mountains
npm run screenshots -- --only forest-deciduous,forest-rainforest-dusk,grassland-morning,coast-storm
npm run screenshots -- --only savanna,wetland-rain,coast-storm,desert
npm run screenshots -- --only forest-temperate-rainforest,forest-taiga-snow,forest-deciduous,tundra
npm run screenshots -- --only forest-from-above,glacier,stonehold-mountains,forest-night
npm run qa:flicker -- --list
```

Select actual IDs from the flicker list for `npm run qa:flicker -- --only <scene>`. If missing, add fixture rows. Use `qa:world:visual` and `qa:look` for matched clean images, `qa:biomes:appearance` and `qa:biome-surface` for the terrain sweep, and `qa:vegetation:lab`, `qa:vegetation:lod` and `qa:vegetation:matrix` for foliage. Use their own fixture IDs. Do not assume screenshot names are valid in other runners.

Capture the same camera, lens, seed, time, weather, wind phase, exposure, asset pins, history, viewport and render scale. Confirm grass and foliage are resident after each cut. Check raw frames and clips with a walk forward and back, rapid pan, LOD crossings and a teleport return. Keep the 1920×1080 references separate from native RTX 4080 1440p timing, laptop evidence, WebGL compatibility and software smoke checks.

### Blind review and timing

Use the [visual Gauntlet](../libraries/lab-integration-visual-gauntlet-2026-12-30.md). Take three control repeats to estimate capture noise. Keep anonymised lossless X/Y pairs and equal-length clips. Three independent reviewers see only the goal and anonymous media. Shuffle sides by scene and reviewer. Include one identical pair and a reversed repeat. Save all ballots, replace invalid ones before revealing the key and compare the winning game build against a matching lab view separately.

> Judge these two playable landscapes at normal viewing size first. Which better communicates the terrain, depth and a plausible route? Give X, Y or tie. Score each from 0 to 10 for shape, vegetation, light, material, atmosphere, cohesion and placement. Score motion and stability only with clips. Cite two visible locations, the largest remaining distraction and any loss of gameplay readability. Mark missing evidence N/A. Do not infer the implementation.

A visual pass needs at least two of three votes for B on each targeted view, median target score at least 8/10, no unresolved blocker and no majority loss on a control. Report mixed results by biome. A better picture alone does not establish performance.

Example frozen forest run from the project harness. The example uses the review baseline and port 5271. Substitute the frozen A and B commits and an available QA port. Run the server in a separate terminal. Use the identical command for the paired baseline.

```sh
node scripts/serve-world-visual-snapshot.mjs b86f30185012073b2fa55e0bd980845aa85c09e6 5271
npm run qa:perf -- --headed --url http://localhost:5271/ --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --gpuTimingBurst 16 --pose core-rainforest --vegetation-census
```

- Predeclare frame p95 as primary. Run matched A1 B1 B2 A2 in three blocks for each affected route. Keep cold and warm profiles separate. Include forest, grassland, shore, town approach and indoor return as applicable. Never average away a slow biome.
- For each lower-is-better metric calculate `gain = mean(A1,A2) - mean(B1,B2)` and `noise = max(abs(A1-A2),abs(B1-B2),timerResolution)`. A speed win needs gain above noise in all three blocks. Extend ambiguous cases once to five blocks and require four wins. Missing GPU timings leave the GPU verdict open.
- Record GPU p50/p95, CPU p95, frame p50/p95/p99, worst frame, hitches above 16.667 ms, boot, readiness, chunk builds, uploads, draws and triangles by pass, overdraw, retained memory and shader compilation. Require zero new walking compiles, zero capacity drops including `forestInstancesDroppedByCapacity`, no readbacks added and no regression beyond noise on controls, tails or retained memory. Keep stricter existing budgets.
- Distinguish a visual preference within budget from a common default proven faster in every affected region. Use the Gauntlet decision table for lab parity, regional wins and inconclusive results. A known failure disables the smallest failing change. Preserve a measured win elsewhere.
- Roll back by restoring the affected YAML control or disabling its individual feature. For baked changes restore matching pins, atlas, manifest and cache signature together. Recheck the failed pose and one neighbour. Repeat the combined pass after individual wins to catch interactions between focus and haze, moisture and plants, or snow and foliage.

For each decision record A/B SHAs, adapter and driver, commands, seeds, active switches, configuration and asset hashes, raw evidence paths, vote split, worst scene, timing spread, decision and rollback value. Store evidence under the dated QA folder, conclusions in a dated report and the delivery state in [project status](../../status.md).
