# Baked ground detail, leaf litter and snow grain

The terrain's close-range detail, its leaf litter and its snow grain are made offline from Procedural Texture Lab surface
presets and committed as images. The game only loads them; it never bakes them.

| Output | Drawn by | Recipe |
|---|---|---|
| `public/assets/textures/terrain/ground-detail.webp` | `TerrainMaterialFamilyAtlas.js` | `ground` in `config/terrain-surface-bake.yaml` |
| `public/assets/ground/layers/litter.webp` | `terrainGroundLayers.js`: woodland floors within 45 m | `floor` in the same file |
| `public/assets/textures/snow/snow-grain-*.jpg` | `snowTextures.js`: terrain snow and every snow coat | `snow` in the same file |

## Rebaking

```sh
CHROME_BIN=/path/to/chrome npm run bake:terrain-surfaces
CHROME_BIN=/path/to/chrome npm run bake:terrain-surfaces -- --only snow
```

It bakes in a headless browser on software WebGPU, so it needs no GPU. Look at the result on the ground before committing it.

## Ground detail

The image is a column of squares: four variants each of grass, dirt, rock and snow, in the order of
`TERRAIN_MATERIAL_FAMILIES`. Each square multiplies the biome's colour around a neutral half grey, so a recipe never
changes how bright a biome is. `deviation` is how strong a family is; `mesoStrength` in
`config/terrain-material-bake.yaml` scales them all in the shader.

The terrain starts on small generated layers and takes the baked ones once the browser is idle, so they never hold up the
first frame. If the image cannot be loaded, the generated layers stay. No sampler or shader node is added.

Its `resolution` must match `families.resolution`; `test/terrain-surface-bake.test.js` checks the size, the neutral
brightness and the preset names.

## Leaf litter

A layer of the terrain's ground scans, drawn over `repeatMeters` of `terrainPathPaint.js`. Every channel has the linear mean
`GROUND_LAYER_MEAN`, so the biome keeps its colour. Its neighbours are photographs from `scripts/bake-ground-layers.mjs`.
`mossy` stays a photograph, for baked cushions read as paving, but keeps only `chroma` 0.4 of its hue: with all of it, bare
ground between the moss turned violet on pale biomes.

## Snow grain

The snow shaders divide out fixed mean values, so each channel is matched to the mean and spread under `match`. Change
those only together with the constants in `SnowCoat.js` and `SnowDetailShading.js`.

Cliff rock keeps its photographed basalt.
