# Vegetation cohesion plan

Grass, ground plants, shrubs and tree crowns should read as one living surface
in every biome, hour and weather. The [look bible](../../guides/world/look-bible-2026-12-02.md)
already states the target; this plan is how the vegetation layers get there,
from what the 2026-12-02 captures measured.

## Closeout (2026-12-05)

The holistic rendering audit (pinned at `f37178cc`) is complete: every phase landed and its
timed check ran with the PC free, results in the [long-run queue](../../queue/long-run-queue-2026-12-26.md).

| Phase | Landed | Check |
|---|---|---|
| 0 Trustworthy measurement | diagnostics hold their light, frozen cloud/wind clock, D-mode channels, `run-shade-breakdown-qa.mjs` | item 15 rerun |
| 1 One canopy owner per term | canopy sky visibility shared by terrain and props; dapple `cb13d1d2`, closed-canopy flecks (1c) | `groundContrast` ≥ 45 at the closed stands |
| 2 Understory profiles and proxies | family profiles, leaf-card lobes `7e12e1dd`, placement `0d430e04`, card proxies `775303ea`, winter stems `fe5752ce`, gallery gates `23db6bcb` | items 21, 27; LOD gallery 405/405 |
| 3 Ramps and shared fields | `vegetationRamp` `e2051f02`, border determinism `b025b5f1`, wet bank (no new channel), one atmosphere incl. rings `d14e73fa` | items 22, 32 |
| 4 QA matrix and overdraw | release matrix `e3017a7d`, census `d2048ea3`, per-family GPU cost `36a46990`, foot/floor gap | items 23, 28 |
| Follow-ups from review | impostor rebake `55ad8ee8`; crown-shade rims `5b2a309e` and understory rows `11b80acd` | items 31, 32 |

Measured end state at the closed deciduous stand: foot/floor 0.85, understory L62 S0.31 against
crowns L63 and floor S0.33, chunk-cross GPU p50 3.42 ms. Not adopted after measurement: cutout
edge air (no visible change at 0.18) and depth of field (invisible at its 130 m start).

## What the captures showed

- **Each layer owns its colours and its light.** Grass blades, shrubs and crowns
  each have their own sky fill, wrap, transmission and shade terms, so the same
  sun and sky land differently on each. In shade the differences compound.
- **Shrubs ignored the biome ramp.** The leaf mask needed `g − max(r, b) > 0.06`
  in linear light; the shrub atlases paint muted sage and olive, so 5–45 % of
  their leaves were graded and the rest kept their authored colour, a different
  green per species (fixed in `36bc7871`, chromaticity mask).
- **Shade is stacked, not budgeted.** Under a closed canopy the floor got about
  1:6.6 of the sun before the multiplicative terms (shrub foot × 0.86 under canopy,
  crown interior down to 0.45, contact AO, forest-floor tone) took it to about
  1:9. The fill knobs (`sharedFill`, `understoryFill` × 2) moved the shaded
  floor by 2 luma: the darkness is in the chain, not one constant.
- **The palette is swatches, not gradients.** A biome is a grass `base` and `tip`
  plus separate soil, litter and canopy colours. Lifting the darkest rows (wetland,
  rainforests, taiga) raised the frame by only 1–3 luma.
- **Night and weather hid the rest.** The night grade's 2.5× blue lift and the
  missing moonlit sky fill flattened every night frame; rain had no eye
  adaptation and dry blades on wet ground (fixed in `e576a303`).

## Practice this follows

- **One gradient, many layers.** Stylized foliage scenes reuse the grass gradient
  as the base colour of the other plants ([80.lv, trees, bushes and flowers](https://80.lv/articles/setting-up-trees-bushes-and-flowers-for-a-stylized-3d-environment?amp=1));
  Ghost of Tsushima's grass is a gradient along the blade mixed with a clump colour
  and the albedo ([reimplementation notes](https://cainrademan.github.io/Unity-Grass/),
  [GDC talk](https://gdcvault.com/play/1027214/contactUs)).
- **World-space colour unifies sets.** A world-space overlay or gradient keeps
  assets from different sources in one family ([Verdant Realms](https://gamesartist.co.uk/verdant-realms/),
  [chaparral scene](https://80.lv/articles/creating-a-stylized-chaparral-environment-in-ue4/)).
- **Aggregate normals light a canopy as a volume.** Per-leaf normals under plain
  diffuse read as noise; an aggregate canopy normal blended with the leaf's own
  gives shape ([DreamWorks, Peterson and Lee](https://research.dreamworks.com/wp-content/uploads/2018/07/0454-peterson-Edited.pdf),
  [SpeedTree leaf lighting](https://docs.unity3d.com/speedtree-modeler/manual/lighting-leaves-and-fronds.html)).
- **Shade must stay predictable.** Shadow hue and value that swing between foliage
  clusters erase depth cues ([foliage readability](https://gamineai.com/blog/stylized-foliage-readability-top-down-games-color-script-rules-hold-up-motion-2026)).

## Principles

1. **A biome is one gradient.** Each biome defines a multi-stop ramp, from soil
   and litter through grass root and tip to shrub and crown shade and light. Every
   layer samples it by its own parameter (height in the plant, light exposure,
   distance) instead of owning swatches. Full gradients leave room for variety
   without each layer inventing a palette.
2. **Textures give shape and value; the ramp gives hue.** Albedo luminance and
   cutout come from the asset, hue from the ramp, protected accents (blossoms,
   berries, bark, stone) excepted (look bible rule 1).
3. **One foliage light model.** Grass, ground plants, shrubs and crowns share the
   sky fill, wrap diffuse, transmission and an aggregate (puff) normal, with
   per-layer weights only where the shape differs.
4. **One shade budget.** Shade depth comes from the sun's shadow and one canopy
   visibility term, applied once and bounded below, so shaded vegetation keeps its
   hue family and a readable value.
5. **One world-space variation field.** Lush and dry patches, clump tint and
   wetness come from the same field for ground, grass, shrubs and crowns.
6. **Measured, not eyeballed.** Each principle has a number in `qa:look` or an
   asset check, run on the lab cameras across biomes, hours and weather.

## Phases

| Phase | Work | Done when |
| --- | --- | --- |
| 1. Crowns | Crown colour from the biome gradient: top-lit to shaded interior and underside, with a natural value and hue transition; tune through `foliageCalibration`, rebake impostors if a baked key changes. | Crown top/underside value ratio and hue spread within targets at the lab sites; near, proxy and impostor agree. |
| 2. Shared light model | One shading function for grass, shrubs and crowns (fill, wrap, transmission, aggregate normal). | Grass, shrub and crown in the same light measure the same value for the same albedo. |
| 3. Shade budget | Replace the stacked darkenings with one canopy visibility term and a floor. | Shaded vegetated ground ≥ the draft shade floor; `groundContrast` still ≥ 45 under canopy. |
| 4. Biome gradients | Replace `base`/`tip` pairs, soil, litter and canopy swatches with one ramp per biome; derive the rest. | Every grass biome has a ramp; the biome contract checks it. |
| 5. Gates | Per-layer metrics in `qa:look`; the leaf audit (`tmp/understory/leaf-audit.mjs`) as an asset test. | New assets and palette edits fail fast when they break a rule. |

Each phase lands with before/after captures at the same lab cameras (noon, golden
hour, night, rain) against a frozen snapshot of the commit before it.

## Forest floor shade chain (static audit, 2026-12-04)

Item 15 of the [long-run queue](../../queue/long-run-queue-2026-12-26.md) has not run, so which of
albedo (D01), direct light (D16) or indirect light (D17) owns the darkness under a closed
canopy is still unmeasured, and nothing below has been tuned. This is the chain as the code
at `6c2d6ca5` stacks it, for a closed stand (`forestFloor` = 1, canopy = 1) and a trunk
patch (`contactShade` ≈ 0.6). Factors are multipliers on value; hue swaps are noted.

| # | Term | Where | Closed canopy | Applies to |
| --- | --- | --- | --- | --- |
| A1 | Forest-floor tint toward `groundCoreColor` (mixed with the meadow root × 0.78) | `terrainMaterial.js`, `groundStrength` 0.38 | hue swap; linear luma of `#4b5a3a` ≈ 0.09 | terrain albedo |
| A2 | Leaf litter toward `litterColor` | `terrainMaterial.js`, `litterStrength` 0.78 × texture B | hue swap; `#6e5435` ≈ 0.10 | terrain albedo |
| A3 | Duff: `mix(dull · duffValue, earth, 0.5)` | `contactShade.js` `duffValue` 0.7, weight `smoothstep(0.02, 0.35, contact)` | ≈ × 0.75 at a trunk | terrain albedo |
| A4 | Contact darkening | `contactDarken` 0.2, `smoothstep(0.1, 0.6, contact)` | × 0.80 at a trunk | terrain albedo |
| A5 | **Floor**: `max(color, open · shadeFloor)` | `shadeFloor` 0.55 | bounds A1–A4 at ≥ 0.55 of the open ground | terrain albedo |
| A6 | Height shade | `HEIGHT_SHADE_SCALE` | elevation only, not canopy | terrain albedo |
| D1 | Sun shadow | `sky.shadowIntensity` 0.45 | direct × 0.55 in shadow, once | every lit surface |
| I1 | Forest-floor sky fill **added** | `groundFillLight`, `FOREST_FLOOR_FILL` 0.62 × canopy | + albedo · sky · 0.62 | terrain, meadow blades, cards, object feet in the contact band |
| I2 | Sky fill occlusion | `WorldSurfaceAmbient.js` `AMBIENT_CANOPY_OCCLUSION` 0.55, `AMBIENT_CONTACT_OCCLUSION` 0.35 | sky × 0.45, × 0.29 at a fully occluded foot | rocks, bark, shrubs (not terrain) |
| I3 | Ground bounce under canopy | `BOUNCE_UNDER_CANOPY` 0.45 | bounce × 0.45 | same receivers as I2 |
| V1 | Per-instance canopy shade | `ForestFloor.js` `CANOPY_SHADE` 0.28 | × 0.72 | non-foliage ground detail (logs, roots) |
| V2 | Shrub foot shade | `understoryFootShade`: foot 0.86 − 0.26 · contact, × (1 − 0.14 · canopy) | × 0.52 at the foot, × 0.86 above it | shrubs, tall ground plants, bush proxies |
| V3 | Crown interior | `crownInteriorFloor` | down to × 0.45 inside a 0.5 m+ shrub | shrubs, bush proxies |

What the chain shows without a capture:

- **Terrain albedo is already bounded.** A5 caps A1–A4 at 0.55 of the open ground; A3 and A4
  alone would reach about 0.6, so trunk patches sit on the floor, and A1/A2 are hue swaps
  of roughly equal value. Further albedo tuning moves the floor little, as the 2026-12-03
  partial A/B found (< 3 %).
- **Canopy is counted twice for objects and not at all for the terrain's sky.** The terrain
  gets the scene sky unoccluded plus I1, while rocks, bark and shrubs on it lose 55 % of the
  sky (I2), and V1/V2 take a further 0.72–0.86 for the same canopy. So a log or a shrub's
  foot reads darker than the floor it lies on; phase 3's "one canopy visibility term" should
  be I2 applied to every receiver, terrain included, with V1 and the canopy part of V2
  removed rather than retuned.
- **Direct light is the likeliest owner.** The `shadowIntensity` note records a 2026-12-03
  ablation at the wetland pose: doubling the sky took the shaded floor from 26 to 30, no
  shadow took it to 59. That points at D16, not D17, but it is one pose and not the A/B
  item 15 specifies; confirm there before acting.

**Measured 2026-12-04 (queue item 15, `74061f83`, noon):** floor luma, bottom 30 % of the
frame, closed deciduous stand against open grassland — final 43 vs 103–108, albedo (D01)
86 vs 118 (× 0.72), direct (D16) 36–39 vs 101–106 (× 0.36), indirect (D17) 19 vs 21
(× 0.88). Direct light owns the darkness; albedo is a lesser share and the sky fill barely
drops under canopy, confirming both findings above. `groundContrast` there is 24–27 against
the ≥ 45 target, with or without the 2026-12-04 pieces.

Phase 3, now that item 15 has numbers: one visibility `V = 1 − k · canopy` on the sky fill of
every receiver (I2's term, terrain included; I1 then becomes the floor's share of it), sun
shade from D1 alone, A5 kept as the floor, V1 and V2's canopy factor removed, and
`groundContrast` ≥ 45 checked at the closed-stand pose.

**Phase 1 landed 2026-12-04 (audit plan, one canopy owner per term).** Albedo no longer carries
canopy: V1 (`CANOPY_SHADE`) and V2's canopy factor are removed. Sun under canopy is owned by
D1 plus leaf transmittance τ (`leafShadowTransmittance`), now applied to the terrain and the
meadow too, gated by the floor's own forest-floor canopy, so a closed floor's shadow is
`1 − (1 − s)(1 − τ)` like the props on it. Rocks keep I2 with G1, whose cap is a min, not a
second product; no new `canopyLightContext` module was needed. Matched-site breakdown
(frozen clock, HEAD `53e473dc` vs candidate):

| Pose | D00 | D01 | D16 | D17 | D19 |
| --- | --- | --- | --- | --- | --- |
| core-deciduous | 42.9 → 45.6 | 85.4 → 85.4 | 29.9 → 32.9 | 18.8 → 18.9 | 158.9 → 167.6 |
| grassland | 109.1 → 109.1 | 117.8 → 117.8 | 98.3 → 98.3 | 21.3 → 21.3 | 137.0 → 137.0 |
| core-taiga | 52.6 → 53.0 | 86.3 → 86.5 | 32.7 → 33.4 | 25.3 → 25.3 | 163.3 → 169.2 |
| core-rainforest | 58.2 → 60.8 | 96.9 → 96.9 | 41.8 → 44.7 | 23.5 → 23.5 | 141.4 → 149.3 |

The terms moved only where they should, but `groundContrast` at the closed stand stayed 27
(target ≥ 45): the floor was consistent, not yet readable — met on 2026-12-05 by item 1c below. Contrast needs the floor's
own value structure (litter, sun-fleck, A5), not more brightening. Open: D19 (shadow only)
reads brighter under canopy than in the open, so it may not isolate crown shadows; check
before using it as a gate.

## Audit phases 2–4 (2026-12-04)

| Item | Outcome |
| --- | --- |
| 2.1 Foliage family profiles | One row per shrub family in `flora/shrubFamilyProfiles.js`: lobes, silhouette class (mound, open, cane, fern, low, stick), crown-normal and volume weights. Same values as the three tables it replaced (`912177ad`). |
| 2.2 Leaf-card lobes | Lobes weighted by each card's alpha-kept share (`7e12e1dd`); queue item 21. |
| 2.2b Proxy placement | Fitted lobes placed unstretched in the shrub's own space; four open plants' lobe radii trimmed from the gallery: bush proxies 16 → 22/26 (`0d430e04`). The four shrubs five lobes cannot draw (`bush.glb`, palm shrub, ocotillo, meadow scan; IoU 0.15–0.37) take a leaf-card proxy instead: their own largest cards up to 75 % of the card area, in the near material (`lod/bushCardProxy.js`): IoU 0.65–0.87, luma 0.99–1.08, 26/26 bush proxies pass; +0.08 ms GPU on chunk-cross (queue item 27). |
| 1b Sunflecks | Crown gaps reach a closed floor as fbm dapple (`leafSunFleck`, `cb13d1d2`): stand ground contrast 27.3 → 28.4, rainforest 46.8 → 50.1. Narrow flecks blurred out and the global shadow intensity capped fleck/shade near 1.5×. |
| 1c Closed-canopy dapple | Wide flecks over about a third of the floor (`leafSunFleckScale` 0.9, `leafSunFleckThreshold` 0.5), crown shade between them deeper than a wall's (`leafShadeDepth` 2.2, only where the canopy is known), lighter broadleaf litter: deciduous stand `groundContrast` 28.6 → 48.3 with the shaded ground mean 42.7 (≥ 35); rainforest 50 → 66, temperate rainforest 47 → 63, taiga 45 → 48; grassland, wetland, glacier unchanged; perf identical. Queue item 26. **Gate met.** |
| 2.3 Winter stems | Proxy luma 0.93–0.98 of near (`fe5752ce`). |
| 2.4 Gallery gates | Luma, area and IoU bands per proxy kind (`23db6bcb`); `proxy-bounds` now asks fitted and card proxies to stay inside the shrub's box and cover ≥ 0.6 of each axis, exact fit only for hand-laid lobes. The gallery frames near and proxy from one camera, which is the swap compared at equal size; no moving swap-distance capture was added. Tree proxies are never drawn in play: `lod.tree.proxyRadius` equals `meshRadius` (1), so trees go near → impostor and the proxy is only the missing-atlas fallback. While that holds the gallery reports their bands as advisory (`treeProxyFallbackOnly`) instead of failing on 20 of 40 meshes no player sees. |
| 3.1 Vegetation ramp | Optional `vegetationRamp` (shadow, body, sun) per biome row; body is the crown hue, shadow/sun the plants' stops; absent, identical (`e2051f02`). No `dry`/`wet` stops: nothing would read them yet. |
| 3.2 Boundary determinism | Border candidates read the same tree-base cue from either manifest; the cached habitat field is query-order independent (`b025b5f1`). Rocks stay owner-chunk only by design (`StylizedGroundDetailView` shortcut). |
| 3.3 Wet-bank field | No new channel: all three WSC textures are full. Bank wetness is already one field — the bake's `wetnessShoreline` darkens and roughens the terrain, flows into the WSC albedo and roughness every prop blends at its seam, and the placement `water` cue reads the water distance field from the same water cells. |
| 3.4 One atmosphere | Impostors bake unlit (`colorNode` only), so no haze is baked in; near crowns, impostors, shrubs, terrain and meadow all take scene fog once plus the same `treeAir()` in-scatter once. Eyes check: the release matrix's near and air views. The medium and far terrain rings now take the same `groundAirEmission` and a storm's snow cover (`TerrainRingStormSnow.js`), so near, rings and macro backdrop agree; within 1 luma at the fixture, 0 ms (queue item 32). Depth of field was tried for softening LOD swaps: invisible at its 130 m start, ~0–1 ms, stays off; rebaked impostor atlases with the mip filter landed (`55ad8ee8`). |
| 4.1 Release matrix | `qa:look --matrix`: biomes 1–12 and 32 × dawn/noon/dusk/night × their weather, water edge, far canopy view (`e3017a7d`). Biome transition: `edge-deciduous-grassland`, a deciduous litter floor running into open grassland, × four hours, clear and rain, 8/8 pass on `9bcfd6e3`. |
| 4.2 Overdraw census | `--vegetation-census` and worst-case poses (`d2048ea3`); queue item 23. Per family it reports draws, instances and alpha-tested screen layers; GPU time per family by ablation (`run-vegetation-family-cost.mjs`, queue item 28): trees 0.2–1.75 ms, bushes 0.5–0.8, grass 0.06–1.3, ground detail 0.8–1.2. |

## Crown-shade dapple and leafy rims (2026-12-05)

Midday forest captures showed crown shadows as flat, uniformly dark blobs with crisp
round edges. From the code: near crowns cast into one 2048 px cascade over 120 m (about
12 cm a texel), the thinned 25 cm crown cells blur under PCF into solid silhouettes, and
on the receiving side the fbm flecks were analytic, on `positionWorld.xz` only.

- **Flecks from the noise library, along the sun.** The world-noise texture gains a sixth
  layer, `shade` (R `super-perlin-02` crown gaps, G `grainy-02` and B `perlin-03` leaf
  breakup), packed by `scripts/pack-noise-textures.mjs`, loaded on idle like the other five;
  the terrain reads it through its family atlas, no new sampler. `sunFleckField` samples R
  instead of evaluating fbm (fbm stays for a material without the atlas), and every receiver
  projects its position down the sun by its height over the floor (`sunProjectedXZ`), so a
  shrub, a fern and the ground under them read the same crown gap.
- **Leafy rims.** `leafShadowEdge` (metres, live 0.3) moves the crown shadow's lookup along
  the receiver's surface by the G/B breakup (`receivedShadowPositionNode`): the inside and
  outside read the same texel as before, only the rim breaks into leaf clusters. Same
  canopy gate as the shade depth, so a house's or a rock's shadow on open ground is unchanged.
- No new pass, light, tap or shadow budget. Tests: `test/understory-shadow-transmittance.test.js`
  (no canopy → lookup unchanged; slope offset stays in the surface; sun projection; threshold).
- Measured in [queue item 31](../../queue/long-run-queue-2026-12-26.md): passes; chunk-cross GPU p50 3.42–3.43 ms against 3.43–3.49 before.

## Understory tone in crown shade (2026-12-05, static trace)

Shrubs, ferns and broadleaf plants read brighter, more saturated and more evenly lit than
the floor and trees around them. Term by term under a closed canopy, against the floor:

| Term | Understory | Floor | Same? |
| --- | --- | --- | --- |
| Sun (D1, τ, shade depth, flecks) | `applyCanopyGatedLeafShadowTransmittance`, WSC canopy | same, forest-floor canopy | yes; flecks now sun-projected for both |
| Sky fill | own fill, capped by `groundLight` to `min(own, groundFill(albedo))` | `groundFillLight` I1 | yes (capped) |
| Scene IBL | unoccluded | unoccluded | yes |
| Air in-scatter | `treeAir()` once | `sky.groundAir` once | yes (3.4) |
| Wrap, rim, transmission | on the shadowed sun only | none | proportional to sun, scale with shade |
| **Albedo value and saturation** | authored green through the biome ramp; biomes 5–7 have **no** `understory` look row (saturation 1), 8 has 1.05 | litter, duff, shade floor A1–A5 | **no** |

So the term that differs is albedo, the look rows: the forest biomes left the understory
at full authored saturation. A candidate (`understory` rows for 5–8, tone 0.9–0.92,
saturation 0.82–0.88) was measured in
queue item 31 (understory L62 S0.31 against floor S0.33, crowns L63) and landed as `11b80acd`; `run-shade-breakdown-qa.mjs` now prints each family's mean luma
and saturation (`familyTone`, from the D24 mask) so the shrub, floor and crown values sit in
one row.

## Landed 2026-12-04 (checked the same day, queue items 21 and 22)

| Piece | Commit | Check |
| --- | --- | --- |
| Shrub proxies keep the near shrub's leaf layout: 5 lobes fitted offline per GLB, 100 triangles | `0c3af317` | queue item 21 |
| Ground flora picks species by `rock`, `slope`, `elevation` and `moisture` microhabitat channels (config rows; density unchanged) | `6c2d6ca5` | queue item 21, `qa:perf` A/B |
| Boulders: canopy grows their own moss further, bare tops take the floor's litter | `d5ddd86e` | queue item 22 |
| Trunks: canopy grows bark moss thicker and higher | `237ab74b` | queue item 22 |
| Terrain, far terrain and meadow take the props' air in-scatter (`sky.groundAir`) | `1ecd417b` | queue item 22, `qa:perf` A/B |

Left for later: snow under canopy (the terrain's snow does not thin there either, so
rocks and trunks must not alone), and grade/haze changes, which wait for the
sun-haze and sky-ambient work in progress in those files.

## Silhouette and atmosphere comparison

The walking camera uses the cinematic FXAA path. The foliage candidate uses the
screen footprint of a cutout to soften its surviving fringe with the resolved air
colour. It takes the material's actual cutoff and leaves the mask available for
depth and shadow rendering. The mesh and impostor paths weight the fringe by
canopy exposure and snow cover. Shrubs and ground plants limit it to foliage.
The meadow cards and flower stems use a smaller share.

- Compare frozen builds with `qa:look --matrix`. The matrix includes a verified
  Marine tile and an upward view from the meadow into the crowns. The reports
  include the active render path, wind, clock and settled sky state.
- The production intensity is `stylizedSurface.foliageCutoutEdgeAir` in
  `editor.config.yaml`. The 0.18 trial was hard to see. Higher settings widen
  the tinted fringe while keeping the alpha test.
- Pass `--cutout-edge-sweep config/qa/foliage-cutout-edge-sweep.yaml` to
  `qa:look` to compare the YAML intensities side by side at the same settled
  pose. Use `--cutout-edge-air <value> --compare-cutout-edge-air` for a single
  candidate and `--supersample` for the matching 2× reference.
- Run `scripts/run-world-visual-motion-qa.mjs --manifest scripts/fixtures/foliage-biome-motion.json --only grassland-to-deciduous-first-person,taiga-to-tundra-first-person`.
  The runner checks that the actual walk enters the target biome. Use the
  existing vegetation LOD and tree motion suites for the representation changes.
- Run the paired movement benchmarks in the performance guide before choosing a
  production value for `stylizedSurface.foliageCutoutEdgeAir`. The current
  value is 0. The derivative shader is built when the setting is enabled or when
  the visual QA harness is active.

The offline mip stage now filters RGB in premultiplied linear light and chooses
the closest representable alpha coverage. The staged trial re-encoded all 40
atlases and passed structural asset validation. On the four worst shipping
atlases, decoded coverage at the coarsest KTX2 level went from 130–137% of level
zero to 99–108%. A headed WebGPU source bake refreshed all 40 published atlases
after the understory changes. The atlas provenance, PNGs and compressed mips
pass required production validation.
