# Surface coatings: snow, moss and wet

Snow, moss and rain are drawn as **coats**: a second material with its own albedo,
normal and roughness, laid over the surface beneath by a coverage mask. They are
not tints. Three responsibilities stay apart:

| Responsibility | Decided by | Where |
| --- | --- | --- |
| Coverage — where a coat lies | Each surface's existing masks | `snowDeposition()`, the snowline, storm snow, `instanceBiomeLook`, moss masks |
| Appearance — what a coat looks like | The coat | `src/editor/stylized/surfaceCoatings/SnowCoat.js`, `MossCoat.js`, `WetCoat.js` |
| Composition — laying it over the base | One pure function | `src/render/materials/surfaceLayers/PbrCoatBlend.js` |

Do not add a second snow or moss coverage system. To change where a coat lies,
change that surface's mask. To change how it looks, change the coat or its
config.

## Composition (`PbrCoatBlend.js`)

- `blendCoat(base, coat, coverage)` mixes `color`, `roughness`, optional
  `metalness`, and `normal`. It is pure: no textures, no state, no mutation.
  A coat without a normal returns the base's own normal node, so callers can
  test `surface.normal !== baseNormal` and leave `normalNode` alone.
- Normals are **unit view-space** vectors, as `MeshStandardNodeMaterial.normalNode`
  takes them. The base normal is `material.normalNode ?? materialNormal`, which
  keeps the authored normal map without fetching it twice.
- `perturbByMap(n, sample, dx, dy, strength)` applies a tangent-space normal
  map on any projection through the cotangent frame of its screen derivatives,
  so it needs no tangent attribute and follows instance rotation and scale.
- `perturbByHeight(n, height, maxSlope)` tilts a normal by the screen gradient
  of a height field in metres, capped so per-quad derivatives do not draw
  blocks. `barkBumpNormal` uses it too.
- `coatDetailFade(detail)` fades micro-detail between `nearDistance` and
  `farDistance`, so fine normals do not shimmer at range.

Both perturb helpers take derivatives: call them in uniform control flow, never
inside an `If`.

## Snow coat (`SnowCoat.js`)

`snowCoat(p, n, cover)` gives `{ tint, roughness, normal() }` from the terrain's
own snow grain (`acquireSnowTextures`, [baked](terrain-surface-bake-2026-12-22.md)): grain, blue cavities and normals, so
snow on a rock or a roof matches the snowfield.

- `p` and `n` must share a frame that does not move with the floating origin:
  the building's or stone's own space (`positionGeometry`/`normalGeometry`), or
  town space on the kit.
- Every texture load sits behind `cover > 0.002`. A snowless surface pays one
  branch, not 24 texel loads. The loads use `RepeatMipTextureLoad`, as the
  terrain does, because the maps are bound sampler-free.
- `normal()` is built on `normalView`. In the normal stage that is the
  geometric normal, so snow buries the relief beneath it.

## Moss coat (`MossCoat.js`) and growth (`MossGrowthMask.js`)

`mossCoat({ color, pillow, tuft })` takes the caller's painted moss colour and
two 0..1 fields the surface already samples: cushions (`pillow`) and tufts
inside them (`tuft`). It shades the low ground between cushions and gives soft
roughness and height-derived normals built on the base normal, so a mat
follows the stone's relief.

`mossGrowth({ field, potential, sparse, dense, edge })` turns potential (biome
× material × orientation) into a threshold on a stable field. More potential
means larger patches, each fully moss, rather than one translucent film. Zero
potential grows nothing, so `rock.moss: 0` biomes stay bare. Take orientation
from `normalWorldGeometry`, not the shaded normal, or normal-map bumps speckle
the edge.

`gradedMossGrowth` is the same rule for moss that thins out (tree trunks): a wide rim,
dithered by a `grain` field into tufts that hold on in fissures, and a `body` that caps
how dense the patch gets. At range the grain averages out into a smooth fade. Every trunk
draws its own fade width and density from its seed; `surfaceCharacter.barkMoss` caps them all.

## Wet coat (`WetCoat.js`)

`wetCoat(base, { amount, darkening, roughness, soak, flatNormal })` is what rain
does to any surface: albedo darkens by the surface's porosity (`darkening`) but
never below `wet.albedoFloor` of itself, roughness only falls toward the film's,
and with `flatNormal` the film levels fine relief by `wet.flatten`. Leave
`roughness` out where a later pass lays the film (bark: `TreeWetSurface.js`).
Terrain (`RainWetnessShading.js`), towns and paving (`townWetness.js`), trunks,
proxy trunks, deadwood and rocks (rain, waterline and coastal splash) all soak
through it; `tests/worldSurfaceContextPr8.test.js` fails if a surface grows a wet
model of its own.

`rainOnObject(canopy)` is the rain reaching an object: the world's wetness less
what the canopy over it catches, by the terrain's own `canopyShelter`. Pass the
contact's `canopy` (`applyWorldSurfaceContact`), which is the WSC canopy the
floor under it uses, so a trunk in a closed wood is as dry as its floor. The
terrain keeps its own sample (the wetness field, where it is on).

**Dust and mud.** Mud at an object's foot is the contact's soil collar
(`applyWorldSurfaceContact`), already shared by every family. Dust settling on a
stone's top takes the bare ground's colour round it from the WSC (sand in a
desert, grit on scree) and the neutral dust where that ground is grassed. Town
ledge dust stays the town family's (`townWeathering.js`): a wall's upper courses
are outside the WSC band the kit samples.

## Where the coats are applied

| Surface | File | Order |
| --- | --- | --- |
| Authored rocks | `stylized/rockWeathering.js` | stone → moss coat → dust → ground contact → waterline/splash/rain wet coat → snow coat |
| Alpine crags | `stylized/alpine/AlpineRockMaterial.js` | cold stone → snow coat |
| Workshop houses in settlements | `render/materials/townGrade.js`, then `world/settlements/view/SettlementSnow.js` | graded surface → moss coat → wet film → snow coat |
| Road and town bridges | `stylized/path/pathBridgeMaterial.js` | timber or stone in its vertex hue → snow coat |
| Medieval town kit | `towns/TownKitMaterial.js` | atlas → weathering → moss coat → wet film → snow coat |
| Tree trunks | `stylized/barkWeathering.js` | bark → moss coat → ground contact → wet coat (albedo; film in `TreeWetSurface.js`) → snow coat |
| Fallen logs, stumps, deadwood flora | `stylized/forest/forestDebrisPrototypes.js` (`deadwoodMaterial`) | graded wood → moss coat → ground contact → snow coat → wet coat (not on the snow) |

`weatherTownLayers` in `render/materials/townWeathering.js` returns the
weathered colour **without** moss, plus the moss layer
(`{ mask, color, pillow, tuft }`). Lay the moss with the coat, never by
mixing the colour in as well, or the moss is counted twice. On the kit, moss
takes hold in joints first through the crevice signal the material already
derives from its normal map.

Trunk snow is gated by the floor the tree stands on. Inside the World Surface Context window
(128 m round the camera) a trunk only whitens where the context albedo is snow-white
(`GROUND_SNOW_WHITE` in `barkWeathering.js`), because the terrain decides snow by biome and storm,
not by altitude alone; outside the window this coat fades out. At every distance a tree also
carries one per-instance snow value (crown caps, and the trunk snow in `StylizedDitheredMaterial`),
and that is the terrain's own snow at the tree (`GroundSnowSampler.js`: the bake's `snowAtPoint`
with the slope from the height field), so a bare slope or sunny face above the snow line keeps
bare trees near and far. Footsteps and towns read the same sampler.

A town's snow is one amount, `townSnowAmount` in `SettlementSnow.js`: what its biome holds, or what the storm has laid if
that is more. It whitens roofs, walls and paving (`streetSnow` in `SettlementPavingMaterial.js`), and near house roofs also
carry a blanket with depth, rounded at the eaves (`settlements/snow/roofSnowBlanket.js`, made with the house in
`src/labs/houses.js`), which folds to nothing where there is no snow. Roof snow and blanket get the sky's light as the
street does; without it they looked cream beside white ground. Castles and workshop buildings have no blanket yet.

A bridge holds the snow of its country: `PathBridgeView.snowOn` averages the ground's own snow (`GroundSnowSampler`, read
without `drifts`, or one bare drift beneath bares the bridge) along its deck into the `bridgeSnow` attribute, and `snowSettlementMaterial` lays it by `townSnowAmount`, storm snow included.
Its hue is multiplied into `colorNode`, not left to `vertexColors`, which three applies last and would stain the snow.

Under snow a pavement's border fills its gaps and then thins out by noise (`snowedBorder`). Filled to the very end, it
drew the straight side of its ribbon across the snowfield.

Noises that break a town's snow belong to the place, not to render space, which moves with the floating origin: paving reads
them in its mesh's own frame, the town's plan, and houses and bridges add the origin (`placeSettlementSnow`, once a frame).

Bare glacier ice shows through the snow of a biome with a `glacier` share (`GlacierIceShading.js`). Its blue comes only from
the path through the ice; the body colour is nearly grey, or the blue counts twice and the ice glares cyan. Its mean must stay
the far bake's `FAR_GLACIER_ICE` (`test/glacier-ice-shading.test.js`). Broken blocks of it (`GlacierSeracMaterial.js`) take
the same `glacierIceBody`, are solid, and are blue only in cracks, fresh faces and low hollows.
Their shapes are rows of blocks (`glacierSeracGeometry.js`), cut by break planes with the crags' own builder: steep split walls,
a slanting broken top and smaller pieces beside them, never one tip.

The ground of a town, and a trail, is road tile, which has no snow of its own. The terrain reads its snow from the biome
beneath the road (`sampleBiome`, into `page.snowBiomeCover`), so earth that rises beside the paving is as white as the
country round it. Footsteps and trees read it the same way (`GroundSnowSampler`). Tundra keeps its bare gaps between drifts,
but not in a town: where at least about half the ground is white, cover is whole on all the ground a town keeps
(`settledSnowCover`, by the generator's `settledShare`) and returns to the biome's own at the town's edge.

Snow comes after moss, so snow covers it without moving the moss beneath.
On towns, a thinner snowfall raises the hold threshold: fewer faces are
covered, each fully, instead of every face in a grey film.

## Character: no two alike (`stylized/surfaceCharacter/`)

Every trunk, plant, log and building carries its own amounts of what grows and settles on it.
Character is a set of **multipliers on the masks above** (1 is the average), never a coverage of its own.

- **Rule** (`characterRule.js`): deterministic from the placement's seed, so all parts and LODs agree.
  Most are mild; about one in six is clearly heavy or clearly bare. The mean is 1, so a wood or a
  street keeps its overall tone. Age leans a tree (saplings clean, ancient mossy, dead lichened) and
  wealth leans a house (poor grimy, noble kept).
- **Biome**: the optional `trunk: { moss, lichen, dirt }` and `building: { moss, grime, wear }` rows of
  `config/biome-looks.yaml`, 0..2. A desert's moss is 0 there, never a branch in code.

| Surface | Carried by | What it scales |
| --- | --- | --- |
| Trunks | `instanceMorphology.y`, three values packed in one float (`trunkCharacterCode.js`) | moss and how high it climbs, lichen, soil collar, dry run-off stains (`barkCharacter.js`) |
| Proxy trunks | the same value | a shift of the flat colour, so near and far agree |
| Shrubs, ground plants | `instanceDither.y` | dry leaves, blemishes, mossy stems, collar height (`understoryCharacter.js`) |
| Logs and stumps | `instanceDither.y` | moss and lichen |
| Settlement houses | `instanceBiomeLook.rgb` (`w` stays the snow) | `weatherTownLayers`: moss; runs and damp foot (grime); cracks, wash and dust (wear) |
| Medieval kit | the kit's per-building seed and a town uniform | the same |

Bark lichen is pigment, not a coat. It reads the noise the bark already samples and lies under the moss.
Impostors are baked at the average, so a tree's character fades as it becomes one. Workshop previews,
baked assets, interiors and foundations pass no character and keep the average look.

`stylizedSurface.surfaceCharacter` holds the strengths; `enabled: false` compiles the shaders without
it. It is not under `trees`, whose keys belong to the impostor signature.

## Published coverage (`CoatCoverage.js`)

Every surface above records the coverage it lays on its own material with
`publishCoatCoverage(material, { moss, snow, wet })`; the terrain publishes its
baked snow. Readers that are not the surface's own shader use
`coatCoverageOf(material)` instead of re-deriving coverage: the WSC diagnostics
D22 (moss) and D23 (snow) draw it in a clone of the source material, unlit, and
the rock view's snow-aware emission reads it. Publishing is a record, not a
second coverage system: the masks are still each surface's own.

## Configuration

`stylizedSurface.surfaceCoatings` in `editor.config.yaml` holds appearance
only. It is resolved and validated by `resolveSurfaceCoatings` when
`loadEditorConfig` runs, and registered for materials built afterwards
(`surfaceCoatings()`).

| Key | Meaning |
| --- | --- |
| `snow.enabled`, `moss.enabled`, `wet.enabled` | `false` compiles that coat's surfaces as they were before coats (`wet`: dry) |
| `wet.albedoFloor` | Share of its albedo a soaked surface keeps |
| `wet.flatten` | How far a full film levels relief toward the surface's flat normal |
| `wet.canopyShelter` | Not set here: copied from `stylizedSurface.wetness.canopyShelter`, the terrain's |
| `snow.normalStrength` | Share of the snow grain's normal kept |
| `snow.roughness`, `moss.roughness` | Coat roughness, 0..1 |
| `moss.pillowHeight`, `moss.tuftHeight` | Relief in metres (≤ 0.1) |
| `moss.recessShade` | How much darker the ground between cushions is |
| `moss.palette.deep`, `.dark`, `.light` | The one moss pigment rocks, trunks and deadwood grow (`#rrggbb`); each surface still tints it by its biome look |
| `detail.nearDistance`, `detail.farDistance` | Micro-detail fade, metres |

Biome moss and snow amounts stay in `config/biome-looks.yaml`, and the snowline
and storms stay in their own config.

## Not covered yet

- Dedicated locations (`locations/materials/StoneSurface.js`,
  `LocationShading.js`) light a `MeshBasicNodeMaterial` themselves. A coat
  there must blend their world-space albedo, normal, roughness and `f0`
  before their lighting runs; do not assign the outdoor nodes directly.
  `IceCover.js` already has its own, richer snow-over-ice model.
- The moss relief adds per-pixel noise taps on town and trunk surfaces. It has
  not been measured with `qa:perf`; A/B it before tuning it upward.
- Character (above) has not been seen or measured on the GPU yet: long-run queue, item 77.

## Tests

`tests/surfaceCoatings.test.js` checks that zero coverage leaves the base
untouched, that zero potential grows no moss, that disabled coats change
nothing, that the config refuses bad values, and that rock and town shaders
generate for both WebGPU and WebGL. `test/surface-character.test.js` checks the character rule, its
biome rows and that switching it off leaves the shaders without it.
