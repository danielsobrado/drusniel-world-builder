# Project guidance

## Branches

Work only in `main`: commit there and push `main`. Do not create feature
branches or worktrees, and do not leave work on one — several sessions share
this checkout, and work parked on a side branch has ended up diverging from
`main` and needing hand-merged conflicts. Pull before starting, and commit
in-progress work rather than leaving it uncommitted for the next session.

## Tests

Prefer the fast subset unless the full suite is necessary: the suite is
~1,400 files, each booting the engine in its own process, so a full run
takes minutes. `npm run test:fast` runs everything except the profiled
slow tail (`scripts/slow-tests.json` — full-scale settlement, interior
and biome generation). Recommended:

- `npm run test:fast` — the default while iterating, and for changes
  confined to one area (plus that area's own test files, run directly).
- `npm test` (full) — before pushing changes to shared/core code
  (streaming, residency, terrain generation, config loading, startup),
  anything touching the excluded slow areas, renames/refactors that move
  identifiers across the codebase, and whenever the fast subset or a
  targeted file fails in a way that suggests wider breakage.

See AGENTS.md for the test-directory conventions.

## Documents

Documents are filed by purpose, then by area, as the [documentation index](docs/README.md) describes: `guides` for how
something works now, `plans`, `reports` for dated work, `queue` for runs that wait, and `qa` for evidence only.
Put nothing else directly in `docs/`, except the status page.

The [project status](docs/status.md) page is the only place that tracks what is implemented, enabled, pending or to do. Read it
before starting work, and update its row in the same commit when you finish, start, switch or drop something. Remove a plan or
report that is finished or replaced once nothing relies on it.

A document's file name ends with the date it was last updated, as
`name-YYYY-MM-DD.md`, so a reader can tell at a glance whether it may be
outdated. When you change a document, rename it to the current date
(`git mv`) and update every link to it, in code and configuration too.
The index lists the few kinds that carry no date.

## Azgaar terrain compatibility

Azgaar is the canonical terrain format. Keep its 13 standard biome IDs as the
engine's terrain IDs `0–12`, in Azgaar order, without collapsing them into
generic terrain groups. Persist non-standard biome definitions with the world
and allocate their terrain IDs deterministically from `32–254`.

Backward compatibility with the former plains/forest/desert/swamp/snow tile-ID
scheme is not required. Do not add legacy remapping or migration code unless a
future task explicitly asks for it.

## Biomes

A biome is rows in tables, never a tile-id branch in a shader or view. To add or
re-dress one, follow [adding a biome](docs/guides/world/adding-a-biome-2026-12-31.md): its palette rules,
the three plant layers, border behaviour and streaming. `tests/biomeContract.test.js`
enforces the checklist; a missing piece is fixed in the biome's rows, and waived
there only with a reason.

## Foliage lighting

Crown, proxy, impostor and understory lighting are tuned through live uniforms:
lab multipliers (`FoliageVisualParameters.js`) and a configured calibration
(`foliageCalibrationParameters.js`, `stylizedSurface.trees.foliageCalibration`) —
see [foliage lighting](docs/guides/vegetation/foliage-lighting-2026-12-01.md) for the pipeline, the
root causes and which knob answers which complaint. Tune there, not with new
per-material constants; sweep changes with the vegetation lab. A key that changes
baked impostor pixels (`canopy*`, `crownCoreGrade`, normal blends) lands
together with an impostor rebake.

## Ground plants

Ground plants, debris and shore life are culled one by one and drawn in the simplest baked version that looks the same — see
[ground detail drawing](docs/guides/vegetation/ground-detail-drawing-2026-12-25.md). After changing a code-made plant or debris geometry run
`npm run bake:detail-levels` and commit its two files, or that plant is drawn in full at every distance.

## Snow and moss coats

Snow and moss on rocks, towns and trunks are coats with their own albedo,
normal and roughness, laid over the surface by its existing coverage mask — see
[surface coatings](docs/guides/rendering/surface-coatings-2026-12-23.md). Coverage stays with each surface's
masks; never add a second snow or moss coverage system, and never mix moss into
a colour that the moss coat also lays.

## QA and performance

Before changing terrain generation, chunk streaming, rendering, or residency
behavior, read and follow the [player movement performance QA guide](docs/guides/qa/perf-qa-2026-12-22.md).
Use its deterministic harness to compare streaming-sensitive changes.

 `qa:perf` needs the app already serving (`npm run dev`), and its
hitch count tracks how much chunk streaming is still in flight — always compare
runs at the same `--warmup`, and prefer an A/B against the unmodified code over
comparing to the recorded baseline on a different machine.

Before starting any QA run, check for and kill stalled or leftover QA servers
(`serve-world-visual-snapshot.mjs`, idle `vite`/`npm run dev` servers on QA
ports such as `5173`/`5174`/`5270–5279`) and orphaned Playwright browser
processes (`playwright_chromiumdev_profile-*`) without touching the user's own
browser windows. Always stop every dev or snapshot server you start when a QA
run finishes, fails, times out, or is interrupted, and verify no QA servers or
ports remain open afterwards.

For visual look clearances of individual features/arms, capture only the 4 most
important poses (e.g. `core-deciduous-off-12`, `core-rainforest-off-12`,
`edge-deciduous-grassland-off-12`, `core-taiga-snow-12`) instead of all 24.
Reserve the full 24-pose matrix for major milestones (e.g. combined `all` / V10
release gates).

Treat every `viewport*Texture` TSL node as a whole-scene, per-frame cost, never a
per-pixel one. Sampling `viewportDepthTexture` or `viewportOpaqueMipTexture` makes
the renderer copy the colour buffer, copy the depth buffer and build a mip chain
for the entire frame. The cost is **binary and not avoidable by visibility**:
measured, one such mesh costs the same as forty, and setting `visible = false` or
frustum-culling every one of them saves nothing. The only way out is to not build
those nodes into the material — keep them behind a build-time flag and compile a
variant without them for anything that does not need them
(`docs/reports/performance/perf-investigation-2026-07-28.md`).

A pipeline a visible frame compiles synchronously is a precache miss; perf QA
counts each by pass, family and reason — see
[pipeline precache](docs/guides/rendering/pipeline-precache-2026-12-25.md). Fix a miss through
`StreamedDrawPreparation`, not with startup warmup of every variant.

A baked terrain PVS was measured and rejected: terrain hides almost nothing
inside the ranges where scatter is drawn — see
[precomputed visibility](docs/guides/rendering/precomputed-visibility-2026-12-02.md).
Rerun its measurement command before proposing PVS or occlusion work again.

## Long runs wait in the queue

Timed runs, anything that opens test windows, and long headless captures do not
run while the user is at the PC. Add them to the
[long-run queue](docs/queue/long-run-queue-2027-01-01.md) with the command, server,
SHA, preconditions and what to check afterwards, and carry on with the rest of
the task. Run the queue only when the user says in chat that the PC is free
(night or away), only the items they cover, after checking its preconditions.
Afterwards record each result there, rename the file to the new date and update
this link.

## Shared GPU environmental optimization

Follow the [phased environmental GPU plan](docs/plans/rendering/shared-gpu-environment-optimization-2026-12-13.md)
and [native acceptance TODO](docs/queue/shared-gpu-environment-acceptance-todo-2026-12-25.md)
when working on vegetation, weather, snow, sand, particles or shared GPU preparation.
Use existing owners. Since 2026-12-19 the user wants every candidate on in `main`
ahead of its native acceptance; the runs decide whether one stays on. Keep off only what a
measurement found costly or wrong (listed at the top of `config/render-enhancements.yaml`).
Run headed/long tests only with explicit user approval under the existing queue rules.
The [ordered environmental acceptance queue](docs/queue/shared-gpu-environment-run-queue-2026-12-18.md)
is the dedicated supplement to the general long-run queue; use
`npm run qa:environment:cpu` for the focused non-browser preflight.
The [tranche 12 P0 report](docs/reports/critical-path/critical-path-review-tranche-12-p0-2026-12-14.md)
records the pending native acceptance for particle orientation, settlement
materials/animation, shared atmospheric motion and resource lifecycle.

## Pending ocean GPU acceptance

The [ocean GPU acceptance TODO](docs/queue/ocean-gpu-acceptance-todo-2026-12-25.md)
is the dedicated queue for outstanding water/FFT hardware work. Before further
ocean optimization or enabling experimental flags, read it and check which
gates have actually passed. When the user explicitly confirms the GPU/PC is
available for these runs, execute the pending gates in order, following the
[long-run queue preconditions](docs/queue/long-run-queue-2027-01-01.md). Do not start
headed tests or long captures without that permission. Record the tested SHA,
adapter, commands, results, evidence paths and remaining blockers in the TODO;
update its date and links after editing. CPU tests, theoretical operation counts
and software WebGPU are not native GPU acceptance. Candidates are on by default
(user decision 2026-12-19); a failed gate turns its candidate off until fixed. No GitHub Actions.

## Walking view

Ground relief, the soft background and trees that open before the player are `config/walking-view.yaml`, each with a switch in
the address — see [walking view](docs/guides/rendering/walking-view-2026-12-31.md). The walking frame is drawn by
`StylizedGodRaysPostProcess`: an effect added only to the post-processing graph never shows there.

## Player entry

Player mode, teleports and save restores hand control over only through
`PlayerEntryTransition`, which waits on `readWorldReadiness` — see
[player entry](docs/guides/gameplay/player-entry-2026-12-18.md). A new way into the world goes through
the walk-mode change or `CameraCutCoordinator.cut`, never `playerController.setEnabled`
directly, and a timeout is never treated as ready.

## Spell VFX

Grimoire spells are procedural particles from one startup-baked atlas — see
[spell VFX](docs/guides/gameplay/spell-vfx-2026-11-03.md). Keep the particle path to one instanced draw,
and do not add scene lights for effects: even one dimmed point light measurably
slows every lit material. Effect lights stay virtual (shader uniforms plus
ground light pools) unless a task explicitly measures otherwise; the terrain and
meadow see the brightest one through the `spellWorldLight` uniforms. Spells mark
the meadow through its spell map (`markGround`), and a held mark or press is
refreshed every 0.1–0.25 s, never stamped every frame.

## Asset startup

Only the trees and the shared scene may block the first frame.
Every other authored variant streams in per biome through
`StylizedVariantResidency`, one install per frame — see
[asset startup and variant residency](docs/guides/assets/asset-startup-and-variant-residency-2026-12-31.md).
Do not add an authored GLB to a `Promise.all` in `bootstrapLayers`; register it
as a residency layer instead, and give it `tileIds` so it can be withheld from
worlds that lack its biomes.

When a scatter view installs prototypes, it must append rather than rebuild, and
bump its `prototypeRevision` — the resident-window update key is otherwise blind
to the prototype set and a variant arriving under a stationary camera would never
be drawn.

## Workshop art direction

Buildings must read as constructed stonework, not noise-displaced boxes
(`docs/plans/procedural-medieval-construction/04-masonry-and-stone-generation-2026-09-27.md`
§19). Two consequences when touching workshop generation:

- Per-unit shaping goes through `stoneJitter`; it stays inside the course band the
  packer assigned, and structural dressings (voussoirs, quoins, ashlar, coping)
  are scaled down rather than shaped like field masonry.
- Readability comes from bevel lighting plus baked per-vertex crevice occlusion,
  not from outlines (`05-…md` §13). If a material declares `vertexColors`, every
  geometry merged into it must carry the attribute — use `harmonizeVertexColors`.

The world renderer and the workshop preview must agree on tone mapping and
exposure, or a baked asset will not look the way it did while authoring.

Code Files are not too big unless really necessary and are always SOLID, refactor if needed

## Workshop city kits

Each Drusniel realm has a city catalog of starting designs: style grammar, material palette,
blueprint kit and landmarks. See [workshop city kits](docs/guides/workshop/workshop-city-kits-2026-11-15.md). Add a building
type as a blueprint every realm can use, and give a realm its look through its palette and
style, never through realm branches in code.

## Settlements

Towns are drawn by `SettlementView` from derived plans — see
[settlement rendering](docs/guides/settlements/settlement-rendering-2027-01-01.md). Surface textures are
per-settlement dressings loaded on approach through `SettlementSurfaceLibrary`;
do not load them at startup, and keep tintable sets (plaster, stone, roof,
timber) neutral, because the workshop's vertex colours already carry the hue.
Generated sets are baked in GPU memory from Procedural Texture Lab surface presets
(`surface` rows in `SettlementDressing.js`), at the preset's own metres, by small
asynchronously compiled passes; add only presets that generate in seconds.

Residents are the World Simulator's named people wherever its export in
`public/world-sim/` covers a town, in its streets and in its city below, loaded on approach — see
[world-sim residents](docs/guides/gameplay/world-sim-residents-2026-12-31.md). They keep the
simulator's person ids; towns the export does not cover keep cosmetic residents.

## Grown buildings

Elenoria's homes and workshops are grown, not built — see [grown buildings](docs/guides/settlements/grown-buildings-2026-12-17.md). Each has
one form that gives both its mesh and its solids; change the form, never one of the two. They stand only in the towns
named by `trial` in `config/region-peoples.yaml` until their native look is accepted. Ruins and towers above underground
regions are formed the same way (`FormedKinds`); `outposts` in that file says how many and how far from everything.

## Wear

Nothing new is drawn clean and regular: give it uneven edges, chips or dents, stains and some variation in tone, made by
code from its seed. Location props go through `worn` (`src/editor/locations/gen/wear.js`), carved faces through
`faceWear`, and built stone in towns through `ruins/weathering.js`. Wear only changes looks: solids, doors and walkways
stay where the form puts them, and moss and snow stay with their coats.

## Placement

What may stand where is a rule asked at placement, never an offset tuned by eye or a clean-up after — see
[placement rules](docs/guides/settlements/placement-rules-2026-12-31.md). Towns ask `SettlementOccupancy`, cavern cities `CavernFloor`,
and trees, bushes, rocks and undergrowth the one keep-clear field (`createPathClearanceField`). Give a new kind of
thing to the rule that covers it, and run `npm run audit:placement` after changing any of them.

Bushes and vines against walls follow the spawn rules of `config/town-planting.yaml`, by building kind and biome and never by
place — see [plants against walls](docs/guides/settlements/town-plants-2026-12-31.md).

## Doors and windows

Anything that generates a wall asks `FaceLedger` where its doors and windows may be, and a building gives its openings to
`SettlementOccupancy.opens` before it takes a plot — see [opening rules](docs/guides/settlements/opening-rules-2026-12-17.md). The numbers
are `config/opening-rules.yaml`. Put what a wall carries down first and let windows ask after; never nudge one by hand.

## Peoples and regions

Who lives where is data: `config/region-peoples.yaml` gives each lore realm its setting
(surface, canopy or underground) and the races of its towns in percent — see
[region peoples](docs/guides/world/region-peoples-2026-12-30.md). The World Simulator reads it. Change the
shares there, never in code, and do not treat Elenoria (elven) or Umbra'kor (underground) as
surface towns of ordinary houses when adding art.

A region whose `setting` is `underground` shows only its `gate` landmark in each town, set in rock
(`SettlementGatePost`). An underground town's city is planned, not authored: the World Simulator's `public/world-sim/underground-towns.json`
decides what it holds and the town's seed how it is arranged (`src/editor/locations/generators/cavern/`).
Its faction decides how it looks: a row of `settlementEntrances.<realm>.factions` in `config/instanced-locations.yaml`,
whose archetype names the carving, glow and gate landmark — see [carved city](docs/plans/settlements/umbrakor-carved-city-2026-12-17.md).
Homes there are cut from rock, never built; write glowing props in the reference colours so that `GlowTone` can turn
them into the faction's, and keep webs and violet to the web faction.

## Skylit holds

Stonehold's dwarven towns keep a hold in the mountain, open to the sky — see [skylit holds](docs/guides/settlements/skylit-holds-2026-12-17.md).
They share Umbra'kor's carving code (`cavern/carved/`), so a change there is checked for both peoples. A clan is a row of
`settlementEntrances.stonehold.factions` and its archetype; a room's contents are rows in `roomPlan.js`.

## People, animals and bandits

People without a model are stand-ins built from `config/mock-people.yaml` — see [stand-in people](docs/guides/gameplay/mock-people-2026-12-31.md).
Towns named in `libraryPeople` (`config/exploration.yaml`), bandits (`fighters`) and the people of holds and cities below (`places`) try the NPC library in their place — see [library people](docs/guides/gameplay/library-people-2026-12-31.md).
Animals, dens and bandit camps are data too: `config/wildlife.yaml` and `lairs` in `config/region-peoples.yaml` — see
[wildlife, dens and bandit camps](docs/guides/gameplay/wildlife-and-bandits-2026-12-31.md). Both are drawn by `Crowd`, one draw call to a look: add a race,
trade or animal as a row, never as a mesh or mixer of its own. Where the simulator names a town's
outlaws they keep its camp (`banditBand`), and the slain stay dead through `SlainPeople`.

## Combat

Who hurts whom, and how hard, is `config/combat.yaml` — see [combat and difficulty](docs/guides/gameplay/combat-2026-12-30.md). All harm goes through
`Combat`, which applies the player's difficulty: never take life from the player or a creature elsewhere.
What follows a killing depends on who saw it and what the spell left (`evidence`, `trace`); the simulator decides it, never the game. A new spell needs a
row there with the times of its effect, and a new animal its `life` (and `bite`, if fierce) in `config/wildlife.yaml`.

## Sleep and the World Simulator

The World Simulator moves on only while the player sleeps, in a scenario of the game's own — see
[sleep and the World Simulator](docs/guides/gameplay/sleep-and-simulation-2026-12-31.md). The game must work without it. Never step or change any other
scenario from the game, and go through `WorldSimulatorClient`. Before each night it tells whom the player has slain (`SlainPeople`) and met
(`ResidentMemory`).
Its rules are the Population Simulator's, in that library's repository: change them there, move the pin and run `npm run export:world-sim`.
The rules of the Python one in `world-simulator/` are frozen since 2026-12-30; it stays for narration, its workbench and old scenarios.

## Talking to townspeople

A player's setting, off at first, has a language model in the browser speak for the simulator's people — see
[talking to townspeople](docs/guides/gameplay/townsperson-talk-2026-12-31.md). It only talks: its words never reach the simulator, a save or a
command. It is told only the fields `personFacts` names, never a whole record, which can hold secrets. Nothing of it loads before
the player agrees, and closing the panel frees it. The talk itself, its
model, prompt and words are the Population Simulator's (`/talk` and `/talk-worker` of that library): change them there and move the pin.

## Asset registry

Every GLB has a record in `assets/asset-registry.json` — source, author, licence, triangles, textures, style,
biomes and usage — built from `config/asset-provenance.yaml` (see [asset registry](docs/guides/assets/asset-registry-2026-12-20.md)).
After adding, rebuilding or removing a GLB run `npm run assets:registry`. A GLB enters git only through
`npm run assets:stage`, never `git add -f` by hand; give a new source a rule rather than committing it unverified.

## Noise textures

A CC0 library of tileable noise textures for shaders and VFX lives in
`assets/source-library/noise/` (see its README: cracks, voronoi, streak, vein,
perlin, turbulence and more, 512 px). Prefer sampling one of these over stacking
procedural noise evaluations in a fragment shader. They are source material:
convert the ones you use into `public/assets/textures/`, packing greyscale
noises into RGB channels, and load them on demand, never at startup.

## Task-specific agent skills

See the [skill catalog](.agents/README.md). Read the narrowest matching canonical `.agents/skills/<name>/SKILL.md` before work; Claude discovers adapters in `.claude/skills/`. Prefer project-specific skills for architecture and relevant upstream adaptations for techniques. Current code, repository rules and QA guides override examples. Skills do not authorize extra dependencies, features, GitHub Actions or long GPU runs. Maintain one canonical copy.
