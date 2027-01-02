# Settlement rendering

Azgaar burgs are planned by `src/editor/world/settlements/` (streets, plots,
defences, decor). Until 2026-10-08 nothing drew that plan: a town was the road
tile and its flattened pads. `SettlementView` now draws it.

## Pieces

| Module | Role |
| --- | --- |
| `view/SettlementView.js` | Adopts the settlements near the focus (at most three), spreads their preparation over frames, picks a tier per placement and writes the instance buffers. |
| `view/SettlementSite.js` | One settlement: its dressing, its placements and its paving meshes. |
| `view/SettlementPrototypePool.js` | One instanced renderer set per pooled variant and tier, installed one a frame. |
| `view/SettlementMeshData.js`, `settlementGenerator.js`, `SettlementMeshWorkerClient.js` | A variant's workshop geometry as transferable arrays, made by the threads that all labs share (`src/labs/createLabBuilder.js`) and kept between visits in a database of their own (`drusniel-lab-meshes`). After a change to the generator run `npm run generate:workshop-version`, or a test fails: the version is part of every key. `config/labs.yaml` sets threads and space; `?labCache=0` builds everything anew. |
| `collision/providers/SettlementCollisionProvider.js` | Buildings and heavy street furniture as oriented box colliders. |
| `view/SettlementPlacements.js` | Plan space → canonical world poses. Pure. |
| `paving/SettlementPavingGeometry.js` | Ribbons along streets and a disc for the square, draped on the terrain. Pure. |
| `paving/PavingLift.js` | How far that paving lies above the ground, noted as it is laid; residents stand on it (`SettlementResidents.footing`). |
| `paving/SettlementPavingMaterial.js` | The paving material, with a border that frays stone by stone. |
| `SettlementPlanting.js`, `view/SettlementPlantingMesh.js` | Bushes and vines against walls, by [spawn rules](town-plants-2026-12-31.md), and their meshes. |
| `SettlementStones.js` | Loose stone — guard stones, quarry blocks, field clearance — planned as props. Pure. |
| `view/SettlementStoneMesh.js`, `SettlementStoneMaterial.js` | A `@drusniel/procedural-stone` shape in the colours of the town's stone, made in the settlement worker, and what it is drawn with. |
| `surfaces/SettlementDressing.js` | Which CC0 texture sets each settlement wears. Pure. |
| `surfaces/SettlementSurfaceLibrary.js` | Makes those sets on demand, in parallel, reference counted. |
| `surfaces/SettlementProceduralBaker.js` | Generates a set in GPU memory from a Procedural Texture Lab recipe. |

Nothing is stored with the world: plans are derived (`SettlementPlanner`), and so
is everything drawn from them.

**Who builds a house.** `townHouses: library` in `config/labs.yaml` has the House Lab build the houses (`src/labs/houses.js`);
`workshop`, or `?townHouses=workshop` for a comparison, has our own generator build them. Props and grown
buildings are always ours. A recipe the library refuses is built by ours, with one warning. Only the picture is the
library's: doors, windows, collision and rooms still come from the recipe, and `test/town-houses.test.js` holds the library
to the same footprint, clear doorways and rooms, at most twice our triangles near by, and no more than a quarter over ours far away.

**Who builds a castle.** `townCastles` is the same choice for walls, towers, gates, keeps and halls (`src/labs/castles.js`). It stands at `workshop` until a capital was looked at on the PC; `?townCastles=library` shows the
library's. Near by both have the same triangles and outline, and far away the library's are plain walls under battlements, 760 triangles for a gate where ours keeps about 48,000. `test/town-castles.test.js` holds the library to that, and to a clear way through every gate.

**Large rocks.** A kind of `SETTLEMENT_STONES` with `packs` is drawn from a rock pack of the Stone Lab (`src/labs/rockPacks.js`), chosen by the stone the
town builds in, with a near and a far mesh. `rockPacks: false` in `config/labs.yaml`, or `?rockPacks=0`, has the enlarged small stone back, which also stands in where a bake fails or there are no threads.

## Levels of detail

A pooled house is 15–48 k triangles, so each variant has two tiers. Inside
`nearIn` (70 m) a placement draws the full mesh; beyond `nearOut` it draws the
far tier — for a house its plaster shell, roof and openings, which are material
families of the same mesh and cost no second generation; for masonry the
workshop's shell tier. The two cross-fade by screen dither. Street furniture is
drawn only within `smallRange`. Constants live in `SETTLEMENT_VIEW`.

Generating a variant takes about 0.1 s, so its geometry is made in a worker and
the main thread only installs the result, one variant a frame, nearest first; a
town fills in around the player. Three costs had to go before that stopped
dropping frames (worst frame while a town fills in: 160–250 ms → 44–85 ms):

- generation itself, now in the worker (the pool generates here only if no
  worker exists, or it dies);
- the workshop synthesising a dozen textures per variant that the town's
  surface sets then replace — `createWorkshopMaterials` now skips a family's
  synthesised maps when a set is supplied for it;
- a variant's nine or so new materials all compiling on first draw — new meshes
  are prepared in the gameplay passes by the streamed draw-preparation queue, and
  the flat stand-in stays until they are (`SettlementTierPublication`).

The view takes its turn from the frame's deferred budget and runs anyway after
`starvationFrames`, so a busy frame cannot starve it for good.

### Arriving in a town

A town used to stay flat, untextured boxes for minutes. What decides how fast it
fills in (Hatham, 1,076 buildings, RTX 5050 laptop, 2026-12-23: streets and the
nearby houses about 22–32 s after a camera cut, every room by 62 s; before the last
two points below, neither streets nor rooms had come after 150 s):

- **Slow frames earn longer turns.** `SettlementWorkTurns` gives the town a share of
  a long frame and alternates finished houses with the streets and rooms.
- **A house replaces its stand-in when its own meshes are drawn**, not when the whole
  city is ready.
- **Textures are decoded once.** They are uploaded in slices, and copying a slice from
  an image element decoded all of it again: 10 ms against 0.2 ms from a bitmap
  (`DecodedImages`).
- **A load is timed in frames, not seconds**, so a slow machine is not dropped back to
  play's per-frame caps halfway. It sends its next batch of draws only once the GPU
  has finished the last (`GpuBatchFence`): an integrated GPU hung during one arrival
  before that was added. The fence has not been tried on that GPU since.
- **Streets and foundations go up before the rooms** (`SettlementSite.installation`:
  `groundReady`, then `pavingReady`).
- **The load lasts while a town in reach lacks streets or rooms**
  (`SettlementView.arriving`). In play its rooms publish at about one draw a second.

Timed A/B, `7c011553` against `f56bef3f` (`settlement-approach --burg 21 --warmup 10 --settle`, 15 s run, A B B A,
RTX 5050 laptop, installed Chrome):

| | Before | After |
|---|---|---|
| Average FPS | 41.4, 40.9 | 36.5, 38.2 |
| Frame p50, ms | 19.1, 18.6 | 23.7, 22.1 |
| Frame p95, ms | 51.7, 51.4 | 55.8, 53.6 |
| Longest frame, ms | 478, 403 | 283, 142 |
| GPU p50, ms | 21.9, 22.0 | 22.5, 22.7 |
| Pipelines compiled in play | 33, 33 | 23, 23 |

The runs do not draw the same scene. The old version prepared no more draws after about the first
4 s, with 56 still waiting at the end; the new one kept preparing them for most of the walk and ended with about 10 % more
triangles on screen. So part of the cost is scenery that was missing before. How much is not
separated: the last fifth of the walk, with little left to prepare, was still 3–4 ms a frame slower.

Standing still at one fully loaded spot in Hatham the two versions draw at the same speed: 17.8 ms
a frame after, 17.4 before, with single readings from 16.7 to 18.7. The new surfaces
therefore cost nothing measurable there; the walk's difference is scenery being prepared and drawn. In
both versions hiding every room indoors saved about 1 ms.

### Time for the rooms while loading

Once streets and houses stand, only the rooms are left, and they are built on the main thread. A slow frame leaves the shared
budget nothing, and at play's share (2 ms and 8 % of the wait, every second frame) they took over 100 s with nothing else to load.
While the game loads they get a quarter of the time since their last turn, every frame, at most 40 ms (`SettlementWorkTurns`).
All of Hatham with loading held, RTX 5050 laptop: 87–88 s cool; once its processor has throttled, 192–193 s with this, 210–229 s
without, 208 s for the version before the real houses. The GPU batch fence makes no difference in the throttled state (four runs).

**Timing on this laptop:** after about two minutes of load its processor falls from about 135 % to 70 % of base speed and stays
there for the runs that follow. Compare only runs in the same state: log `PercentProcessorPerformance`, alternate the versions, and rest between runs.

### Open doors show the room behind them

A door that stands open is a real opening: the sheet behind a wall's logs, planks or plaster is cut round it (`HouseWallShell`), and
coursed stone already left it clear. A 256 m cell's rooms draw while one of its doorways within 60 m can be seen into, or the camera is
in or beside one of its houses (`RoomDoorways`). While they do not draw, a dark panel closes the cell's doorways; the two swap in
`SettlementSite.cullInteriors`, so a doorway is never both or neither. Window panes stay opaque. Drawing the rooms or the panels gave
the same median frame at a street (18 ms) and a tavern door (24 ms) on the RTX 5050 on 2026-12-24, in steps of the display's 6 ms, so
a smaller cost is not excluded.

While a house is still its plain stand-in, its doorway shows that stand-in's flat wall until the finished house replaces it
(seen in Marlne for some seconds after a camera cut).

### Ground, wood and stalls

- **Banks.** Rock below the mountains is `lowlandRockColor` (`config/terrain-material-bake.yaml`), a warm grey; the mountains' blue-grey
  `rockColor` takes over with height and in crag biomes. The far band beyond 260 m still bakes `rockColor` at every height.
- **Paving edges.** The last stones sink into soil, joints first, and soil drifts over squares in patches (`SettlementPavingMaterial`).
  Trodden earth reaches 3.4 m from a plot, in rings no more than 0.8 m apart: further apart, the slope pokes through as pale shards.
  Paved streets and squares carry a 2.6 m earth verge of their own (`VERGE`), so no raw terrain shows between house and street.
  Town ground follows the two triangles each terrain cell is drawn as (`createSettlementTerrainHeightSampler`), and a square lies 2 cm over the streets that meet it (`SQUARE_SEAT`).
- **Wood** weathers to silver-grey in patches (`silver` in `townWeathering.js`) and is drawn away from the workshop's red (`KIT_HUE.wood`).
- **Door light.** At night each door throws a fan of firelight on the ground (`DoorGlow`, one draw a town). It multiplies the
  ground already drawn, so it needs no scene light and adds nothing by day. Taverns, inns, shops, bakeries and smithies always have
  lit windows (`dwellingSeed`); 3 in 10 other houses stay dark.
- **Goods before a front** (`streetVignettes`, `tradeGoods` in `SettlementDecor.js`) stand by their own depth, their back
  0.45 m inside the plot, clear of door and street: three homes in four, and most trades. How often is `HOME_GOODS`.
- **Outside stairs** of stone are the House Lab's: treads on a coursed body.
- **Stalls** carry trays of produce (`MarketGoods`), 4,000–7,000 triangles each.

### Light out of the sun

Walls in shade take `lighting.buildingFill` and `buildingBounce` (live as `buildingShade` in `foliageLight.js`), close to what boulders
take; at a fifth of that, noon fronts read as dusk. Open ground in a town takes `groundShade`, blended in by `SettlementGroundBounce`
and zero in the country. A room keeps `roomDayBounce` of its sky light in every corner, warmed by its boards; it shares the uniform of
the moonlit bounce, so it costs nothing. By day each pane mirrors the sky at its own small tilt (`townGlass.js`; more tilt reads as a chequerboard), by night `roomBehind` makes it brighter where a flame stands, and the leading is drawn
there only: timber diagonals over it read as a tangle.

A log house has no rendered wall, so its finish (ochre, limewash) is replaced by grey lime between the stones of its base
(`SettlementWallFinish`). A room with no hearth is lit by its candle alone, which therefore gives several times a hearth room's
(`LONE_CANDLE`), and panes glow at night no brighter than the room beside them. `InteriorBuilder.box` grains a wooden box along its
longest side, and each box is cut from its own place in the texture. A shop's counter is always drawn board by board, with round turned ware on it that keeps clear of the light. The shared projection already runs the grain along a beam: do not quarter-turn it for logs.

### One draw per material

three refreshes a node material in full on every draw (about 0.025 ms of main
thread), and a town drew every variant's four to seven material families
separately: about 136 settlement draws a frame at the gate, plus 54 in the
shadow maps. Two things merge them, without touching selection, fades or
coverage:

- `SettlementMaterialCanon` shares equal workshop materials across variants: a
  style's 336 collapse to 13–15. Equal means every property, with textures
  compared by image source, so a procedurally textured material never matches.
  Grouped renderers of one material also share one instance material, which
  the pool owns (`sharedInstanceMaterial`), so the shader is built once.
- `SettlementDrawGroups` mirrors every published near or far mesh of one
  material into one mesh (`SettlementDrawGroup`): member geometry moved into
  one vertex buffer and instance rows copied to the member's own range of one
  instance buffer, drawn with one `drawIndirect` per member in view whose
  `firstInstance` selects its rows. Instance attributes are read unchanged, so
  every material decoration works as before. The members stay where selection
  writes them, on a layer no camera draws (`GROUPED_LAYER`); until a member is
  in a ready group it draws itself, so nothing gaps.
- The merged vertices exist once, on the graphics card (`GpuOnlyAttributes`). A
  member drops its own copy, in memory and on the card, when its group takes it;
  a group that grows copies its vertices on the card. So never read a grouped
  mesh's `position` array: it is empty. A tier that needs its geometry again gets
  it back through `SettlementDrawGroups.returnGeometry`. Losing the device
  restarts the editor, which builds the geometry anew. Paving, rooms and the
  skyline keep their arrays, because `LocationSurfaceResidency` restores from them.

At the gate that is 41 draws and 30 in shadow, from 18 groups. A group that
outgrows its buffers is rebuilt and uploaded in slices by the draw-preparation
queue while the old one still draws. It needs WebGPU's
`indirect-first-instance`; without it every mesh draws itself. Crafted stone
and trim keep their own draws.

## Collision

`SettlementCollisionProvider` is a component of the natural collision provider.
It reads the same derived plans as the view, so what blocks the player is what
is drawn: one oriented box per building over its plot (less the plot margin),
slimmer boxes for masonry, two piers for a gatehouse so the road through it
stays open, and boxes for wells, stalls, carts, barrels, quarry blocks and
boulders. Each solid is owned by the chunk its centre falls in. Lanterns,
benches, fences and the like are left passable. `collision.settlements.enabled`
turns it off.

## Paving

The terrain can only say "road tile" on a 2 m grid. Paving is separate geometry
lifted a few centimetres over it: setts on streets, flags on the square and door
walks, earth on country lanes and in hamlets. Heights are the generator's vertex
heights bilinearly blended — the surface the terrain mesh actually has. Layers
overlap at every junction, so each rides its own lift and is drawn a little
nearer to the eye (`paving/layOverGround.js`). Its corners move, not its
triangles: a polygon offset parts slabs in depth on a slope, and contact shade
and lamplight draw those gaps as dotted dark seams.

A photographed set repeats every 1.6–3.2 m, and down a long street the repeat
read as stripes. `paving/pavingUntiling.js` lays it stochastically (Quilez's
technique 3): a world-noise index picks, patch by patch, which offset copy of
the set is laid — offsets on the R2 sequence, never turns, so the normal map
stays valid — and neighbouring copies cross-fade on the setts' own relief.
Colour, normals and occlusion all come from the same two copies; untiling the
colour alone (the earlier two-sample blend) left the relief tiling, and the
relief is what reads at a grazing angle.

### Terraced squares

A square that falls 5 m or more from side to side can be laid out as terraces (`SettlementTerraces.js`): nearly level
bands every 10 m up the slope, a retaining wall between each two, and one flight of steps per wall, to one side and the
other in turn. Towns get it by name, `terraces.towns` in `config/region-peoples.yaml`; run
`npm run generate:region-peoples` afterwards. Only Lonsnesber has it so far.

One record on the square, `square.terrace`, gives the ground, the paving, the masonry, the solids, the stalls' places and
what people stand on (`terraceFooting`): change it there, never in one of them. Plots are chosen on the hillside before
terracing, so no house moves. Walls lie on the terrain's own vertices, because the ground can only drop over a whole
cell and the wall has to hide that drop. Dressed tops stand 0.16 m over the ground: paving is drawn 0.1 m over it.

A walker stands only on a solid wider than itself (about 0.7 m), and a tread is not. So the solid of every step, in a
flight or before a door, runs on under the higher one, and a house's plinth can be stood on
(`test/settlement-doorsteps.test.js`).

## Dressings and textures

`npm run fetch:settlement-textures` downloads eleven CC0 sets from Poly Haven
and writes them as 512 px WebP under `public/assets/textures/settlement/`
(sources in `THIRD_PARTY_NOTICES.md`). A settlement's id picks its dressing — a
cobble set, a flag set and a timber tone — and its style's roofing picks the roof
set. A town loads only its own seven sets, in parallel, when it comes into range,
and releases them when it leaves; none of it runs at startup.

Building surfaces reach the workshop through
`withWorkshopSurfaceOverrides`, scoped to one generation, so workshop authoring
and baked objects are untouched. Plaster, stone and roof sets are stored neutral:
the wall finish and the per-stone and per-tile vertex colours tint them. (The
workshop's synthesised stone and roof albedos repeat the palette, which
multiplies it in twice and is why un-dressed masonry renders dark.)

A house's stone storey is bedded: `buildWallCourses(…, { bedding })` lays a
mortar box behind each course run, 3.5 cm back from either face and stopping
where the stones stop at an opening. Towers, gatehouses and chimneys always had
a core; house walls were stones alone, so every joint the jitter opened looked
through the wall, as a dark crack or a line of daylight between courses.

No town is paved in `flag-slate`: its pale joints between flat dark stones read as cracked mud across a square. It stays as the
fallback and for other uses. Paving needs joints darker than its stones.

### Baked surfaces

A set with a `surface` is a [Procedural Texture Lab](https://github.com/danielsobrado/drusniel-procedural-textures)
surface preset (its `docs/surfaces.md`), loaded from prebaked files, or baked in GPU memory by `SettlementSurfaceBaker` where they are missing.
The brick walls of `dark-quarter` and `black-setts`, the setts and gravel of `old-market` and `old-town`, the paving
of Elenoria and Umbra'kor, and the plain-tile and shingle roofs are made this way.

- **Scale is physical.** `tileMetres` is the preset's own. A wall's `repeat` follows from it and the workshop's
  projected UV density, so a brick is a brick on every house.
- **Shaders are shared.** A bake is about a dozen small passes compiled once per family; only uniforms differ between
  presets. The second brick or paving of a session costs no compile. Bakes run one at a time and stop between passes when
  their town is left.
- **Tiles close exactly.** The noise is periodic, so there is no cross-faded border.
- **Tune in the row or the preset.** `shape` and `weather` on a set override the preset's own; a look other games could use
  is a preset in the Lab's `config/surface-presets.yaml`.
- Where the ground would poke through a street, the paving there is raised clear of it, up to 0.6 m (`paving/pavingClearance.js`).
- Carts and casks stand at the kerbs of an avenue by turns left and right (`avenueKerbs`, `KERB_GOODS` in
  `SettlementDecor.js`), and 5.5 m of roadway always stay free.
- Snow, moss and wetness stay with the game's coats: the Lab reports where they would settle and never bakes them in.

A realm's own dressing (`elven-grove`, `umbral-depth`) is worn by all its towns and no others.

**The same surfaces as files.** All their inputs are constants, so `npm run bake:settlement-surfaces` bakes the eight sets
to pictures beside the photographed ones: colour and normals at 1024 pixels, the packed map at 512. It uses software WebGPU, needs a
full Chromium (Playwright's own, or `CHROME_BIN`) and no graphics card, and stops if the browser has no WebGPU.
The game loads them (`bakedSurfaces: files` in `config/labs.yaml`), so no town bakes on arrival; `?surfaces=runtime` bakes as before,
for a comparison. `baked.json` holds a key for each set, made from its recipe, its size, the encoder and the Texture lab's commit, and the hash of each file.
`test/settlement-surface-files.test.js` works them out again, so a changed row, a new lab version or an edited picture fails until the
sets are baked again. With `-- --check` the command bakes again, writes nothing and compares; with `-- --only <set>` it bakes one.

**Roofs wear a pattern of tiles.** Town houses are built at detail 2, whose roofs are decks with battens; tiles are
modelled only at detail 3. A dressing's `roofs` names its set for each roofing of the settlement's style: slate or split
shingle, pantile or plain tile. Keep a roof's tones close, or it reads as patchwork from the street.

**Dressed stone and timber keep their photographs.** Their blocks and beams are modelled, so they need a face and no joints.
Baked faces were tried on 2026-12-22 and looked flatter than the photographs.

**Wood is grained along v**, in every set and synthesised texture. House builders lay u along a member, and `HouseKit`
turns all wood as it is added, so the grain runs along beams and up posts.

### Procedural sets

Some sets are not images but [Procedural Texture Lab](https://github.com/danielsobrado/drusniel-procedural-textures)
recipes: a few kilobytes of `.ptl.json` under `public/assets/materials/settlement/`,
exported from the Lab's presets by `npm run export:ptl-settlement-recipes` (which
needs a Lab checkout; the game does not). The game depends on the PTL runtime
only (`procedural-texture-lab`, pinned to a pushed commit on GitHub; `vite.config.js` dedupes
`three` so it shares the app's copy).

`SettlementProceduralBaker` compiles a recipe with the runtime's
`ProceduralMaterial` and bakes its stack **a layer a pass** (`bakeStaged`) onto
an oversized square: each pass adds one layer to accumulators read back from
the last, and the final pass applies the stack's finishing terms and writes
colour, normal and AO/roughness/metalness. The overshoot is then cross-faded
back over the opposite edges so the tile repeats. It never leaves the GPU: the
editor runtime does no readback.

These are the older Lab recipes; no dressing uses one now, and new sets should be baked surfaces.

Two things were learnt the hard way and must stay:

- A whole stack as one shader compiles far slower than its layers do apart:
  the Lab's cut cobble (nine layers) took 45 s as one pass and takes 3–4 s
  staged; its gravel went from 21 s to 2 s. Every pass is compiled with
  `compileAsync` — a synchronous compile stalls the GPU, and the game with it.
  Staging needs `createSurfaceNodes(…, stage)` from the runtime; without it the
  baker falls back to one pass.
- A generated set's texels exist only on the GPU. The workshop disposes the
  textures of every material family a building does not use (a wall has no
  roof); that used to re-upload a photographed set unnoticed and wiped a
  generated one for good, leaving walls discarded. Sets are flagged
  `sharedSurface`, and the workshop's three disposers skip that flag.

A town waits for its whole dressing, so a set must generate in seconds. A set that fails to
generate falls back to its role's photographed set.

## Loose stone

Guard stones at house corners, dressed blocks by smithies and warehouses, and
boulders with their scatter at field corners come from
[`@drusniel/procedural-stone`](https://github.com/danielsobrado/drusniel-procedural-stones),
not the workshop. The library returns renderer-neutral arrays in ~20 ms and
~200 triangles a stone. The settlement worker makes each shape once and keeps it; `SettlementStoneMesh` colours them from the town's stone
palette by the library's tone, cavity and moss channels and maps the town's stone
surface set over them, so a boulder by the wall is the wall's stone. They are
planned last, from the same seeded stream, so retuning them never reshuffles a
town. The dependency is pinned to a pushed commit on GitHub.

## Layout, life and light

- **Districts** (`SettlementPlots.planDistricts`): towns and larger give sectors
  a character — a quay where a port meets its water, a wealthy quarter toward
  the keep, craftsmen along the road left over — each with its own building mix.
- **Ports** (`SettlementStreets.waterBearing`) get a quay road first, toward the
  nearest unbuildable ground.
- **Walls** (`SettlementDefences.wallLine`) follow three slow waves, only ever
  outward of the town, with lengths laid by distance along the line.
- **Aprons**: bare trodden earth round every footprint, tucked under the wall.
- **Variation**: a stable shade per placement over the pooled mesh; barrels and
  crates by the doors of trade.
- **Culling**: placements outside the camera frustum (plus a shadow margin) are
  not drawn; the visible set is re-chosen when the camera turns.
- **Skyline** (`SettlementSkyline`): a box and a gable per building, one mesh a
  town, out to 3.2 km. A town's skyline hides once its own site is prepared and
  paved, rather than at a set distance. Towns are sized by population and a city
  is up to about 820 m across, so a fixed distance would leave a gap or an
  overlap. An adopted site draws its buildings out to 1500 m (`farRange`).

## Town size

A burg's size follows its Azgaar population (`SettlementProfile.townSize`):
- About one building per 7 people, capped at 1,500.
- The radius is the area those lots need (`LOT_AREA` 320 m² each).
- Farms scale with the building count.
- Ring streets run every 80 m and spoke lanes stand about 70 m apart in each
  ring, so blocks stay one lot-row deep at any size.
- A town too small for rings — and every street village — grows lanes
  (`SettlementLaneFill`) until it has about 9.5 m of street per building. Every
  plot fronts a street, so fill follows frontage: with a road or two and no
  rings a village housed a quarter to a half of its people. Lanes branch
  roughly square off existing streets, held 20 m from any other. Small radial
  towns now fill 74–90% of their lots and street villages 64–75%, like the ring
  cities' ~80%. A 1.8k village plans in about 13 ms, three times its houses.

A 5k town plans about 780 buildings in about 280 m, and a 38k city about 1,450
in about 410 m. The classes (hamlet → metropolis) now only rank a place:
landmarks, walls and market. `scripts/measure-settlement-plan-scale.mjs` prints
size and plan time per population; a capped city plans in about 40 ms.

## Town identity

Every town is itself through a *signature* (`SettlementSignature`): a few
discrete choices drawn from the burg it already is — world seed, id, rank,
walls, port, roads, realm — on a random stream of its own. Nothing in it is a
per-town asset, so identity costs no meshes and no draw calls: the world's mesh
pool stays styles × kinds × variants, and the variety is in how a town combines
them. The signature travels with the plan as `plan.signature`.

- **Layout grammar** (`grammar`), scored and drawn: **radial** (rings and
  spokes; every walled town, so gates still meet its mains), **grid** (two
  straight axes turned to the strongest road, block streets every 70 m;
  capitals and the imperial and scholarly realms lean to it) and **linear**
  (one road through the square; small towns on one or two roads, at most 150
  buildings). Grid block streets are planned as kind `'ring'`.
- **Street hierarchy.** Towns of rank 2 and up widen mains into **avenues**
  inside the town — the quay or busiest road, or every main in a capital or a
  grid: 9 m, 11 m when grand. An avenue stops at 0.92 R and the same street
  goes on as a 5.5 m road, which is the one a gatehouse stands on. Avenues are
  paved in flags and lit down both kerbs. Where every main is an avenue the
  square is 1.5× wider.
- **Markets** (`SettlementMarkets`), named from the town and its first
  economic role: grand square (fountain, two stall rings), market hall
  (arcaded `market-hall` house standing in its square), market street (a
  street village's first 0.45 R at 12 m with a row of stalls), plain square.
  Cities, double-market towns, ports and gate-market towns open secondary
  squares beside a main street, clear of every street: a fish market where
  the quay road meets the water, a gate market inside the wall. `plan.squares`
  holds them all, primary at the origin first; `squareRadius` stays the
  primary's.
- **Look.** Each town favours two or three variants of each house kind (4× as
  often). A realm whose `roofPitch` is far from 40° gets a steep or low sibling
  of its culture style, and its `dressingPreference` dresses two towns in three.
- **Height.** A street mixes one, two and three storeys. Every dwelling variant
  in `SettlementBuildingCatalog` declares its `storeys`, and the planner weighs
  each plot's pick by `SettlementStoreys`: a soft bell round a target that rises
  toward the centre (three round the market, one at the edge) and with plot
  area. It multiplies the town's favoured weights and draws from the plan's own
  stream, so the same plot keeps the same building; the pool grows only by the
  catalog's two added variants (a one-storey house, a two-storey townhouse).
- **Balconies and outside stairs** are catalog features (`outerFeatures`) of
  generated houses with an upper floor (`HouseOuterFeatures`): a timber balcony
  on the first floor's own level with its door, braced joists, plank deck and
  rail; and a flight up a side wall to a first-floor door on a landing — stone
  where the ground floor is stone, timber with a rail otherwise. They are pooled
  variants like any other, so every realm has them and costs no extra draws;
  the footprint includes them.
- **Traits** from a fixed table, 1 for a hamlet up to 4–6 for a metropolis
  (place-identity plan §27): grand-avenue, planted-avenue, fountain-square,
  market-hall, double-market, harbour-market, gate-market, flower-town,
  lantern-lit. Each acts in the stage it belongs to.

Adding a style or a pooled house regenerates the doors
(`npm run generate:settlement-doors`).
- **Residents** stand at `SettlementGathering` spots — stalls, well, benches,
  trade doors, main streets — up to 14 a town.
- **Dusk** (`SettlementDusk`): one uniform from the sky's sun height and key
  light; window recesses glow in most houses and lantern glass burns. Emissive
  only — no lights. **Smoke** (`SettlementSmoke`) is one instanced sprite draw a
  town, animated entirely in the shader.
- **Art direction**: photographed colour maps get a median pass and a little
  saturation at fetch time, so paving sits with the painted vegetation.
- **Wall tops** are walkable colliders at the wall-walk's own height.

## Roads and water

A town is built round the roads the map already lays. Its main streets are those roads, its gates stand where they
cross the wall, and nothing else may stand on them. It is built on what the finished map calls land, and bog pools
end at its edge. The rules, and the command that checks them over the whole map, are in
[placement rules](placement-rules-2026-12-31.md).

## Gate approaches

`SettlementGateApproach` plans the ground in front of each wall gate, from the
finished town and on a random stream of its own, so nothing in it can move a
house. It is the first slice of the environment-art plan: every walled town gets
it. Cyvazin (burg 18) was the town to look at until 2026-12-16; in the game it now
shows only its gate (below), and the QA fixtures build it above ground.

- **Sightline.** `plan.approaches` are 54 m of road out from each gate, tapering
  from 7.5 m to 4 m half-width. `SettlementPlanIndex` inserts them as street
  segments, so the field paints them as road tile; that, plus the path clearance
  round road tiles, is what keeps trees and grass off the view of the gate. There
  is no separate tree rule. An approach stops short of its first unbuildable
  station, and a gate facing that ground straight away has none.
- **Grounding.** The paving lays an earth ribbon along each approach, flared at
  the gate and no wider than the road at its far end, so it is deliberately
  narrower than the cleared sightline. A wider ribbon turns the
  whole approach into a bare yard and the road stops leading the eye. Fieldstone
  and the odd boulder lie along the wall foot either side of the gate.
- **Props come in scenes, not scatter.** `gate_checkpoint` at every gate: a
  banner either side of the passage (one banner per town), two lanterns, a spear
  rack and stores on one side. `merchant_stop` at alternate gates: a cart drawn
  off the road, its load, and a hitching rail. Each goes through
  `occupancy.fits` and is left out where the ground or a neighbour refuses it.
- **New trim.** `gateBanner`, `spearRack` and `hitchPost` are crafted kinds, so
  they cost no workshop generation. Like all crafted kinds they stop at
  `smallRange`, so a town's banners appear at 95 m.

A town's seed takes `SETTLEMENT_LAYOUT_EPOCH`, not `SETTLEMENT_PLAN_VERSION`:
the version only invalidates caches. Hashing it redrew every town on each bump,
which also makes a perf A/B compare two different towns. Measured on
`settlement-approach` (burg 18, `--warmup 20 --duration 12 --settle`, frozen
copies, alternating runs): 77.4 and 69.9 FPS before, 74.7 and 73.6 after, p95
24.5 and 29.6 ms before, 26.5 and 28.2 ms after, hitches 13 and 17 before, 17 and
18 after. The FPS and p95 differences are inside run-to-run spread; two runs a
side cannot rule out a small hitch increase.

A regional asset may also be a building of kind `gatehouse`, stood on a street
inside the town. Only the gatehouses from `planDefences` are wall gates (their
`front` is null), so filter on that when reading a plan.

## Towns below the ground

A town in an underground region (`config/region-peoples.yaml`) shows one gate, whatever its size. `SettlementGatePost`
plans it in place of the whole town: the region's `gate` landmark, a paved court where the road ends, lanterns, and
up to 22 stones stacked into a tor round the gate. It has no houses, walls, farms or lanes.

- **Where it stands.** The court is the burg's own point, so teleports and map markers lead to it. The gate takes a
  side with room for it, and of those the one with the most hill behind it and the most level way to it.
- **Room.** The gate, the rocks and the furniture go through `SettlementOccupancy` like everything in a town, with the
  map's own roads in it. A stone rests on the ground or on the stones under it, and one that would stand in water, in
  a road or in the way in is left out.
- **Rock.** `crag` and `spur` are loose stones like the others, drawn as far as the gate is. `plan.rocks` lists those
  on the ground, which keeps plants out of them and leaves the terrain's slope alone.
- **People.** Only the guard: up to four, or the simulator's named people who work in security.
- **The way down** is [the city below](../world/region-peoples-2026-12-30.md#cities-below-the-towns).

## Trim, shade, sound and ways in

- **Trim** (`SettlementTrim`, `view/SettlementTrimMesh`): hanging signs and
  striped awnings on places of trade, ivy patches on some house walls, sheep in
  some fields and hens by farmsteads — small vertex-coloured meshes the view
  builds itself, pooled like loose stone (`SettlementCraftedKinds`). Every third
  wall length and the keep are the workshop's own overgrown (`ivy`) variants.
- **Ground shade** (`addShade`, `createShadeMaterial`): the ambient occlusion a
  building casts on the ground, as a dark ring that overlaps in alleys. One
  transparent draw a town; there is no screen-space pass.
- **Haze** (`createSettlementHaze`): faint drifting discs along main and ring
  streets and over the square, thicker and warmer at dusk.
- **Sound** (`audio/settlement_ambience.js`): a synthesised murmur that swells
  toward the middle of the nearest town, louder for bigger towns and quiet at
  night, and an anvil ringing in runs within 70 m of a smithy by day.
- **Doorways**: with `collision.settlements.enterable` (default on) a house is
  wall boxes round its measured room with a gap at its door, and the room is
  furnished (see Doors and rooms); set the flag false for solid houses.
- **Wall stairs**: one wall length in seven carries a flight on its inner face.
  The mesh has twenty steps; the collider ten treads, because the character
  motor only stands on a box wider than the capsule.

Two collision facts this work turned up, both easy to get wrong again:

- A box collider's `dimensions` are full extents. The first version passed half
  extents and every building blocked half its footprint.
- `boxTopSupport` used to hold a character only within a quarter radius of a
  box's edge, while a capsule pressed against the box stands a full radius off
  it, so nothing could be walked up onto. `BOX_LEDGE_REACH` is now just over
  one radius; this applies to every walkable box, not only settlements.

## One town, one look

After the glade wall work in `construction/`: quiet faces, and let bevels and
joint shadow do the drawing.

- **Coursed masonry.** Town walls, gates, towers and keeps use `irregularity: 0.24`, houses 0.38. At the
  workshop default (0.45) every stone is turned, skewed and pushed out of its
  course, which across a street reads as blocks jostling.
- **Castle stone (2026-12-25).** Walls, gatehouses, towers and keeps are all laid by `buildWallCourses`; a round tower is
  the same wall bent round (`ring`), with stones of uneven length, split courses and broken joints. With `fitted`
  (`ProceduralWorkshopCourseRuns`) bed joints move to sills and crowns and end stones are cut to the arch, so nothing
  is taken out afterwards: whole blocks used to be deleted near a window, which left holes a metre deep. The core stands
  0.1 m behind a tower's stones and is dark in the joints. `ProceduralWorkshopStoneAgeing` ages each stone by the ruins' rules
  (`ruins/weathering.js`), scaled by the recipe's `weathering`: lost corners and faces, odd stones, dirt running down
  from the parapet, splash at the foot. Moss stays with its coat; `characterRule.js` gives defences more moss and grime than houses.
- **Hewn dressings (2026-12-25).** Corners, jambs, arches, lintels and sills of castles and of stone houses are planned
  by `ProceduralWorkshopDressings` and cut by `ProceduralWorkshopHewnStone`: big uneven blocks with worn corners, long
  and short by turns, brighter than their wall and of mixed beds. A stone never leaves its quad, and the quads keep out of
  the opening. A corner stone is one block for both walls, so the front and back walls lay them (`layQuoins`,
  `addCorners`). At detail 1 a dressing is a plain block. Stone doorways have no timber posts any more.
- **House dressings (2026-12-26).** A plastered house is `timber` (framed from corner to corner), `quoined` (stone corners,
  timber windows, shutters and gable) or `stone` (stone corners and openings, a stone course at every floor and a
  footing): the recipe's `dressing`, read through `village/HouseDressing.js`. Each settlement style lists its own in
  `dressings` (`SettlementProfile`) and `dressingFor` deals them out over the pooled variants, so every town mixes them
  and the pool does not grow: granite country leans to timber, limestone and sandstone country to stone, log-built towns
  have none. Stone corners must stand on something, so such a house rises straight, without jetties; taverns, smithies,
  warehouses and market halls hang over by design and stay timber. Changing `dressings` moves windows: run
  `npm run generate:settlement-doors` afterwards.
- **The core's set.** Where a town's rubble role is brick, its dressing also names a stone `core`: brick showed red in
  a castle's joints, and far towers, which are drawn as their core, were brick. A wall's far tier keeps its battlements.
- **Close-up sets.** Building surfaces and street setts are fetched at 1K
  without the painterly median (`CLOSE_UP` in `SettlementDressing`), so a
  wall a stride away shows pitting and grain instead of a smear; the stone
  keeps 75% of its contrast, and `SettlementGrade` strengthens photographed
  normals per family (`RELIEF`). Paving samples its set twice, turned and
  rescaled, blended by noise with a broad tone drift, so a square never shows
  the tile repeat (`SettlementPavingMaterial`). The patterned cobble set was
  dropped: its strips printed a grid across every square.
- **`SettlementGrade`.** Every building material is pulled toward one daylight
  per family, then weathered by `render/materials/townWeathering.js`, the same
  node the medieval kit's towns use: moss on sky-facing ledges and slates, rain
  runs down faces, and a damp foot over the bottom metre. Dressed stone keeps
  78% of its hue, render 72%, wood 65% and rubble 55% (`KIT_HUE` in
  `render/materials/townGrade.js`; the workshop's finishes are paint-box bright, its
  stone palettes lean teal), bare masonry's joint mortar is darkened below its
  stone, and vertex colours are folded into the graded colour: three applies
  them after `colorNode`, which would undo the grade.
- **Each house its own.** Moss, grime and wear are scaled per building from its seed, its wealth and
  the town's biomes ([character](../rendering/surface-coatings-2027-01-02.md#character-no-two-alike-stylizedsurfacecharacter)).
  `SettlementSite` puts them in `instanceBiomeLook.rgb`, one array for the near and far tiers. The
  skyline keeps the town's average.
- **Ground from the terrain (WSC PR 7).** A wall's foot meets its ground through
  the World Surface Context `foundation` contact profile
  (`render/materials/townGroundContact.js`): the band follows the terrain's
  height at the foot, so it runs with a slope, in a soil made from the terrain
  albedo there. Only vertices within 2.5 m of the ground line read the WSC. The
  paving's earth layer (lanes, gate approaches and the apron round every
  building) takes the same soil: dark earth in a meadow town, sand in a desert
  one, the terrain's own path earth on road tiles. `TOWN_GROUND` is only the
  fallback beyond the 128 m WSC window. Apron rims swell and draw in with
  plan-space noise rather than following the footprint at a ruled margin.
- **One grade everywhere.** The grade itself lives in
  `render/materials/townGrade.js` (`gradeTownMaterial`) and the leaded glass in
  `render/materials/townGlass.js` (`glazeWindowRecess`). `SettlementGrade` and
  `SettlementDusk` apply them per pooled instance; the workshop generators use
  them through `createGradedWorkshopMaterials`, with a fixed per-recipe seed, so
  a house looks the same while authored, when baked and placed, and in a town.
  Roof decks take the roof palette's mean through the material's
  `vertexColorFill` (`harmonizeVertexColors`), and the synthesised roof map is a
  muted multiplier: the old terracotta map squared the palette into flat orange.
- **Kit parity.** Both town renderers share one material language:
  - plaster dressings use `plaster-painted` and masonry-finished houses are
    walled in `stone-rubble` (the `rubble` role), the kit's own scans; one
    dressing paves with the kit's setts (`cobble-kit`);
  - `SettlementGrade` grades each family toward the kit's hue at its own
    brightness (`KIT_HUE`: warm grey stone, cream render, dark brown timber)
    and turns the workshop's brass fittings to forged iron;
  - window recesses are leaded glass (`SettlementDusk`): diamond quarries from
    the recess face's position (it has no UVs), each quarry its own piece of
    crown glass, glossy, faintly lit by day and warm at dusk;
  - wooden trim (shop signs) wears the town's timber set under aged paint, and
    awning canvas is stained and sun-bleached in the shader;
  - stone keeps half of its style's own hue (granite cool, sandstone warm) and
    terracotta roofs are tinted the kit's weathered orange clay;
  - ivy is woody stems with pointed leaves in mixed greens, not a sheet of
    same-coloured squares.
- **Night.** `settlementDusk` is 1 on a night look (`skyLooks.night`), since a
  moonlit preset keeps its "sun" high and the sky alone never read as dusk;
  windows burn with the same firelight (`#ff9a3d`) as the kit's glass.
- **Paving.** Squares are laid in `flag-monastery` (irregular old flags with
  deep joints) and some lanes in `cobble-old`; joints are darkened in the
  colour from each set's occlusion map, since three's AO map only touches
  ambient light and sunlit setts read as one flat sheet. Grime and the
  untiling sample are shared with the kit's cobbles (`treadPaving`).
- **Sky.** The configured day sky has fewer, larger, softer cumulus
  (`cloudScale` 6.5, `cloudSharpness` 0.24) over a hazier blue; cloud bodies
  are shaded from their own density, with no second noise sample (a sunward
  sample looked the same and cost 0.4 ms of a full-screen sky).
- **Ground bounce.** Inside a town the sky light's ground colour is drawn from
  the look's meadow green to trodden earth (`SettlementGroundBounce`, kit towns
  too). Green bounce turned every face out of the sun teal.
- **Soft ground edges.** Paving is cut by a world-fixed grain as well as by the
  surface's joints, so layers thin out into grass and into each other over a
  metre. Aprons carry no darkening of their own; the shade layer does that. Earth
  is blended over the terrain and thins out to nothing (`EARTH_RIM`), so it has no
  outline whatever the ground's colour.
- **Infill between timbers** is daub, whatever stone the ground floor is built of
  (`SettlementWallFinish`), unless the town builds in brick.
- **Moss on buildings** thins out in tufts like the trunks' (`gradedMossGrowth`).
  Stalls, carts, barrels and benches carry a quarter of a wall's (`HANDLED_KINDS`):
  they stand wholly inside the damp band moss climbs from the ground.
- **Dusk.** Lantern glass glows as bright as a window (`SettlementDusk`). Fountain and
  well water shares the window glass's material: a face lying flat is drawn as water,
  which never lights up (`townGlass`).

## Walls up close

- **Courses.** Walls and round towers lay courses of uneven height
  (`stackCourses`), about 0.34 m tall and 0.64 m long at settlement detail.
  Equal courses of the old 0.41 × 0.78 m read as a tiled texture. A wall length
  costs roughly 1.5× the stones in its near tier.
- **Round towers.** Flat stones are spaced on the centre line but seen on the
  outer face, so they are widened by `1 + depth / 2 / radius`. Sized for the
  centre line, every vertical joint opened into a dark slot.
- **Mortar.** `JOINT_DARKENING` is 0.92: baked crevice occlusion already darkens
  a recessed joint, and at 0.62 joints went near black on any face out of the
  sun, which turned a shaded wall charcoal.
- **Single stones** are cut by hand, by one rule after the House Lab's dressings: `src/editor/craft/CutStone.js`. Most corners
  are worn round by amounts of their own, about one in eight has lost a piece, and a stone only ever gets smaller than its
  place. It works on any eight corners, without three.js, so workers can use it. Halls and holds come to it through `cutStone`
  for everything of `masonry` or `carved`, and bridges, wall stairs, buttresses, doorsteps, altars, awning feet and the ring
  stones of grown workshops directly. Lamp plinths, troughs and copings of the workshop are the Lab's own hewn stones
  (`HouseKit.stone` of `ashlar` or `coping`)
- **Merlons** wear through `wornMerlon`: most a little short, one in seven broken
  down, each slightly out of true.
- **Repairs** feather course by course (`wallRepair`) and keep to the wall's own
  tone, so they read as newer stone rather than a rectangle.
- **The foot of a wall** carries three loose stones a length, stores every fifth
  length, and an apron 1.7× a house's (`planWallDressing`, `addApron`).

Measured on `settlement-approach` (burg 18, `--warmup 20 --duration 12 --settle`,
frozen copy, alternating runs, all settled): 35.7 and 33.2 FPS before, 35.4 and
36.1 after; p95 47.2 and 47.3 ms before, 46.8 and 47.2 after; hitches 100 and 108
before, 107 and 111 after. Frame rate and p95 are inside run-to-run spread; two
runs a side cannot rule out a small hitch increase.

Treat those figures with care: frames near 30 ms and FPS in the mid-30s are what
this route shows when `capture.focus` fails, so check it before comparing. One
pair with focus held on 2026-10-31, against the same code with the settlements
rolled back to before any gate work: 83.8 FPS, p95 15.5 ms, 5 hitches before;
77.9 FPS, p95 17.1 ms, 15 hitches (1.6%) after. That is inside the budgets, and
the whole of the gate, wall and approach dressing together, but one pair is not
enough to size the cost precisely.

## Doors and rooms

`scripts/generate-settlement-doors.mjs` measures where the workshop puts each
pooled house's main door, and how far the wall's stones stand proud there, into
`SettlementDoors.generated.js` (`npm run check:settlement-doors` fails if it is
stale). From that one table:

- the recipe names that door `openDoorId`, and the workshop builds it as a clear
  void with its frame, dressings and step but no leaf (`buildDoor`). It used to
  shrink the door with a component transform, which shrank the opening too and
  filled every doorway with stone;
- `SettlementInteriorGeometry` draws, as one mesh a town, an open doorway on the
  stone face (dark opening, frame, leaf standing open) and a room behind it;
- the collider's walls and doorway come from the same `houseShell`.

The shell's masonry is unbroken behind its door, so the doorway cannot be seen
through: from the street it is a shadowed opening, from inside a bright one.
The door table's `x` is in the footprint's frame, which is the mesh's −x once
placed (`scripts/generate-settlement-doors.mjs`). The same script also records
every pooled house's ground-floor windows (`SettlementWindows.generated.js`);
the planner hands them to the building as `windows`.

The same script grows, from just inside each door, the largest rectangle of
floor that no part of the house stands in (`room`), and finds the lowest face
of the house over it (`ceiling`) — by face, not vertex: an upper floor is one
slab whose corners all lie outside the room. The room the view draws and the
collider's walls are both that box, so a room fits inside its shell instead of
having the shell's stones standing in it or its upper floor hiding the beams.
A wall face whose corners all lie outside the room still pushes its side in
(`standClear`).

No two surfaces that look different may share a plane: the depth test cannot
order them, and they flicker as the eye moves. Leave 5 mm where the player sees
them from across a street, 1.5 mm inside a room. The doorstep, the leaf's
battens, the ash in the hearth and the bars of the windows each had one until
2027-01-01; `test/settlement-door-surfaces.test.js` looks for new ones at the
doors and the hearth.

### What a room is

A northern fantasy hall in small: firelit, timber and stone, dark in the
corners. Four modules under `view/interior/`, each with one job:

- `RoomPlan` (pure data, no three) decides what stands where by the building's
  trade — a stone hearth with its pot, firewood and a shield over the mantel in
  a dwelling, with bed, chest, table, rug, banner and stored goods; benches,
  counter, casks, antlers and a wheel of candles in a tavern; shelves and a
  counter in a shop; pews and an altar in a chapel; an anvil in a smithy — and
  lists the room's lights. Pieces too big to walk through carry a `solid` box,
  which `SettlementCollisionProvider` turns into colliders, and the strip
  inside the door is kept clear.
- `InteriorBuilder` gathers a town's rooms into one mesh per material and bakes
  each room's light into its vertices: `fire` (hearth, candles, sconces — warm,
  RGB) and `sky` (door and windows). Large faces are cut into 1.1 m cells so
  light falls off across them. Rooms get no real lights and no sun.
- `RoomFurnitureMesh` draws each piece; `SettlementInteriorGeometry` the shell
  round them: plank floor, joists under boards, and walls framed in timber
  (posts, rails, knee braces) over a stone base course.
- `InteriorMeshes` makes the materials. Wood, plaster and stone are the town's
  own surface sets under a vertex tint, unlit, multiplied by ambient + fire ×
  flicker + sky × day-or-night (`settlementDusk`), so a room is warmest and
  most itself after dark.

Things to keep when changing this:

- The footprint frame is a mirror image of settlement-local space. A face wound
  to look along its normal there is back-facing here; `InteriorBuilder` flips
  for it and a test checks every triangle. Getting this wrong does not look
  like a winding bug — the room vanishes and the shell's masonry shows instead.
- Keep light pools tight (`radius` in `RoomPlan.lightsOf`). With a long reach
  every wall is evenly lit and the room turns beige and flat.
- Flames are drawn at their own brightness (`glow`); keep them at or under 1 or
  they burn out to white under the scene's tone mapping.
- A chandelier hangs 0.95 m below the ceiling, so it is only planned at 2.85 m
  and over. Measured taverns are lower than that today and are lit by sconces.

## Loading without the long frames

New meshes are compiled before they are shown: `SettlementPrototypePool`
hands each to `renderer.compileAsync` (three at once), and only then reveals it,
two a frame. Worst frame while a town fills in: 60–94 ms in one measured run,
from 123–182 ms.

## Not done yet

- Rooms are flat-coloured boxes: furniture is unlit by its hearth, has no
  colliders, and the windows are painted light, not openings.
- Animals amble on the spot; they do not graze, flee or path.
- The skyline is unlit massing; from flat ground forest hides it.
