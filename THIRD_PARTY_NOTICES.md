# Third-party notices

## stylized-components

The stylized grass, dirt/path blending, flower palette, pine foliage, bark treatment,
rock-trampling behavior, sky palette, anime water surface, blade translucency, and
related assets are adapted from:

- Project: `cortiz2894/stylized-components`
- Author: Christian Ortiz (Cortiz)
- License: MIT

The SimCity DnD implementation is a Three.js WebGPU/TSL port integrated with the
project's streamed terrain chunks, floating origin, editor tiles, and GPU rendering.

### MIT License

Copyright (c) 2026 Christian Ortiz (Cortiz)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Snowflow Demo post-processing and snow noise algorithms

Copyright (c) 2026 Maksymilian Dendura

Licensed under the MIT License

Source: Noniv/snowflow_demo

### MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## meshoptimizer / gltfpack

Runtime GLBs are optimized offline with `gltfpack` from
[zeux/meshoptimizer](https://github.com/zeux/meshoptimizer), version 1.2.
The tool and meshopt decoder are distributed under the MIT License.

Copyright (c) 2016-2026 Arseny Kapoulkine

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Basis Universal transcoder

Three.js `KTX2Loader` bundles the Basis Universal JavaScript/WASM transcoder
from [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal).
Basis Universal is licensed under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## Khronos glTF Validator

Runtime asset validation uses the official
[KhronosGroup/glTF-Validator](https://github.com/KhronosGroup/glTF-Validator),
version 2.0.0-dev.3.10. The validator is licensed under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## Authored Rocks

The following models and their embedded textures are distributed under their
listed Creative Commons licences. This project grounds, scales, instances, and
generates simplified LOD representations from them at runtime.

- `public/assets/rocks/rock.glb`: “Rock” by
  [azzajess](https://sketchfab.com/azzajess), licensed
  [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
  [Source](https://sketchfab.com/3d-models/rock-e06fc204468d418e906e78b98ae59692)
- `public/assets/rocks/obj_nat_rock_01.glb`: “Obj_Nat_Rock_01” by
  [SaschaHenrichs](https://sketchfab.com/SaschaHenrichs), licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  [Source](https://sketchfab.com/3d-models/obj-nat-rock-01-62d63fd7d1dd416aac1496eb19c43cc0)
- `public/assets/rocks/a_simple_rock.glb`: “A Simple Rock” by
  [Ozonek](https://sketchfab.com/ozonek), licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  [Source](https://sketchfab.com/3d-models/a-simple-rock-bcfc084c997f4c019d404bb92dcc4d2c)
  Its obsolete specular/glossiness declaration was converted to standard
  metallic/roughness while retaining the embedded diffuse and normal textures.
- `public/assets/rocks/ruined-fence/*.glb`: extracted stones from “Ruined rock fence” by
  [VladNeko](https://sketchfab.com/vlad.neko), licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  [Source](https://sketchfab.com/3d-models/ruined-rock-fence-75e2716c378e4a68bac3577303671921)
- `public/assets/rocks/3d_scan_rock.glb`: “3D Scan Rock” by
  [Trey Brown](https://sketchfab.com/treythepunkid), licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  [Source](https://sketchfab.com/3d-models/3d-scan-rock-48a05d2336014bd0bd91eb71e68fcb60)

## Low Poly Forest Tree Pack

`public/assets/trees/forest-pack/*.glb`,
`public/assets/rocks/forest-pack/*.glb`, and their offline counterparts are
extracted from “Low Poly Forest Tree Pack” by
[99.Miles](https://sketchfab.com/99.Miles), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Source](https://sketchfab.com/3d-models/low-poly-forest-tree-pack-5ff5a51e74324845a4e4905f182dfb2)

The source pack is split offline into four grouped trunk/crown trees and nine
grounded rocks. Only curated individual files enter runtime residency; the
showroom layout and background atlas cards are never published as runtime assets.

## Low Poly Tree Scene Free

`public/assets/trees/tree-scene/*.glb` and
`assets/extracted/trees/low-poly-tree-scene/*.glb` are extracted from “Low Poly
Tree Scene Free” by
[Nicholas-3D](https://sketchfab.com/Nicholas01), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[Source](https://sketchfab.com/3d-models/low-poly-tree-scene-free-89daa5e21f0d4f08a59dba0d566e88bd)

The original 42.8 MB scene is an offline source only. Its 23 tree roots and two
reusable grass shapes are saved individually; repeated grass placements,
showroom ground, and water are not exported.

## Authored Ground Detail

The following models are licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This project groups
their showroom nodes into grounded, instanced prototypes while retaining their
embedded materials and textures.

- `public/assets/ground/stylized-grass/*.glb`: extracted from “Stylized grass” by
  [Firdaus Sahak](https://sketchfab.com/firdaussahak).
  [Source](https://sketchfab.com/3d-models/stylized-grass-3a5a5c5be677403d9f56e451cd3dd4af)
- `assets/extracted/ground/clover/clover.glb`: extracted from “Clover Grass” by
  [kelvladmail](https://sketchfab.com/kelvladmail).
  [Source](https://sketchfab.com/3d-models/clover-grass-beeff00b4496409da82b7c1a9705039e)
- `public/assets/ground/aquatic/{grass-plant-*,weed-*}.glb` and offline
  counterparts: extracted from “Weeds and grass” by
  [spoon420](https://sketchfab.com/spoon420).
  [Source](https://sketchfab.com/3d-models/weeds-and-grass-7e2b98aab6064d63bb2fc3fda8450c27)
- `public/assets/ground/aquatic/lotus-*.glb` and
  `assets/extracted/ground/lotus/*.glb`: extracted from “LOTUS” by
  [Amagi_Arts](https://sketchfab.com/natsuboy304).
  [Source](https://sketchfab.com/3d-models/lotus-5627ae9572ce419fac75b68a2ac54594)
- `assets/extracted/ground/simple-grass-chunks/*.glb`: extracted from “Simple
  grass chunks” by [3dhdscan](https://sketchfab.com/3dhdscan).
  [Source](https://sketchfab.com/3d-models/simple-grass-chunks-eb4f6dc9d4e3455ea3435385faf58b60)

## Authored Bushes

The following models and their embedded textures are licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This project grounds,
scales, instances, and applies cutout/LOD rendering to them at runtime.

- `public/assets/bushes/stylized_bush.glb`: “Stylized Bush” by
  [Daniel](https://sketchfab.com/danielpetrov).
  [Source](https://sketchfab.com/3d-models/stylized-bush-9d9ce79d3ae040619e96d5b22c7de1a6)
- `public/assets/bushes/small_bush.glb`: “Small bush” by
  [yanix](https://sketchfab.com/yanix).
  [Source](https://sketchfab.com/3d-models/small-bush-f6ed4c70fc024ac88e8e6a19991695af)
- `public/assets/bushes/bush2.glb`: “Bush” by
  [7thFlare](https://sketchfab.com/7thFlare).
  [Source](https://sketchfab.com/3d-models/bush-6f1920d84d5445f9857da7ba8238fd38)
- `public/assets/bushes/bush.glb`: “bush” by
  [lev26](https://sketchfab.com/levandreev23032010).
  [Source](https://sketchfab.com/3d-models/bush-844e6a315757431da97efb5f17383bb5)
- `public/assets/bushes/bamboo_bush.glb`: “Bamboo Bush” by
  [sujirour](https://sketchfab.com/sujirour).
  [Source](https://sketchfab.com/3d-models/bamboo-bush-d0d5eb345ff7420bb7f5c5239fcec637)

## Authored Wildlife

The optional close-wildlife GLBs are flight-only derivatives of models by
[AnimalMesh 3D](https://sketchfab.com/AnimalMesh3D), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/):

- `public/assets/animals/crow-flight.glb`: “Animated Crow – 3D Animal Model”.
  [Source](https://sketchfab.com/3d-models/animated-crow-3d-animal-model-6e634f78d54341a89bbbb6ee1d24876a)
- `public/assets/animals/seagull-flight.glb`: “Seagull – Stylized Animated 3D
  Model”.
  [Source](https://sketchfab.com/3d-models/seagull-stylized-animated-3d-model-b331b360c0064536a6e517c1a93a349d)

Changes: unused animation clips are removed, legacy specular/glossiness
materials are converted to metallic/roughness, keyframes are resampled,
textures are runtime-compressed, and model scale, flight paths and habitat
selection are applied by this project. The default distant-flock silhouettes
are generated project geometry and do not reuse the authored meshes or
textures.

## simple-cheap-stylized-tree-shader

`public/assets/textures/leaf/foliage_512a.png` and `foliage_512b.png` are the
`texture/512a.png` and `512b.png` files from
`niceandgoodonline/simple-cheap-stylized-tree-shader-issue-demo`, released under
**CC0 1.0 Universal** (public domain dedication — no attribution required; this
note is a courtesy).

The canopy rim term in `createStylizedLeafMaterial` is ported from the CC0 shader
at `godotshaders.com/shader/stylized-fluffy-tree-leaves`, whose page states the
code is CC0. Only the fresnel formula is taken; the billboard and wind terms are
not used, since this project already has its own vertex wind.

Not used: `TheMIU/Stylized-Fluffy-Tree-Shader`. Its shader descends from the
MIT-licensed original on godotshaders, but the repository carries no licence file
of its own, and the godotshaders MIT explicitly excludes images and assets — so
its leaf textures and Illustrator source are not included here.

## stylized-vegetation

The foliage alpha cards in `public/assets/textures/leaf/` are taken unmodified from:

- Project: `ProblematicToucan/stylized-vegetation`
- Author: Gamal Abdul Aziz
- License: MIT

`leaf_card.png` is that project's `Tree/Leaf.png` and `bush_card.png` is its
`Bush/Bushes.png`. Only the textures are used; the project's Unity shader graphs,
FBX meshes and custom lighting HLSL are not included or derived from.

### MIT License

Copyright (c) 2022 Gamal Abdul Aziz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## polygon-clipping

Procedural composition footprints use `polygon-clipping` by Mike Fogel, derived
from Alexander Milevski's Martinez polygon clipping implementation.

The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca>

Copyright (c) 2016 Alexander Milevski <info@w8r.name>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## straight-skeleton

Procedural roofs use the synchronous TypeScript implementation from
`straight-skeleton` version 1.

MIT License

Copyright (c) 2021 vHawk

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Snow007C detail maps

Snow007C by ambientCG (Lennart Demes), CC0 1.0 Universal.
Source: https://ambientcg.com/view?id=Snow007C

Imported from drusniel-gods-end. The original provenance and channel packing
are recorded in `public/assets/textures/snow/manifest.json`.

## Gods’ End visual asset library

The owner’s `drusniel-gods-end` published models, textures and procedural medieval
house recipes are preserved in `public/assets/gods-end/Assets` and
`src/editor/assets/godsEnd/village`. Procedural aquatic plants and seabed boulders
are ported under `src/editor/assets/godsEnd/aquatic` and `seabed`; terrain height
blending and underwater optical algorithms are adapted in the editor's material
and water modules. Cached planar reflection reprojection, angular visibility
envelopes, free-flight controls, foliage KTX2 mip preparation and rendered-pixel
QA are also adapted from the owner's project. Depth-following coastal surf,
crossing ripple trains, spatial ambient calls, shuffle-bag sample variation and
bounded loop-padding trimming are adapted from its water and audio modules.
These audio changes reuse the existing CC0 bank and its per-sample catalogue.
Compiled YAML configuration, correctness lint and double-tap exploration controls
also follow the owner's project. Compressed tree impostor albedos
are derived from the existing attributed tree assets and retain their source
rights. Each published asset import is recorded in
`public/assets/gods-end/manifest.json`. Original attribution, source rights and
texture/geometry provenance are retained in the imported per-folder manifests;
this port does not grant a new license to those assets.

The local Draco decoder and Basis transcoder are redistributed from the installed
Three.js examples. Their upstream licenses remain Apache License 2.0, as covered
by the Draco and Basis Universal notices above.

## Settlement surface textures

Nineteen texture sets from Poly Haven (https://polyhaven.com), CC0 1.0 Universal,
reduced to 512 px or 1K WebP by `scripts/fetch-settlement-textures.mjs` into
`public/assets/textures/settlement/`: `cobblestone_floor_08`,
`cobblestone_floor_04`, `cobblestone_05`, `cobblestone_floor_01`, `cobblestone_floor_13`,
`stone_tiles_02`, `monastery_stone_floor`,
`dirt_floor`, `rough_wood`, `white_plaster_02`,
`painted_plaster_wall`, `rustic_stone_wall`, `rock_boulder_dry`, `grey_roof_tiles_02`
and `roof_09`, then `clay_plaster`, `white_rough_plaster`, `castle_brick_02_red` and `brick_wall_02`.
`rough_wood` to `roof_09` and the two plasters are stored desaturated at a fixed brightness, as surfaces the
engine tints. The set each
name maps to is recorded in
`src/editor/world/settlements/surfaces/SettlementDressing.js`. `bark-living` is made from the Poly Haven
`bark_brown_02` scan the trees use (`scripts/build-settlement-bark.mjs`).

## Ground layer textures

CC0 1.0 Universal scans, neutralized and tiled by `scripts/bake-ground-layers.mjs`
into `public/assets/ground/layers/`: `Grass004` and `Ground037` from ambientCG
(https://ambientcg.com), `dry_ground_01` from Poly Haven
(https://polyhaven.com). See `docs/licenses/ground-layers.md`.

## Procedural stone

`@drusniel/procedural-stone` (https://github.com/danielsobrado/drusniel-procedural-stones),
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). Generates the loose stone settlements are dressed with, and,
before a build, the wild rocks in `public/assets/rocks/stone-lab/`.

## Procedural NPCs

`@drusniel/procedural-npc` (https://github.com/danielsobrado/drusniel-npcs),
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). Makes the residents of the towns on trial (`libraryPeople` in
`config/exploration.yaml`).

## Population Simulator

`@drusniel/population-simulator` (https://github.com/danielsobrado/drusniel-population-simulator),
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). Moves the people of the world on while the player sleeps, and
writes the first of them (`public/world-sim/`).

## Procedural House Lab

`@drusniel/procedural-house` (https://github.com/danielsobrado/drusniel-procedural-houses),
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). Builds the houses of the towns. Only its generator is
used: none of its textures or sounds are in the game.

## Procedural Valleys

`@drusniel/procedural-valleys` (https://github.com/danielsobrado/drusniel-procedural-valleys),
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). Grows the trees in `public/assets/trees/valleys/` before a
build. None of its code is in the game.

## Procedural Texture Lab runtime

`procedural-texture-lab` (https://github.com/danielsobrado/drusniel-procedural-textures),
[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). Its runtime regenerates the material recipes under
`public/assets/materials/settlement/`, which are exported from the Lab's presets.

## Poly Haven textures (CC0)

The medieval town kit's surfaces are built from these Poly Haven textures:
rustic_stone_wall, medieval_blocks_03, grey_roof_tiles_02, clay_roof_tiles_02,
reed_roof_04, painted_plaster_wall, old_planks_02, dark_planks,
cobblestone_floor_01, rock_face_03 (crags), and for Stonehold dark_rock_02 and
stone_tiles_02 (https://polyhaven.com). They are released under CC0 1.0,
so no attribution is required.

## Location surface textures (ice, cave rock)

Ice004 and Rock035 by ambientCG (Lennart Demes), CC0 1.0 Universal.
Sources: https://ambientcg.com/view?id=Ice004 and https://ambientcg.com/view?id=Rock035

1K JPG Color, NormalGL and Roughness maps converted to 1024 px WebP into
`public/assets/textures/locations/` as `ice-{color,normal,rough}.webp` and
`cave-rock-{color,normal,rough}.webp`. Provenance in
`public/assets/textures/locations/manifest.json`.

Added for the Frostgard ice environments, converted the same way (1024 px WebP):

- Ice001 by ambientCG, CC0 1.0 Universal — https://ambientcg.com/view?id=Ice001 —
  as `ice-cracks-{color,normal,rough}.webp`. The ice shader reads its crack
  network from the normal map.
- weathered_planks by Poly Haven (Dimitrios Savva, Dario Barresi), CC0 1.0
  Universal — https://polyhaven.com/a/weathered_planks — as
  `planks-{color,normal,rough}.webp`; `rough` is the packed AO/roughness/metal
  map, read from its green channel.

Neither site publishes a per-asset licence field; both state CC0 for every
asset (https://ambientcg.com/license, https://polyhaven.com/license).

No third-party shader code is used by the location materials. The ice shader's
techniques — Beer-Lambert absorption, interior detail sampled along the
refracted view ray, cell-noise melt scallops — are standard and written for
this project; the noise functions are three.js's MaterialX nodes (MIT).

## Ponlai offshore FFT ocean

The offshore FFT ocean's Stockham FFT stage scheme and its output-pass pattern
(`src/editor/water/fft/OceanFftGpuKernels.js`, `OceanFftRuntime.js`) are adapted from:

- Project: `HuberyLL/ponlai`, `packages/render/ocean/OceanFFT.ts`, pinned at
  `cca905649fe657458697a9e1b179113c97ce5e6e`
- Author: Hubery
- License: MIT

The code was rewritten in this project's conventions (see
`docs/plans/ponlai/ponlai-pr-i-phase-i2-webgpu-fft-2026-11-21.md` §6–§8 and §17). The
spectrum mathematics comes from the published literature; no Ponlai code is copied
verbatim. Ponlai's own source credits earlier work for its FFT; that attribution is
Ponlai's and is not restated here as a licence claim.

### MIT License

Copyright (c) 2026 Hubery

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## Cinzel & Source Serif 4 fonts

Bundled in `public/assets/fonts/` for the Drusniel RPG interface typography:

- `CinzelVariable.woff2` — SIL Open Font License 1.1 (`public/assets/fonts/Cinzel-OFL.txt`)
- `SourceSerif4Variable.woff2` and `SourceSerif4Variable-Italic.woff2` — SIL Open Font License 1.1 (`public/assets/fonts/SourceSerif4-OFL.txt`)

## KayKit Adventurers (CC0)

`public/assets/people/kaykit-adventurers.{bin,json}` are cut from the *KayKit Character Pack: Adventurers* 1.0 by Kay
Lousberg (https://www.kaylousberg.com), CC0 1.0 Universal, taken from
https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 at commit `672074b`. `npm run build:mock-people`
makes them: half the triangles, the palette texture as vertex colours, and one pose.

<!-- asset-registry:credits:begin (generated by npm run assets:registry; do not edit) -->

## Registered 3D assets

Generated from `assets/asset-registry.json`: every committed GLB whose licence asks for
attribution. Changes made to each model (extraction, regrounding, optimisation) are
recorded per file in the registry.

- “12 Old Books” by Pedro Silva (https://sketchfab.com/pxdrosilva), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/12-old-books-d845597f22d8454cb9775dc8018bc5a8)
  Files: `assets/extracted/props/interior/book-01.glb`, `assets/extracted/props/interior/book-02.glb`, `assets/extracted/props/interior/book-03.glb`, `assets/props/interior/12_old_books.glb`.
- “3D Scan Rock” by Trey Brown (https://sketchfab.com/treythepunkid), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/3d-scan-rock-48a05d2336014bd0bd91eb71e68fcb60)
  Files: `assets/rocks/3d_scan_rock.glb`, `assets/runtime-sources/rocks/3d_scan_rock.glb`, `public/assets/rocks/3d_scan_rock.glb`.
- “A Simple Rock” by Ozonek (https://sketchfab.com/ozonek), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/a-simple-rock-bcfc084c997f4c019d404bb92dcc4d2c)
  Files: `assets/rocks/a_simple_rock.glb`, `assets/runtime-sources/rocks/a_simple_rock.glb`, `public/assets/rocks/a_simple_rock.glb`.
- “Animated Crow – 3D Animal Model” by AnimalMesh 3D (https://sketchfab.com/AnimalMesh3D), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/animated-crow-3d-animal-model-6e634f78d54341a89bbbb6ee1d24876a)
  Files: `assets/animals/animated_crow__3d_animal_model.glb`, `assets/extracted/animals/crow-flight.glb`, `public/assets/animals/crow-flight.glb`.
- “Bamboo Bush” by sujirour (https://sketchfab.com/sujirour), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/bamboo-bush-d0d5eb345ff7420bb7f5c5239fcec637)
  Files: `assets/bushes/bamboo_bush.glb`, `assets/runtime-sources/bushes/bamboo_bush.glb`, `public/assets/bushes/bamboo_bush.glb`.
- “bush” by lev26 (https://sketchfab.com/levandreev23032010), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/bush-844e6a315757431da97efb5f17383bb5)
  Files: `assets/bushes/bush.glb`, `assets/runtime-sources/bushes/bush.glb`, `public/assets/bushes/bush.glb`.
- “Bush” by 7thFlare (https://sketchfab.com/7thFlare), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/bush-6f1920d84d5445f9857da7ba8238fd38)
  Files: `assets/bushes/bush2.glb`, `assets/runtime-sources/bushes/bush2.glb`, `public/assets/bushes/bush2.glb`.
- “Candles - Low Poly” by gravyart (https://sketchfab.com/gravyart), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/candles-low-poly-b7afa149101548caafa1e5f3da01ec94)
  Files: `assets/extracted/props/interior/candles.glb`, `assets/props/interior/candles_-_low_poly.glb`.
- “Church bench” by Sololopenko (https://sketchfab.com/Sololopenko), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/church-bench-bec41018cdae4280994ce6eed629a312)
  Files: `assets/extracted/props/interior/church-bench.glb`, `assets/props/interior/church_bench.glb`.
- “Clover Grass” by kelvladmail (https://sketchfab.com/kelvladmail), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/clover-grass-beeff00b4496409da82b7c1a9705039e)
  Files: `assets/extracted/ground/clover/clover.glb`, `assets/grass/clover_grass.glb`.
- “Coastal jungle and tropical kit” by Daniel Sobrado, licensed [MIT License](https://opensource.org/license/mit).
  Files: `assets/runtime-sources/ground/tropical/banana-understory.glb`, `assets/runtime-sources/ground/tropical/broad-leaf-module.glb`, `assets/runtime-sources/ground/tropical/elephant-ear.glb`, `assets/runtime-sources/ground/tropical/fern-frond-module.glb`, `assets/runtime-sources/ground/tropical/jungle-grass-broad.glb`, `assets/runtime-sources/ground/tropical/jungle-grass-short.glb` and 66 more.
- “Dead Tree” by MaX3Dd (https://sketchfab.com/MaX3Dd), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/dead-tree-33ccce6111604656a4b5709483670ec3)
  Files: `assets/extracted/ground/deadwood/dead-tree-01.glb`, `assets/trees/dead_tree.glb`, `public/assets/ground/deadwood/dead-tree-01.glb`.
- “Desert Rocks” by MartynaGrek (https://sketchfab.com/MartynaGrek), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/desert-rocks-d333ebf8ead74697a1428bafdb97d26b)
  Files: `assets/extracted/rocks/sketchfab/desert-rocks.glb`, `assets/rocks/desert_rocks.glb`, `public/assets/rocks/sketchfab/desert-rocks.glb`.
- “Free Pack - Rocks Stylized” by PolyOne Studio (https://sketchfab.com/polyone), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/free-pack-rocks-stylized-7c60b4d1b8ab4187965f30c5e0212fc0)
  Files: `assets/extracted/rocks/donor-pebbles/pebbles.glb`, `assets/runtime-sources/rocks/donor/rocks.glb`, `public/assets/gods-end/Assets/terrain/fantasy/rocks.glb`, `public/assets/gods-end/Assets/terrain/props/free_pack_-_rocks_stylized.glb`, `public/assets/rocks/donor/pebbles.glb`, `public/assets/rocks/donor/rocks.glb`.
- “Free Pack - Stylized Grass” by PolyOne Studio (https://sketchfab.com/polyone), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/free-pack-stylized-grass-94d59aa1c7414a4c9fa2ea1646ab1758)
  Files: `assets/extracted/ground/free-stylized-grass/tufts.glb`, `assets/grass/free_pack_-_stylized_grass.glb`, `public/assets/ground/free-stylized-grass/tufts.glb`.
- “grass” by lev26 (https://sketchfab.com/levandreev23032010), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/grass-5bd2b5c524c841feadee1f60858caa0a)
  Files: `assets/grass/grass.glb`.
- “Grass” by Asia Matusik (https://sketchfab.com/asiam), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/grass-6367d6fa23ca4db3baffd69eecbbfda5)
  Files: `assets/grass/grass2.glb`.
- “grass 04” by Digital screen official (https://sketchfab.com/ck212575), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/grass-04-2a7f850a53b146cd9790a004bdcd1abf)
  Files: `assets/grass/grass_04.glb`.
- “Grass claster | Downoad = Like please” by VRA (https://sketchfab.com/architect47), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/grass-claster-downoad-like-please-832eb6c9c5b24790b1ca24ad7dfdcdba)
  Files: `assets/grass/grass_claster__downoad__like_please.glb`.
- “Grass pack (lowpoly, game-ready)” by LOLIPOP (https://sketchfab.com/lolipop_1707), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/grass-pack-lowpoly-game-ready-422f42f618d342c6958b02613dc57403)
  Files: `assets/extracted/ground/lowpoly-grass-pack/short-dry.glb`, `assets/extracted/ground/lowpoly-grass-pack/short-fresh.glb`, `assets/extracted/ground/lowpoly-grass-pack/tall.glb`, `assets/grass/grass_pack_lowpoly_game-ready.glb`, `public/assets/ground/lowpoly-grass-pack/short-dry.glb`, `public/assets/ground/lowpoly-grass-pack/short-fresh.glb` and 1 more.
- “Haystack 1” by Frice (https://sketchfab.com/Frice), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/haystack-1-a1bbf38e91b74b08aba7851a00917843)
  Files: `assets/extracted/props/settlement/haystack-01.glb`, `assets/props/haystack_1.glb`, `public/assets/settlement-props/authored/haystack-01.glb`.
- “Haystack 2” by Frice (https://sketchfab.com/Frice), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/haystack-2-b0f9bf31bec0474fb20f3d911f427a8c)
  Files: `assets/extracted/props/settlement/haystack-02.glb`, `assets/props/haystack_2.glb`, `public/assets/settlement-props/authored/haystack-02.glb`.
- “Library wooden - 18MB” by Mehdi Shahsavan (https://sketchfab.com/ahmagh2e), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/library-wooden-18mb-36b68cbe33b5402faf7e65dc870bb9fa)
  Files: `assets/extracted/props/interior/library-shelf.glb`, `assets/props/interior/library_wooden_-_18mb.glb`.
- “LOTUS” by Amagi_Arts (https://sketchfab.com/natsuboy304), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/lotus-5627ae9572ce419fac75b68a2ac54594)
  Files: `assets/extracted/ground/lotus/lotus-01.glb`, `assets/extracted/ground/lotus/lotus-02.glb`, `assets/extracted/ground/lotus/lotus-03.glb`, `assets/extracted/ground/lotus/lotus-04.glb`, `assets/extracted/ground/lotus/lotus-05.glb`, `assets/extracted/ground/lotus/lotus-06.glb` and 10 more.
- “Low Poly Chopped Logs ( 164 tris | Game Ready)” by QubikPosh (https://sketchfab.com/ar_paby), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/low-poly-chopped-logs-164-tris-game-ready-18aeae1eb9d249bd8c276c46f33ab689)
  Files: `assets/extracted/props/settlement/logs.glb`, `assets/props/chopped_logs.glb`, `public/assets/settlement-props/authored/logs.glb`.
- “Low Poly Forest Tree Pack” by 99.Miles (https://sketchfab.com/99.Miles), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/low-poly-forest-tree-pack-5ff5a51e74324845a4e4905f182dfb2b)
  Files: `assets/extracted/trees/low-poly-forest-pack/rock-01.glb`, `assets/extracted/trees/low-poly-forest-pack/rock-02.glb`, `assets/extracted/trees/low-poly-forest-pack/rock-03.glb`, `assets/extracted/trees/low-poly-forest-pack/rock-04.glb`, `assets/extracted/trees/low-poly-forest-pack/rock-05.glb`, `assets/extracted/trees/low-poly-forest-pack/rock-06.glb` and 12 more.
- “Low Poly Rocks” by Michael Hooper (https://sketchfab.com/michaelhooper), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/low-poly-rocks-9823ec262054408dbe26f6ddb9c0406e)
  Files: `assets/extracted/rocks/sketchfab/low-poly-rocks.glb`, `assets/rocks/low_poly_rocks.glb`, `public/assets/rocks/sketchfab/low-poly-rocks.glb`.
- “Low Poly Stylized Plants Pack Free” by Red_Ilya (https://sketchfab.com/Red_Ilya), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/low-poly-stylized-plants-pack-free-c276a92902c64aa7bd25cc22e411b733)
  Files: `public/assets/gods-end/Assets/terrain/understories/low_poly_stylized_plants_pack_free.glb`.
- “Low Poly Tree Scene Free” by Nicholas-3D (https://sketchfab.com/Nicholas01), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/low-poly-tree-scene-free-89daa5e21f0d4f08a59dba0d566e88bd)
  Files: `assets/extracted/trees/low-poly-tree-scene/grass-dense.glb`, `assets/extracted/trees/low-poly-tree-scene/grass-small.glb`, `assets/extracted/trees/low-poly-tree-scene/tree-01.glb`, `assets/extracted/trees/low-poly-tree-scene/tree-02.glb`, `assets/extracted/trees/low-poly-tree-scene/tree-03.glb`, `assets/extracted/trees/low-poly-tree-scene/tree-04.glb` and 22 more.
- “Lowpoly Fall Foliage Pack” by EvanLegrand (https://sketchfab.com/evan4129), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/lowpoly-fall-foliage-pack-a309cea592804e37af83aed7b99240ad)
  Files: `assets/extracted/ground/fall-foliage/dead-grass.glb`, `assets/extracted/ground/fall-foliage/dry-weeds.glb`, `assets/grass/lowpoly_fall_foliage_pack.glb`, `public/assets/ground/fall-foliage/dead-grass.glb`, `public/assets/ground/fall-foliage/dry-weeds.glb`.
- “Medieval Door Pack” by Thangzy (https://sketchfab.com/thangzy), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/medieval-door-pack-7359ae35ee664739aaaab25726ca4792)
  Files: `assets/extracted/props/interior/door.glb`, `assets/props/interior/medieval_door_pack.glb`.
- “Medieval Drawer” by Zambur (https://sketchfab.com/Zambur), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/medieval-drawer-4f1e62dcea4a4c2588bc80b0b8c034f3)
  Files: `assets/extracted/props/interior/drawer.glb`, `assets/props/interior/medieval_drawer.glb`.
- “Medieval Open Book 1” by J0Y (https://sketchfab.com/lloydrostek), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/medieval-open-book-1-b30b6a9018f842e7b12622387979b0fa)
  Files: `assets/extracted/props/interior/book-open.glb`, `assets/props/interior/medieval_open_book_1.glb`.
- “Medieval Table (Free)” by wolfgar74 (https://sketchfab.com/wolfgar74), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/medieval-table-free-6d4f897c019f4a55aeda23cda6e6fb57)
  Files: `assets/extracted/props/interior/table-long.glb`, `assets/props/interior/medieval_table_free.glb`.
- “Mega Lights Pack” by burnedhrum (https://sketchfab.com/burnedhrum), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/mega-lights-pack-64f05bccecee49ebb7f26c5b949c92e3)
  Files: `assets/extracted/props/interior/brazier.glb`, `assets/extracted/props/interior/lantern.glb`, `assets/extracted/props/interior/torch-stand.glb`, `assets/props/interior/mega_lights_pack.glb`.
- “mirror” by hynuysuu (https://sketchfab.com/hynuysuu), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/mirror-3efcb2a41d7a43c3ad0388292bb7e409)
  Files: `assets/extracted/props/interior/mirror.glb`, `assets/props/interior/mirror.glb`.
- “Obj_Nat_Rock_01” by SaschaHenrichs (https://sketchfab.com/SaschaHenrichs), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/obj-nat-rock-01-62d63fd7d1dd416aac1496eb19c43cc0)
  Files: `assets/rocks/obj_nat_rock_01.glb`, `assets/runtime-sources/rocks/obj_nat_rock_01.glb`, `public/assets/rocks/obj_nat_rock_01.glb`.
- “Old / Ancient Scroll” by Kigha (https://sketchfab.com/Kigha), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/old-ancient-scroll-73e9333251c7490786f99e67beb41d6e)
  Files: `assets/extracted/props/interior/scroll.glb`, `assets/props/interior/old__ancient_scroll.glb`.
- “Old Closet” by Farkhad (https://sketchfab.com/farik2311), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/old-closet-58e00bad070e496bb73604b80229b23e)
  Files: `assets/extracted/props/interior/closet.glb`, `assets/props/interior/old_closet.glb`.
- “Old Forged Fire Cauldron” by Incg5764 (https://sketchfab.com/incg5764), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/old-forged-fire-cauldron-1ecacae62f8e47a887c324a542ef6dbe)
  Files: `assets/extracted/props/interior/cauldron.glb`, `assets/props/interior/old_forged_fire_cauldron.glb`.
- “Old Wooden Table” by GameDev Nick (https://sketchfab.com/GameDevNick), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/old-wooden-table-e53a5ef2faf84edcaddf49d4d27f366c)
  Files: `assets/extracted/props/interior/table-old.glb`, `assets/props/interior/old_wooden_table.glb`.
- “Ottoman Pillow and Carpets” by gauvain_boiche (https://sketchfab.com/gauvain_boiche), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/ottoman-pillow-and-carpets-05a589b28b6946d6912160f9075a2534)
  Files: `assets/extracted/props/interior/carpet.glb`, `assets/extracted/props/interior/cushions.glb`, `assets/props/interior/ottoman_pillow_and_carpets.glb`.
- “Realistics grass 06” by Digital screen official (https://sketchfab.com/ck212575), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/realistics-grass-06-b5956b7d4d1f4ff6ae1dd1320dab0d12)
  Files: `assets/grass/realistics_grass_06.glb`.
- “Ruined rock fence” by VladNeko (https://sketchfab.com/vlad.neko), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/ruined-rock-fence-75e2716c378e4a68bac3577303671921)
  Files: `assets/extracted/rocks/ruined-rock-fence/stone-01.glb`, `assets/extracted/rocks/ruined-rock-fence/stone-02.glb`, `assets/extracted/rocks/ruined-rock-fence/stone-03.glb`, `assets/extracted/rocks/ruined-rock-fence/stone-04.glb`, `assets/extracted/rocks/ruined-rock-fence/stone-05.glb`, `assets/extracted/rocks/ruined-rock-fence/stone-06.glb` and 8 more.
- “Savonarola Chair” by exiS7-Gs (https://sketchfab.com/exiS7-Gs), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/savonarola-chair-5edd06eea6924a259524151452389878)
  Files: `assets/extracted/props/interior/chair.glb`, `assets/props/interior/savonarola_chair.glb`.
- “Seagull – Stylized Animated 3D Model” by AnimalMesh 3D (https://sketchfab.com/AnimalMesh3D), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/seagull-stylized-animated-3d-model-b331b360c0064536a6e517c1a93a349d)
  Files: `assets/animals/seagull__stylized_animated_3d_model.glb`, `assets/extracted/animals/seagull-flight.glb`, `public/assets/animals/seagull-flight.glb`.
- “Settlement interior furnishings” by Sketchfab authors of assets/props/interior, assets/props/treasure_chests_asset_pack.glb (credited per source in assets/README.md); baked by Daniel Sobrado, licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com)
  Files: `public/assets/settlement-props/interior-furnishings.glb`.
- “Simple grass chunks” by 3dhdscan (https://sketchfab.com/3dhdscan), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/simple-grass-chunks-eb4f6dc9d4e3455ea3435385faf58b60)
  Files: `assets/extracted/ground/simple-grass-chunks/chunk-01.glb`, `assets/extracted/ground/simple-grass-chunks/chunk-02.glb`, `assets/extracted/ground/simple-grass-chunks/chunk-03.glb`, `assets/extracted/ground/simple-grass-chunks/chunk-04.glb`, `assets/extracted/ground/simple-grass-chunks/chunk-05.glb`, `assets/extracted/ground/simple-grass-chunks/chunk-06.glb` and 6 more.
- “Small bush” by yanix (https://sketchfab.com/yanix), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/small-bush-f6ed4c70fc024ac88e8e6a19991695af)
  Files: `assets/bushes/small_bush.glb`, `assets/runtime-sources/bushes/small_bush.glb`, `public/assets/bushes/small_bush.glb`.
- “Stylized Bush” by Daniel (https://sketchfab.com/danielpetrov), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/stylized-bush-9d9ce79d3ae040619e96d5b22c7de1a6)
  Files: `assets/bushes/stylized_bush.glb`, `assets/runtime-sources/bushes/stylized_bush.glb`, `public/assets/bushes/stylized_bush.glb`.
- “Stylized grass” by Firdaus Sahak (https://sketchfab.com/firdaussahak), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/stylized-grass-3a5a5c5be677403d9f56e451cd3dd4af)
  Files: `assets/extracted/ground/stylized-grass/clump-01.glb`, `assets/extracted/ground/stylized-grass/clump-02.glb`, `assets/extracted/ground/stylized-grass/clump-03.glb`, `assets/extracted/ground/stylized-grass/source-01.glb`, `assets/extracted/ground/stylized-grass/source-02.glb`, `assets/grass/stylized_grass.glb` and 5 more.
- “Stylized Tree” by yonimantz (https://sketchfab.com/yonimantz09), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/stylized-tree-6d1aeea748f147789004bc03e1930d32)
  Files: `assets/extracted/trees/stylized-oak/stylized-oak.glb`, `assets/trees/stylized_tree.glb`.
- “stylized-components grass and pine scene” by Christian Ortiz (Cortiz), licensed [MIT License](https://opensource.org/license/mit). [Source](https://github.com/cortiz2894/stylized-components)
  Files: `assets/runtime-sources/grass-scene.glb`, `public/assets/grass-scene.glb`.
- “Tall Wooden Medieval Shelf” by Oliver Triplett (https://sketchfab.com/OliverTriplett), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/tall-wooden-medieval-shelf-b6a608be31e943f6a7c06b4134573a91)
  Files: `assets/extracted/props/interior/tall-shelf.glb`, `assets/props/interior/tall_wooden_medieval_shelf.glb`.
- “the wharf   Lake Sea” by adventurer (https://sketchfab.com/ahmagh2e), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/the-wharf-lake-sea-289e2b2c08eb41fcaf14535e03e8deda)
  Files: `assets/extracted/props/settlement/wharf.glb`, `assets/props/harbour/the_wharf___lake_sea.glb`, `public/assets/settlement-props/authored/wharf.glb`.
- “Treasure chests asset pack” by radioape (https://sketchfab.com/radioape), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/treasure-chests-asset-pack-0db556d9681e4ae4bd8f5dd8646d725b)
  Files: `assets/extracted/props/interior/chest-01.glb`, `assets/extracted/props/interior/chest-02.glb`, `assets/props/treasure_chests_asset_pack.glb`.
- “Vessel pack” by MCStudios (https://sketchfab.com/mcstudios), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/vessel-pack-e7f4be89823641d49223005a71525acf)
  Files: `assets/extracted/props/interior/vessel-01.glb`, `assets/extracted/props/interior/vessel-02.glb`, `assets/extracted/props/interior/vessel-03.glb`, `assets/extracted/props/interior/vessel-04.glb`, `assets/props/interior/vessel_pack.glb`.
- “Wall candle” by Valo Niskanen (https://sketchfab.com/Valo.Niskanen), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/wall-candle-593098a9230d4438a40688957784237d)
  Files: `assets/extracted/props/interior/wall-candle.glb`, `assets/props/interior/wall_candle.glb`.
- “Weeds and grass” by spoon420 (https://sketchfab.com/spoon420), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/weeds-and-grass-7e2b98aab6064d63bb2fc3fda8450c27)
  Files: `assets/extracted/ground/weeds-and-grass/flower-01.glb`, `assets/extracted/ground/weeds-and-grass/flower-02.glb`, `assets/extracted/ground/weeds-and-grass/grass-blade-01.glb`, `assets/extracted/ground/weeds-and-grass/grass-blade-02.glb`, `assets/extracted/ground/weeds-and-grass/grass-blade-03.glb`, `assets/extracted/ground/weeds-and-grass/grass-blade-04.glb` and 17 more.
- “Wood_cabinet” by XialiMu.Bell (https://sketchfab.com/XialiMu.Bell), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/wood-cabinet-9d7cdd212918484eb83591f25cfd78f7)
  Files: `assets/extracted/props/interior/cabinet.glb`, `assets/props/interior/wood_cabinet.glb`.
- “Wooden Bed” by toAflame (https://sketchfab.com/toAflame), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/wooden-bed-a12d3ae76e3944428f14e5b15d4f0efd)
  Files: `assets/extracted/props/interior/bed.glb`, `assets/props/interior/wooden_bed.glb`.
- “Wooden bench” by VVMGames (https://sketchfab.com/vvmgames), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/wooden-bench-c251ba8077434a4396d6c677ffba3a7d)
  Files: `assets/extracted/props/interior/bench.glb`, `assets/props/interior/wooden_bench.glb`.
- “Wooden Bookcases with Books” by Matthew Collings (https://sketchfab.com/mtcollings), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/wooden-bookcases-with-books-d0618ac16b2a4a87b9b6c7d5e6765626)
  Files: `assets/extracted/props/interior/bookcase-low.glb`, `assets/extracted/props/interior/bookcase-tall.glb`, `assets/props/interior/wooden_bookcases_with_books.glb`.
- “Wooden Cart” by Filip (https://sketchfab.com/filip.hans.nyberg), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/wooden-cart-eb41c6490a5546269055916029e623ee)
  Files: `assets/extracted/props/settlement/cart.glb`, `assets/props/wooden_cart.glb`, `public/assets/settlement-props/authored/cart.glb`.
- “Wooden lantern (Gods' End)” by Daniel Sobrado; rock texture by PolyOne Studio (https://sketchfab.com/polyone), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/free-pack-rocks-stylized-7c60b4d1b8ab4187965f30c5e0212fc0)
  Files: `public/assets/gods-end/Assets/terrain/fantasy/lantern.glb`, `public/assets/gods-end/Assets/terrain/props/lantern.glb`.
- “Worn Medieval Bar” by LewisBaker (https://sketchfab.com/LewisBaker), licensed [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). [Source](https://sketchfab.com/3d-models/worn-medieval-bar-46e66c46ad7748e2b7dfafaca5d33dfa)
  Files: `assets/extracted/props/interior/bar.glb`, `assets/props/interior/worn_medieval_bar.glb`.

<!-- asset-registry:credits:end -->
