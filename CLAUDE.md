# Project guidance

@AGENTS.md

AGENTS.md holds the rules that always apply, the screenshots, labs and queues among them. Below are the rules of single areas.
Keep each of the two files under 200 lines: a rule here is short, and its guide explains it.

## Biomes

A biome is rows in tables, never a tile-id branch in a shader or view. To add or re-dress one, follow
[adding a biome](docs/guides/world/adding-a-biome-2026-12-31.md): its palette rules, the three plant layers, border
behaviour and streaming. `tests/biomeContract.test.js` enforces the checklist; a missing piece is fixed in the biome's rows,
and waived there only with a reason.

## Foliage lighting

Crown, proxy, impostor and understory lighting are tuned through live uniforms: lab multipliers
(`FoliageVisualParameters.js`) and a configured calibration (`foliageCalibrationParameters.js`,
`stylizedSurface.trees.foliageCalibration`) — see [foliage lighting](docs/guides/vegetation/foliage-lighting-2026-12-01.md)
for the pipeline, the root causes and which knob answers which complaint. Tune there, not with new per-material constants;
sweep changes with the vegetation lab. A key that changes baked impostor pixels (`canopy*`, `crownCoreGrade`, normal blends)
lands together with an impostor rebake.

## Ground plants

Ground plants, debris and shore life are culled one by one and drawn in the simplest baked version that looks the same — see
[ground detail drawing](docs/guides/vegetation/ground-detail-drawing-2027-01-01.md). After changing a code-made plant or
debris geometry run `npm run bake:detail-levels` and commit its two files, or that plant is drawn in full at every distance.

## Snow and moss coats

Snow and moss on rocks, towns and trunks are coats with their own albedo, normal and roughness, laid over the surface by its
existing coverage mask — see [surface coatings](docs/guides/rendering/surface-coatings-2027-01-01.md). Coverage stays with
each surface's masks; never add a second snow or moss coverage system, and never mix moss into a colour that the moss coat
also lays.

## Frame cost and pipelines

`qa:perf` needs the app already serving (`npm run dev`), and its hitch count tracks how much chunk streaming is still in
flight — always compare runs at the same `--warmup`, and prefer an A/B against the unmodified code over comparing to the
recorded baseline on a different machine.

Treat every `viewport*Texture` TSL node as a whole-scene, per-frame cost, never a per-pixel one. Sampling
`viewportDepthTexture` or `viewportOpaqueMipTexture` makes the renderer copy the colour buffer, copy the depth buffer and
build a mip chain for the entire frame. The cost is **binary and not avoidable by visibility**: measured, one such mesh
costs the same as forty, and setting `visible = false` or frustum-culling every one of them saves nothing. The only way out
is to not build those nodes into the material — keep them behind a build-time flag and compile a variant without them for
anything that does not need them (`docs/reports/performance/perf-investigation-2026-07-28.md`).

A pipeline a visible frame compiles synchronously is a precache miss; perf QA counts each by pass, family and reason — see
[pipeline precache](docs/guides/rendering/pipeline-precache-2027-01-01.md). Fix a miss through `StreamedDrawPreparation`,
not with startup warmup of every variant.

A baked terrain PVS was measured and rejected: terrain hides almost nothing inside the ranges where scatter is drawn — see
[precomputed visibility](docs/guides/rendering/precomputed-visibility-2026-12-02.md). Rerun its measurement command before
proposing PVS or occlusion work again.

## Walking view

Ground relief, the soft background, evening air (lamplight, mist) and trees that open before the player are
`config/walking-view.yaml`, each with a switch in the address — see [walking view](docs/guides/rendering/walking-view-2027-01-01.md). The walking frame is drawn by
`StylizedGodRaysPostProcess`: an effect added only to the post-processing graph never shows there.

## Player entry

Player mode, teleports and save restores hand control over only through `PlayerEntryTransition`, which waits on
`readWorldReadiness` — see [player entry](docs/guides/gameplay/player-entry-2026-12-18.md). A new way into the world goes
through the walk-mode change or `CameraCutCoordinator.cut`, never `playerController.setEnabled` directly, and a timeout is
never treated as ready.

## Spell VFX

Grimoire spells are procedural particles from one startup-baked atlas — see
[spell VFX](docs/guides/gameplay/spell-vfx-2027-01-01.md). Keep the particle path to one instanced draw, and do not add
scene lights for effects: even one dimmed point light measurably slows every lit material. Effect lights stay virtual
(shader uniforms plus ground light pools) unless a task explicitly measures otherwise; the terrain and meadow see the
brightest one through the `spellWorldLight` uniforms. Spells mark the meadow through its spell map (`markGround`), and a
held mark or press is refreshed every 0.1–0.25 s, never stamped every frame.

## Asset startup

Only the trees and the shared scene may block the first frame. Every other authored variant streams in per biome through
`StylizedVariantResidency`, one install per frame — see
[asset startup and variant residency](docs/guides/assets/asset-startup-and-variant-residency-2026-12-31.md). Do not add an
authored GLB to a `Promise.all` in `bootstrapLayers`; register it as a residency layer instead, and give it `tileIds` so it
can be withheld from worlds that lack its biomes.

When a scatter view installs prototypes, it must append rather than rebuild, and bump its `prototypeRevision` — the
resident-window update key is otherwise blind to the prototype set and a variant arriving under a stationary camera would
never be drawn.

## Workshop art direction

Buildings must read as constructed stonework, not noise-displaced boxes
(`docs/plans/procedural-medieval-construction/04-masonry-and-stone-generation-2026-09-27.md` §19). Two consequences when
touching workshop generation:

- Per-unit shaping goes through `stoneJitter`; it stays inside the course band the packer assigned, and structural dressings
  (voussoirs, quoins, ashlar, coping) are scaled down rather than shaped like field masonry.
- Readability comes from bevel lighting plus baked per-vertex crevice occlusion, not from outlines (`05-…md` §13). If a
  material declares `vertexColors`, every geometry merged into it must carry the attribute — use `harmonizeVertexColors`.

The world renderer and the workshop preview must agree on tone mapping and exposure, or a baked asset will not look the way
it did while authoring.

## Workshop city kits

Each Drusniel realm has a city catalog of starting designs: style grammar, material palette, blueprint kit and landmarks.
See [workshop city kits](docs/guides/workshop/workshop-city-kits-2027-01-01.md). Add a building type as a blueprint every
realm can use, and give a realm its look through its palette and style, never through realm branches in code.

## Settlements

Towns are drawn by `SettlementView` from derived plans — see
[settlement rendering](docs/guides/settlements/settlement-rendering-2027-01-01.md). Surface textures are per-settlement
dressings loaded on approach through `SettlementSurfaceLibrary`; do not load them at startup, and keep tintable sets
(plaster, stone, roof, timber) neutral, because the workshop's vertex colours already carry the hue. Generated sets are
baked in GPU memory from Procedural Texture Lab surface presets (`surface` rows in `SettlementDressing.js`), at the preset's
own metres, by small asynchronously compiled passes; add only presets that generate in seconds.

Residents are the World Simulator's named people wherever its export in `public/world-sim/` covers a town, in its streets
and in its city below, loaded on approach — see
[world-sim residents](docs/guides/gameplay/world-sim-residents-2027-01-01.md). They keep the simulator's person ids; towns
the export does not cover keep cosmetic residents.

## Grown buildings

Elenoria's homes and workshops are grown, not built — see
[grown buildings](docs/guides/settlements/grown-buildings-2026-12-17.md). Each has one form that gives both its mesh and its
solids; change the form, never one of the two. They stand only in the towns named by `trial` in `config/region-peoples.yaml`
until their native look is accepted. Ruins and towers above underground regions are formed the same way (`FormedKinds`);
`outposts` in that file says how many and how far from everything.

## Wear

Nothing new is drawn clean and regular: give it uneven edges, chips or dents, stains and some variation in tone, made by
code from its seed. Location props go through `worn` (`src/editor/locations/gen/wear.js`), carved faces through `faceWear`,
and built stone in towns through `ruins/weathering.js`. A block
of stone is never a plain box: every builder cuts it by `src/editor/craft/CutStone.js`. Wear only changes looks: solids, doors and walkways stay where the
form puts them, and moss and snow stay with their coats.

## Placement

What may stand where is a rule asked at placement, never an offset tuned by eye or a clean-up after — see
[placement rules](docs/guides/settlements/placement-rules-2026-12-31.md). Towns ask `SettlementOccupancy`, cavern cities
`CavernFloor`, and trees, bushes, rocks and undergrowth the one keep-clear field (`createPathClearanceField`). Give a new
kind of thing to the rule that covers it, and run `npm run audit:placement` after changing any of them.

Bushes and vines against walls follow the spawn rules of `config/town-planting.yaml`, by building kind and biome and never
by place — see [plants against walls](docs/guides/settlements/town-plants-2026-12-31.md).

## Doors and windows

Anything that generates a wall asks `FaceLedger` where its doors and windows may be, and a building gives its openings to
`SettlementOccupancy.opens` before it takes a plot — see
[opening rules](docs/guides/settlements/opening-rules-2026-12-17.md). The numbers are `config/opening-rules.yaml`. Put what
a wall carries down first and let windows ask after; never nudge one by hand.

## Peoples and regions

Who lives where is data: `config/region-peoples.yaml` gives each lore realm its setting (surface, canopy or underground) and
the races of its towns in percent — see [region peoples](docs/guides/world/region-peoples-2026-12-30.md). The World
Simulator reads it. Change the shares there, never in code, and do not treat Elenoria (elven) or Umbra'kor (underground) as
surface towns of ordinary houses when adding art.

A region whose `setting` is `underground` shows only its `gate` landmark in each town, set in rock (`SettlementGatePost`).
An underground town's city is planned, not authored: the World Simulator's `public/world-sim/underground-towns.json` decides
what it holds and the town's seed how it is arranged (`src/editor/locations/generators/cavern/`). Its faction decides how it
looks: a row of `settlementEntrances.<realm>.factions` in `config/instanced-locations.yaml`, whose archetype names the
carving, glow and gate landmark — see [carved city](docs/plans/settlements/umbrakor-carved-city-2026-12-17.md). Homes there
are cut from rock, never built; write glowing props in the reference colours so that `GlowTone` can turn them into the
faction's, and keep webs and violet to the web faction.

## Skylit holds

Stonehold's dwarven towns keep a hold in the mountain, open to the sky — see
[skylit holds](docs/guides/settlements/skylit-holds-2026-12-17.md). They share Umbra'kor's carving code (`cavern/carved/`),
so a change there is checked for both peoples. A clan is a row of `settlementEntrances.stonehold.factions` and its
archetype; a room's contents are rows in `roomPlan.js`.

## Talking to townspeople

A player's setting, off at first, has a language model in the browser speak for the simulator's people — see
[talking to townspeople](docs/guides/gameplay/townsperson-talk-2026-12-31.md). It only talks: its words never reach the
simulator, a save or a command. It is told only the fields `personFacts` names, never a whole record, which can hold
secrets. Nothing of it loads before the player agrees, and closing the panel frees it. The talk itself, its model, prompt
and words are the Population Simulator's (`/talk` and `/talk-worker` of that library): change them there and move the pin.

## Asset registry

Every GLB has a record in `assets/asset-registry.json` — source, author, licence, triangles, textures, style, biomes and
usage — built from `config/asset-provenance.yaml` (see [asset registry](docs/guides/assets/asset-registry-2026-12-20.md)).
After adding, rebuilding or removing a GLB run `npm run assets:registry`. A GLB enters git only through
`npm run assets:stage`, never `git add -f` by hand; give a new source a rule rather than committing it unverified.
