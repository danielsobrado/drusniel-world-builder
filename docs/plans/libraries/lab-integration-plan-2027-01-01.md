# Integrating the Drusniel labs into the world builder

Overview of the programme that brings six lab repositories into the world builder. First written 30 Dec 2026 from shallow
clones; reviewed again the same day against full history, with the pure generators and the simulator actually run.
Status of the work belongs in [status.md](../../status.md), not here.

| Read this | For |
|---|---|
| This page | Summary, architecture, contract in short, PR table, order, risks, decisions |
| [Shared plumbing and contract](lab-integration-plumbing-2026-12-31.md) | PRs 1, 2, 23, 26: pins, `src/labs/`, work queue, cache, budgets, packages |
| [Stones](lab-integration-stones-2026-12-31.md) | PRs 5, 6, 17 |
| [Textures](lab-integration-textures-2026-12-30.md) | PRs 3, 4, 18, 28 |
| [NPCs](lab-integration-npcs-2027-01-01.md) | PRs 7, 8, 22 |
| [Houses](lab-integration-houses-2027-01-01.md) | PRs 9 to 13, 24, 27 |
| [Population Simulator](lab-integration-population-simulator-2026-12-30.md) | PRs 14, 15, 16, 25 |
| [Valleys](lab-integration-valleys-2026-12-30.md) | PRs 19, 20, 21 |
| [House styles and faster towns](lab-integration-house-styles-and-towns-2026-12-31.md) | PRs 23, 24 and 28 in detail, and 29 to 31. Governs town recipes and caching |
| [Visual cohesion](lab-integration-visual-cohesion-2026-12-31.md) | PRs 32–40. What crosses the lab boundary, where to integrate it and which looks to compare |
| [Visual gauntlet and blind critic prompts](lab-integration-visual-gauntlet-2026-12-30.md) | Control scenes, native timing, independent votes and promotion rules |

**How to read it.** `houses:src/library/index.ts` is a path in the House Lab's repository; the prefixes are `stones:`,
`textures:`, `npcs:`, `houses:`, `simulator:` and `valleys:`. A path without a prefix is in this repository. *(new)* marks
a file that does not exist yet. **Unverified** marks a statement nobody has checked. "Measured here" means Node 22 in a
cloud container on 30 Dec 2026, one thread, no GPU: good for ratios, not for frame budgets. "To measure" means there is no number yet.

**A "PR" here is a landing unit.** `CLAUDE.md` asks for all work on `main`, without feature branches, worktrees or GitHub
Actions. So each world builder PR is a short series of commits on `main`, with its switch, its checks run locally and its
status row in the same commit. Lab repositories may use real pull requests.

## Summary

**Use the current game as the control.** All six packages are pinned. Town houses already come from Houses, the
simulator runs locally and six Valleys tree variants are baked for deciduous forest. The renderer still decides how
a tile catches the light or how a crown meets the sky. Passing the generator checks alone cannot establish that
the Lab's finish survived. See [status](../../status.md) for outstanding native checks.

**Next visual decision.** Offer Realistic and Drusniel on the same buildings. Start with one street seen from a
meadow, then walk through a door at dusk. Compare grass, crown shape and focus separately across regions.
Only promote a common change when the [gauntlet](lab-integration-visual-gauntlet-2026-12-30.md) finds a visual win and a repeatable
performance gain. A cost-neutral artistic preference can remain selectable. Keep the existing visual fallback
independent of the old generator, which PR 13 removes.

The sections on the initial audit, delivery options and original waves below explain the first 28 units. For later
decisions use [house styles and faster towns](lab-integration-house-styles-and-towns-2026-12-31.md) and
[visual cohesion](lab-integration-visual-cohesion-2026-12-31.md). The main rules carry through.

1. Let labs generate data. Use our workers or bake offline, as the Valleys tree pipeline does.
2. Keep one derived cache and one owner for materials, weather, light, streaming and visibility.
3. Preserve the game's regional dressings, placements, semantic openings and saved recipes.
4. Measure the cost in a moving, fully populated game scene. Keep visual votes blind to timings.

## Most important corrections from the initial audit

| The first plan said | The code says | Changes |
|---|---|---|
| A fresh machine without SSH keys fails to install; switch the lock to HTTPS | npm tries HTTPS first and writes `git+ssh` into the lock by design (read in npm 10's own `pacote`) | PR 1 drops this step |
| Cache `node_modules` in CI | There is no CI here, by rule | PRs 1, 26: aim at install time on a developer's PC |
| Bumping Stones may change shapes and saved placements | All 23 settlement stones are bit for bit the same at `94a51a3` and at `696a4f0`, 411 commits later | PR 6 needs no save decision |
| Move stone generation to `./worker`, which holds `RockBuilder` | `RockBuilder` builds rock scenes from another kind of recipe and is only in `./three`; `generateStone` has no worker | PR 6 generates stones in our own settlement worker |
| Textures bump may shift the look | The eight surface presets used in towns keep seed, size and values; only `ground-gravel` runs on changed kernel code | PR 4 compares one preset, not eight |
| Use `./layers` for moss, lichen, damp and snow | `CLAUDE.md` forbids a second snow or moss system | PR 18 shrinks to dirt, streaks, soot, wear, rust and litter |
| NPCs need a builder factory and an exported key | `createNpcBuilder` and `shapeKey` are already exported | PR 7 is small |
| Swap our `recipeOf()` for `recipeOfResident` | The library's version sets age and wealth and picks trades by its own rule: other looks, and bodies no longer shared | PRs 7 and 8 add options first |
| Bring 14 wall changes and 87 workshop changes back | Ten of the 14 are generated headers, one is an adaptation, three are fixes. The 87 would be deleted by PR 13 | PR 9 is three files |
| The library lacks only editor layers | It also lacks `HouseDressing.js`, `HouseStoneTrim.js`, `ProceduralWorkshopDressings.js` and `ProceduralWorkshopHewnStone.js`, and drops the recipe's `dressing` field without a word | New PR 24 |
| The simulator library has no meetings, outlaws or feed | Its `Simulation` has `meet()` and `outlaws({ slain, evidence })`, and `step()` returns the events; only the worker host hides them | PR 14 is small |
| All four mesh labs ship `./presets` | Valleys exports only `.`, `./three` and `./worker` | Contract |
| Add NPCs to the notices | `THIRD_PARTY_NOTICES.md` lists them already | PR 1 |
| One ground sampler function for every build | A function cannot be posted to a worker | Contract: sampled to a grid first |
| Retire EZ-Tree after QA | "Upstream is not imported by the production renderer" (its plan) | PR 21 is redefined |
| Six labs are MIT or Apache-2.0 | All six are CC BY-NC-ND 4.0 since 30 Dec 2026. The commits pinned today are older and keep MIT (Stones, NPCs) and Apache-2.0 (Textures) | Change a notice when its pin moves |

## Which repositories this covers

Integration snapshot at World Builder `3c03e95`. [package.json](../../../package.json) holds the full revisions.
Re-read the pins at capture time. A change on a Lab's main branch does not enter the game by itself.

| Repository | Package | Pin | Use in this snapshot |
|---|---|---|---|
| drusniel-procedural-stones | `@drusniel/procedural-stone` | `459848e` | Settlement stones and outcrops |
| drusniel-procedural-textures | `procedural-texture-lab` | `44fbb2b` | Shipped town surfaces and procedural recipes |
| drusniel-npcs | `@drusniel/procedural-npc` | `cd8af1a` | Everybody |
| drusniel-procedural-houses | `@drusniel/procedural-house` | `d621c03` | Town houses and drawn walls |
| drusniel-population-simulator | `@drusniel/population-simulator` | `19d9bdd` | Local sleep simulation, talking to townspeople |
| drusniel-procedural-valleys | `@drusniel/procedural-valleys` | `d13698f` | Build-time tree generation |

Left out, from the first review and not opened again (**unverified**): `procedural-stone-lab-private` and
`procedural-texture-lab-private` (older snapshots, see [decision 5](#5-the-two-private-predecessor-repositories)),
`image-lab`, `Seamless-AI-Tileset-Lab` and `waterfall-lab` (a shader reference for later water work).

## Architecture

```mermaid
flowchart LR
  subgraph main[Main thread]
    S["Settlements, walls, vegetation, people"]
    A["src/labs adapters"]
    Q[Lab work queue]
    U["Install: attributes, materials, instancing"]
  end
  subgraph workers[Lab workers]
    G["Lab generators, imported on demand"]
    C[Encode and decode]
  end
  D[("Derived data cache, IndexedDB")]
  P[("Simulator saves, IndexedDB")]
  R[GPU]
  S --> A --> Q --> G --> C --> Q
  C <--> D
  Q --> U --> R
  A --> W[Simulator worker] <--> P
```

- **Runtime imports go through `src/labs/`.** Offline tools such as `scripts/lib/valleys-trees.mjs` run outside the game.
- **Buffers have one owner at a time.** A generator makes them, the cache encodes a copy inside the worker, the reply
  transfers them, and the installer hands them to the GPU.
- **Labs never draw in the game,** except the NPC crowd, which already does. Materials, weather, snow, LOD fades, HLOD
  and shadows stay ours.
- **Derived meshes are disposable. Simulator saves are not,** so they live in a database of their own.

## The shared contract in short

The [full contract](lab-integration-plumbing-2026-12-31.md#the-contract) has the types and the lifecycle.

| Topic | Rule |
|---|---|
| Entry | One `LabGenerator` module per lab: `normalize`, `generate`, `generatorVersion`, `tiers` |
| Builder | One `createLabBuilder()` on the main thread for all generators. NPCs keep their own builder |
| Levels | `near`, `middle`, `far` in our code. Each adapter maps them to its lab's levels by triangle count, not by name |
| Meshes | `{ level, parts: [{ slot, attributes, index }], bounds, triangles, bytes }`, the format `SettlementMeshData.js` packs today |
| Ground | Callers pass `(x, z) => { height, normal } \| null`; the adapter samples it to a grid before it crosses to a worker |
| Seeds | An integer in the recipe, from the placement's identity. Never from build order or time |
| Cancel | `AbortSignal`. A queued job is dropped; a running one finishes, fills the cache and is not delivered |
| Errors | `LabError` with a stable `code`; aborts stay `AbortError` |
| Cache key | Domain, contract schema, lab, generator version, normalized recipe, levels, options, ground hash |
| Weather | Ours. No lab's weather is used. An `environment` object is left out until something needs it |
| Disposal | The builder ends its workers, the caller its meshes, the install path its geometry |

## The PRs

Numbers 1–28 cover generator integration, 29–31 the town work and 32–40 visual cohesion. Size: S up to a day, M a few days, L a week or
more, for one person (estimates, not measurements).

| # | PR | Repo | Depends on | Size | Risk |
|---|---|---|---|---|---|
| 1 | Full pins, one Vite rule, labs smoke test, status rows | World builder | None | S | Low |
| 2 | `src/labs/`: contract, adapters for the three labs in use, import guard | World builder | 1 | M | Low |
| 3 | three.js as a peer dependency, `license` field | Textures | None | S | Low |
| 4 | Textures bump; bake path and recipe export default fixed | World builder | 2, 3 | S | Low |
| 5 | Generator version, version in the pack key, cancel for packs | Stones | None | S | Low |
| 6 | Stones bump; stones made in the settlement worker, once per shape | World builder | 2 | S | Low |
| 7 | Options for `recipeOfResident`, `seed` alias, builder key | NPCs | None | S | Low |
| 8 | One resident mapping; keep built bodies between visits | World builder | 2, 7 | S | Low |
| 9 | Bring back three wall fixes | World builder | None | S | Medium |
| 10 | `./kernel` subpath, exported `houseKey`, wall ground sign note | Houses | None | S | Low |
| 11 | Library houses in towns behind a switch, houses only | World builder | 2, 10, 23, 24d, 30 | L | High |
| 12 | Walls from the library behind the construction workers | World builder | 9, 11 | M | Medium |
| 13 | Remove the duplicate generators, move their tests | Both | 12, 27 | L | High |
| 14 | `meet`, `outlaws` arguments and scenario `id` in the worker host | Population Simulator | 25 | S | Low |
| 15 | Local simulator back end behind a switch, saved in the browser | World builder | 2, 14 | M | Medium |
| 16 | Local by default; exports made from the library; Python off the game's path | World builder | 15 | M | Medium |
| 17 | Rock packs for larger settlement and outcrop stones | World builder | 5, 6, 23 | M | Medium |
| 18 | Dirt, streaks, soot and rust from the layers, driven by our masks (optional) | World builder | 4 | M | Medium |
| 19 | Generator version export, triangle budgets by level | Valleys | None | S | Low |
| 20 | Valleys trees in one biome through our own renderer, behind a switch | World builder | 2, 19, 23 | L | High |
| 21 | Biome mapping; replace authored trees where accepted | World builder | 20 | L | High |
| 22 | Stand-ins and the old character pipeline retired | World builder | 8 | L | Medium |
| 23 | Lab work queue and mesh domain in the derived data cache | World builder | 2 | M | Medium |
| 24 | World builder region dressings ported into the library | Houses | None | M | Medium |
| 25 | Marriage fault fixed in both engines | Population Simulator, World builder | None | S | Medium |
| 26 | Prebuilt packages for all labs | All labs | 1 | M | Low |
| 27 | Towers, gates, castles and props on the library; switch on by default | World builder | 11 | M | High |
| 28 | Fixed town surfaces baked once and shipped as files | World builder | 4, 29 | M | Low |
| 29 | Measure meshes and bakes | World builder | None | S | Low |
| 30 | Shared mesh keys, compact records and limits | World builder | 23, 29 | M | Medium |
| 31 | Optional idle preparation | World builder | 30 | S | Medium |
| 32 | Freeze controls, map palettes and expose a finish selector | World builder | 11, 20, 28 | M | Medium |
| 33 | Street craftsmanship and PBR relief | Houses, Textures, World builder | 32 | L | High |
| 34 | Closed panes, room light and thresholds | Houses, World builder | 32 | M | High |
| 35 | Foundations, paths and planted edges | Valleys, World builder | 32 | M | Medium |
| 36 | Grass cost, blade shape and continuous transitions | Valleys, World builder | 32 | M | High |
| 37 | Crown shape, shading and distant woodland | Valleys, World builder | 32, 20 | M | High |
| 38 | Projected detail and town proxies | World builder, Houses | 33, 34, 30 | L | High |
| 39 | Focus trial and combined regional decision | World builder | 33–38 evaluated | M | High |
| 40 | Blind editor comparison against the new House dock | World builder | 32 | M | Medium |

PR 22 also waits for the native acceptance of residents across towns, which [status.md](../../status.md) lists as open.

```mermaid
flowchart TD
  P1[1 Plumbing] --> P2["2 src/labs"]
  P1 --> P26[26 Packages]
  P2 --> P23[23 Queue and cache]
  P2 --> P4[4 Textures bump]
  P3[3 Textures peer] --> P4
  P4 --> P18[18 Layers]
  P4 --> P28[28 Shipped surfaces]
  P2 --> P6[6 Stones bump]
  P5[5 Stones version] --> P17[17 Rock packs]
  P6 --> P17
  P23 --> P17
  P7[7 NPC options] --> P8[8 Resident mapping]
  P2 --> P8
  P8 --> P22[22 Old characters out]
  P10[10 House kernel] --> P11[11 Houses in towns]
  P24[24 Dressings to library] --> P11
  P2 --> P11
  P23 --> P30[30 Shared keys]
  P29[29 Measurements] --> P30
  P29 --> P28
  P30 --> P11
  P9[9 Wall fixes] --> P12[12 Walls]
  P11 --> P12
  P11 --> P27[27 Other buildings]
  P12 --> P13[13 Remove copies]
  P27 --> P13
  P25[25 Marriage fault] --> P14[14 Host calls]
  P14 --> P15[15 Local back end]
  P2 --> P15
  P15 --> P16[16 Local by default]
  P19[19 Valleys version] --> P20[20 Valleys spike]
  P2 --> P20
  P23 --> P20
  P20 --> P21[21 Biomes]
  classDef critical stroke-width:4px
  class P1,P2,P23,P30,P11,P27,P13 critical
```

## Visual cohesion phase

Run [32–40](lab-integration-visual-cohesion-2026-12-31.md) alongside the original programme. Capture the existing house and tree
comparisons first (queue items 95 and 97). After 32, try **36 and 37 separately** while 33–35 establish the street.
Compare 38 against the existing town tiers, then run 39 with the winning combination both sharp and softened.
Rejected experiments count as decisions. PR 21 can expand a tree family only where its comparison passes.
Run 40 independently with the same background under both interfaces. There is no dependency on optional idle preparation or removal of the workshop copies.

The [gauntlet loop](lab-integration-visual-gauntlet-2026-12-30.md) uses four views per experiment and reserves the complete
vegetation sweep for the combined milestone. An isolated pass cannot stand in for that final run.

## Original order, critical path and what runs side by side

**Critical path: 1 → 2 → 23 → 30 → 11 → 27 → 13,** with 29 before 30 and 10 and 24d before 11. It ends the largest duplication, about 71,600
lines of JavaScript in two folders. PR 12 is nearly as long and also gates 13.

| Wave | World builder | Labs, any time before they are needed |
|---|---|---|
| 1 | 1, 9 | 3, 7, 10, 24, 25 |
| 2 | 2, then 6 | 5, 14, 19, 26 |
| 3 | 23; 4, 8 and 15 beside it | |
| 4 | 11; 16 and 28 beside it | |
| 5 | 12, 27; 17 | |
| 6 | 13; 20 | |
| 7 | 21, 22; 18 if still wanted | |

- **The three tracks Houses, Simulator and NPCs share no files,** so they can run side by side.
- **These must not run side by side:** 6, 11, 17, 23 and 27 all edit `SettlementPrototypePool.js` or its worker. All work
  is on one branch, so an overlap means a merge conflict in the working tree.
- **Freeze settlement visibility during visual comparisons.** A change to `SettlementView.js` can alter what gets
  drawn or prepared. Restart the control if street occlusion or placement changes between arms.
- **Native runs are the bottleneck.** PRs 11, 12, 20, 21, 22, 27 and 28 each need the PC. Queue one run for several where the scenes match.

**Merged, split or dropped.** PR 5 and PR 19 no longer gate the first step of their tracks. PR 11 is split: houses first
(11), the rest later (27). PR 18 is optional and may be dropped. The old PR 21 step "retire EZ-Tree after QA" is only a tool removal.

## Optimization estimates from the initial audit

Each has its baseline, cost and measurement in the file of its track.

| # | What | Why, in the code | Expected | PR |
|---|---|---|---|---|
| 1 | Keep built town meshes in the derived data cache | `SettlementPrototypePool.js` rebuilds every variant each visit, about 0.1 s a house, in one worker | A second visit reads instead of building. The same cache read terrain 169 times faster than it was generated. Town gain to measure | 23 |
| 2 | Ship the fixed town surfaces as files | `SettlementSurfaceBaker.js` bakes the same presets with the same values on every visit; notes give 2 to 4 s for a layered set, nothing for the other eight | Those bakes leave town loading, for about 4 MB of files (estimate). Measure `generatedMs` first | 28 |
| 3 | Map levels by triangle count | A library `near` cottage has 251,901 triangles, a pooled house here 15,000 to 48,000. A Valleys oak has 46,370 at level 0, our boreal trees 1,500 to 5,100 | Avoids at least five times the triangles for each house or near tree | 11, 20 |
| 4 | Stones off the main thread, built once per shape | `installCrafted` calls `generateStone` in the frame: 14 to 58 ms each, 0.5 s for all 23, measured here. Every style repeats it | Removes up to 23 long frames a session, more with several styles | 6 |
| 5 | One limited set of lab workers | The code can start up to 8 terrain workers, 4 for bounced light, 2 for people and 13 other kinds. Each lab would add its own | No extra threads competing with terrain while walking into a town | 23 |
| 6 | Keep NPC bodies between visits | `createNpcBuilder` is called without `cacheBytes`, which defaults to 0 | About 1.5 s of worker time saved a revisit (12 bodies, 86 to 206 ms each, measured here) for about 18 MB | 8 |
| 7 | Compress simulator saves in the worker | A save is 35.7 MB of JSON after 60 days, 1.84 MB with gzip level 1 in about 50 ms, measured here | Twenty times less storage and no large copy on the main thread | 15 |
| 8 | Prebuilt packages | Each `github:` dependency installs its own build tools and builds in `prepare` | Install time to measure; no TypeScript or Vite run at install | 26 |

## Risks identified in the initial audit

| Risk | Where it shows | What limits it |
|---|---|---|
| Towns lose their regional look | The library ignores `dressing` | PR 24 before 11; `test/house-dressings.test.js` runs against both |
| A swap raises triangles several times | Level names look alike but are not | Tier table in each adapter, with a test on triangle budgets |
| Two caches evict each other or fill the disk | Houses 160 MB by default, packs without a limit | Lab caches stay off; one database, one budget, a cap for the lab domain |
| Stale meshes after a bump | `rockPackKey` holds no generator version | Generator version in every key (PRs 5, 10, 19, 23) |
| A save cannot continue | The marriage fault; a failed write | PR 25; the previous save is kept (PR 15) |
| Behaviour depends on the engine used | Python and TypeScript draw plots and checksums differently | One back end per scenario; reset at the switch, see [decision 2](#2-resetting-world-below) |
| Two copies of three.js | Textures lists it as a dependency | PR 3; the smoke test counts copies |
| Drift while copies exist | A fix made once | Freeze `src/editor/workshop` generators from PR 24 on: fix in the library first |
| Memory after town visits grows | Already 1.4 to 5.2 GB more in Windows after large towns | Check the retained memory in every town run; no lab mesh stays in main-thread memory |

**Determinism.** Same recipe and same generator version give the same mesh. Across versions they may not, so nothing saved may
depend on a mesh: walk maps, colliders and doors are derived again. Saved today are recipes, wall records and placements,
and they stay as they are.

## Decisions from the original programme

### 1. How the labs are delivered

| Option | For | Against |
|---|---|---|
| GitHub installs, as now | Nothing to do | Builds six libraries at install; breaks when a tool changes |
| Release tarballs, `https://github.com/.../releases/download/...tgz` | No build at install; exact file with an integrity hash; no registry account | A release step for each lab; tarballs are not listed or searched |
| npm packages | Usual tools, version ranges, `npm outdated` | Public and permanent; needs an account, a scope and two-factor sign-in |

**Recommendation: release tarballs now, npm later** once two labs have been stable for a while. Only PR 26 depends on this.

### 2. Resetting `world-below`

| Option | For | Against |
|---|---|---|
| Reset once at the switch | Simple; the game already sends everyone slain and met again when a scenario is new | Days slept and what changed since are lost |
| Convert Python saves | Keeps history | A converter for a large state between two engines, used once |
| Keep Python for old games | Nothing is lost | Two engines stay on the game's path |

The switch to local simulation has landed. See [sleep and the World Simulator](../../guides/gameplay/sleep-and-simulation-2026-12-31.md) for current save behaviour.

### 3. LLM narration and dialogue

| Option | For | Against |
|---|---|---|
| Stay in Python | Works today, with its settings and tests; the game does not use it | Needs the Python service for that feature |
| Move to TypeScript | One engine | A browser cannot hold a provider key safely, so it needs a small server again |

**Decision (2026-12-31): narration stays in Python** as an authoring tool. **Live dialogue is tried in the game**, with a small
model in the player's own browser, so neither a server nor a key is needed. It is a player's setting, off at first, and only talks: see
[talking to townspeople](../../guides/gameplay/townsperson-talk-2026-12-31.md). The library's own templates (`tell`, `reply`,
`ask`) remain what serves the game without a model.

### 4. What Valleys replaces

| Option | For | Against |
|---|---|---|
| Trees | 40 species against 23 models; ages and seeds; no model files | Impostors must be baked again and every tree look accepted again |
| Meadow grass | One source for plants | Our grass is tied to wind, trampling, snow, growth and floating origin; the library's needs an adapter for each |
| Both | One vegetation library | The largest re-acceptance in the project |

EZ-Tree is not one of the things to replace: it never reached the game.
**Decision.** Keep PR 20 about trees. Compare Valleys plant and grass data and House Lab's blade shapes through
our existing renderer in [35–37](lab-integration-visual-cohesion-2026-12-31.md). Judge coverage, motion and measured cost per biome.
Keep wind, snow, trampling and origin handling in the game. A successful crown experiment does not imply a grass switch.

### 5. The two private predecessor repositories

| Option | For | Against |
|---|---|---|
| Archive | Read-only, history kept, can be undone | None known |
| Delete | Fewer repositories | Cannot be undone |
| Leave | Nothing to do | Somebody may fix the wrong copy |

**Recommendation: archive both,** after checking that neither holds a commit the public one lacks (**unverified**: not opened).

**Settled:** the House Lab's licence. All six labs are CC BY-NC-ND 4.0 since 30 Dec 2026, like the world builder.

## Limits of the initial generator review

- **Run:** the stone, tree and people generators, the simulator with the game's scenario for more than 1,500 days, and its parity fixtures. All in Node.
- **Not run:** anything on a GPU, in a browser or in the world builder itself, the labs' own test suites, `npm install`, and
  the Python engine (its packages were missing).
- **Frame times, draw calls and town loading** are quoted from this repository's documents or marked "to measure".
