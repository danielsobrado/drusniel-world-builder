# Vegetation cohesion plan

Grass, ground plants, shrubs and tree crowns should read as one living surface
in every biome, hour and weather. The [look bible](../look-bible-2026-12-02.md)
already states the target; this plan is how the vegetation layers get there,
from what the 2026-12-02 captures measured.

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
