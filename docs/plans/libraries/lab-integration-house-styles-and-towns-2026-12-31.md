# Regional house styles and faster towns

Three pieces of work, nine PRs. The House library learns the game's stone corners and trim, so a later swap keeps the towns as they are. Built town meshes are kept on disk and shared between towns. The eight surfaces that towns bake at run time become files.

This plan details PRs 23, 24 and 28 of the [lab integration plan](lab-integration-plan-2027-01-01.md) and corrects them where the code says otherwise. It keeps that plan's numbers and adds 29 to 31.

**How to read it.** `houses:` and `textures:` start a path in those labs. Other paths are in the world builder. *(new)* marks a file that does not exist yet. A "PR" is a landing unit: a short series of commits on `main`. "Counted here" means Node 22 on 30 Dec 2026 with the world builder at `e00a97d` and the House Lab at `53d4007`. "Estimate" shows its arithmetic. "To measure" has no number yet.

[Visual cohesion](lab-integration-visual-cohesion-2026-12-31.md) builds on these decisions. The finish uses the same
recipes and cache. Keep the regional dressings even when the colour or surface relief changes.

## What the check found

| Topic | The integration plan says | The code says | Effect |
|---|---|---|---|
| Regional styles | The library drops `dressing` | It is the **only** field lost. 236 of 308 pooled recipes pass unchanged. The other 72 lose just this one, and for 55 of them that means their stonework | The port is narrow |
| Size of the loss | "Every town turns plain" | 92,982 of 216,569 houses on the map (43%) stand on stone corners. Log towns lose nothing | Frostgard and Grukmar need no port |
| Near level | Near takes the library's `middle` | `middle` is built at detail 1, where a hewn stone becomes a plain block | New level, PR 24d |
| Parity test | Equal stone and beam counts on both sides | The library seeds each wall differently and has corner blocks of its own, so counts cannot match | Compare doors, windows and outline instead |
| Mesh cache | Pays off on a second visit | Meshes do not depend on surfaces. Ten Lumeshire towns ask for 558 meshes but only 75 differ | Pays off in the second *town* |
| Cache limit | 96 MiB for lab meshes | One median town may need 80 to 256 MB for near meshes alone, as stored today (estimate) | Smaller records first, PR 30 |
| Surface bakes | 2 to 4 s each for a layered set | That figure belongs to `plaster-aged`, which no town wears. The eight sets in use have no recorded time | Measure first, PR 29 |
| Surfaces need PR 4 | Depends on the Textures bump | The bake script works with today's pin | PR 28a can start now |

## What the running lab API work covers

PRs 1, 2, 5, 6, 7, 8, 10, 19 and 23 are being built on `main` now. This plan does not repeat them.

| Running PR | Gives this plan | Left for this plan |
|---|---|---|
| 2, `src/labs/` | The one door to the Textures lab | 28b edits `SettlementSurfaceLibrary.js` after it |
| 10, House exports | `houseKey`, `GENERATOR_VERSION`, `./kernel` | The styles themselves: 24a to 24d |
| 23, queue and mesh cache | Shared workers, a disk cache read and written in the worker, the generator version, `config/labs.yaml` | A key made from the recipe, small records, a limit that fits, filling ahead: 30 and 31 |

PRs 3 and 4 (Textures) are not part of that work, and nothing here waits for them.

**One change is cheapest inside PR 23 itself:** make the cache key from the finished recipe and not from the whole style object. PR 30 does it if PR 23 lands without it.

## Order

```mermaid
flowchart LR
  subgraph running[Running now]
    P2[2 src/labs]
    P10[10 House exports]
    P23[23 Queue and cache]
  end
  P24a[24a Recipe and shape] --> P24b[24b Stone trim]
  P24b --> P24c[24c Castles]
  P24b --> P24d[24d Street level]
  P23 --> P30[30 Small records]
  P29[29 Measure] --> P30
  P30 --> P31[31 Fill ahead, optional]
  P28a[28a Bake to files] --> P28b[28b Load files]
  P29 --> P28b
  P2 --> P28b
  P24d --> P11[11 Library houses in towns]
  P10 --> P11
  P30 --> P11
  P24c --> P27[27 Other buildings]
```

| Step | World builder | House Lab |
|---|---|---|
| 1, now | 29, 28a | 24a |
| 2, after PR 2 | 28b | 24b |
| 3, after PR 23 | 30 | 24c and 24d |
| 4 | 31 if PR 29 shows a need | |
| Later | 11, then 27 | |

- **Safe beside the running work:** 28a and 29 add new files, and 24a shares no file with PR 10. Pull before each push, since everything lands on `main`.
- **Not side by side:** 30 and 23 (same files), 28b and 2, 24c and 24d with 24b.
- **From 24a on,** change house generators in the library first. A fix made only here would have to be ported again.

## Track A: regional house styles

### What "regional style" means on each side

The two sides use the word for different things.

- **The game** has seven settlement styles in `SettlementProfile.js`. Each names a stone, a roof, wall colours and a list of *dressings*: `timber`, `quoined` (stone corners) or `stone` (stone corners, openings and floor courses). Every town mixes its style's list.
- **The library** has ten regions of *free-form kits*, such as `contia-house-townhouse`. The game's workshop has the same ten kits, in an older version, and towns do not use them.

So "ten regions" in the library does not cover what towns show. Counted here, style by style:

| Game style | Towns | Stone, roof, pitch, colours | Stone-dressed designs lost, of 22 |
|---|---|---|---|
| `limestone-slate` | 161 | Match | 8 |
| `limestone-terracotta-low` | 71 | Match | 12 |
| `granite-slate-low` | 61 | Match | 8 |
| `granite-slate` | 23 | Match | 6 |
| `granite-slate-steep`, logs | 122 | Match | 0 |
| `limestone-terracotta` | 0 on this map | Match | 9 |
| `sandstone-terracotta` | 0 on this map | Match | 12 |

| Dressing | In the library | What is missing |
|---|---|---|
| Logs | Match | Nothing |
| `timber` | Partial | Same frame. On a stone ground floor the library puts timber posts at doors and its own corner blocks; ours has hewn stones |
| `quoined` | Absent | Corner stones on render, and walls without jetties |
| `stone` | Absent | The above, plus stone openings, floor courses, a footing and wider window spacing |
| Hewn castle stone | Absent | Corners, jambs, arches and lintels of gates, towers and keeps |

And region by region, if the library's kits were used instead:

| Region | Towns | Today in the game | The library's kit | Alike? |
|---|---|---|---|---|
| Lumeshire | 100 | Limestone, slate, mixed dressings (3 towns in logs) | Limestone, slate, timber frame | Partly |
| Contia | 71 | Limestone, low terracotta, stone trim | Limestone, steep slate, timber frame | No |
| Wyrmreach | 69 | Granite, low slate, mixed (9 towns in logs) | Granite, slate, bare masonry | Partly |
| Elenoria | 64 | Limestone, slate, mixed | Living wood, bell roofs | No |
| Grukmar | 62 | Granite, steep slate, logs | Orcs: masonry and terracotta. Goblins: planks and cone roofs | No |
| Frostgard | 48 | Granite, steep slate, logs | Granite, steep slate, planks | Partly |
| Stonehold | 23 | Granite, slate, mostly timber | Granite, low hipped slate, plain render | Partly |
| Zuraldi | 1 | Granite, low slate, mixed | Sandstone, low terracotta, timber | No |
| Umbra'kor | Gates only | A gate above ground | Flat-roofed cavern houses | Not used in towns |

**So the plan ports the game's dressings into the library.** The kits stay available for single landmarks. See [decision 1](#decisions).

### PR 24a: the recipe and the shape of the house (Houses)

**Goal.** The library accepts `dressing`, keeps it, refuses what it does not know when asked to, and builds stone-cornered houses straight.

| File in `houses:src/kernel/workshop/` | Change |
|---|---|
| `village/HouseDressing.js` *(new)* | Copied: `HOUSE_DRESSINGS`, `STONE_CORNERED_VARIANTS`, `houseDressing`, `risesStraight` |
| `ProceduralAssetStore.js` | `VALID_DRESSINGS`; keep the field only when set, only on houses |
| `village/GeneratedHouseGrammar.js` | `applyDressing` after `rollGrammar`. Keep the library's `rolledAt` |
| `village/variants/GeneratedHouse.js` | `clearStretches`, and windows either side of a stone door |
| `village/variants/RowHouse.js`, `Shop.js`, `TownHouse.js` | `straight` in place of jetties; the bay stays timber |
| `houses:src/library/HouseRecipe.ts` | The type, `strict`, document version 2 |

```ts
export type HouseDressing = 'timber' | 'quoined' | 'stone';
export interface HouseRecipe { /* … */ readonly dressing?: HouseDressing }

export function normalizeHouseRecipe(input: HouseRecipeInput, { strict = false } = {}): HouseRecipe {
  const recipe = /* as today */;
  const lost = Object.keys(given).filter((field) => !(field in recipe));
  if (strict && lost.length) throw new Error(`House recipe has unknown fields: ${lost.join(', ')}.`);
  return recipe;
}
```

**Why it is safe.** The library's dice for generated houses give the same roof, wing, windows and storeys as ours for all 49 generated designs (counted here). Only jetties and the ground wall change with a dressing.

**Saves.** A house text with a `dressing` is written as version 2; without one it stays version 1. The reader takes both. An old library then refuses such a house instead of quietly losing its corners. World saves hold no pooled house.

**Fixture.** `scripts/export-house-style-recipes.mjs` *(new, world builder)* writes every pooled recipe, normalised by the game first (the raw ones carry `storeys`, a note for the planner), with its door and window places to `houses:tests/fixtures/world-builder-recipes.json`. It carries the game's commit in its header.

**Tests.** `houses:tests/library/dressings.test.ts` *(new)*, from `test/house-dressings.test.js`. Then `npm run test` and `npm run check:config`.

**Accept when** all fixture recipes pass `strict` with nothing lost, a recipe without `dressing` builds the same bytes as before, and stone-cornered storeys stand exactly over each other. **Size** S. **Risk** low. **Depends on** nothing. **Rollback:** revert.

### PR 24b: stone corners, openings and courses (Houses)

**Done on 2026-12-30.**

**Goal.** The three dressings look like the game's.

| File in `houses:src/kernel/workshop/` | Change |
|---|---|
| `ProceduralWorkshopDressings.js`, `ProceduralWorkshopHewnStone.js` *(new)* | Copied; both only use modules the library has |
| `village/HouseStoneTrim.js` *(new)* | `layQuoins`, `layStoneCourse` |
| `village/HouseStoreys.js` | Merge by hand: `dressPlaster`, footing, stone floor course |
| `village/HouseOpenings.js` | Merge by hand: `trim`, `ceiling`, stones let into render |
| `village/HouseTimberFrame.js` | Merge, not copy: no door posts where the door is dressed in stone |
| `village/HouseRoof.js` | No gable timbers when the trim is stone |
| `village/HouseExtensions.js` | A wing inherits its house's dressing |

**Four places need a decision in code, because the library moved on:**

1. **Corners.** The library ties stone walls with `stoneBond` and `layCorners`. With a dressing set, use the hewn corners; without one, keep the library's. Two sets in one corner would overlap.
2. **Random numbers.** Put each new stone run in a lane, `kit.lane('quoins', …)`. Otherwise one more window reshuffles every other stone.
3. **Open houses.** Stones must stop at the hole when `isHouseOpen()` is true, and `noteOpening` must still run, or rooms lose daylight.
4. **Pulled walls and wings.** Pass `skip` to `layQuoins`, so a side that is left out gets its corner from the wall beside it.

```js
// houses:…/village/HouseStoreys.js: no `dressing` in the recipe means today's library house, byte for byte
const dressing = kit.recipe.dressing ? houseDressing({ dressing: storey.dressing ?? kit.recipe.dressing }) : null;
const bond = !dressing && storey.wall === 'stone' && storey.quoins !== false ? stoneBond(kit, storey) : null;
```

The game's adapter must therefore always name a dressing. Our catalogue leaves it out for taverns, smithies and other fixed designs, whose stone ground floors have hewn stones too. PR 11 passes `timber` for those, except in log towns.

**Budgets.** The game's own notes give 10 to 17% more triangles for a stone house. Hold the port to 20% over the same house without a dressing, at each level.

**Tests.** For all fixture houses: door and window places within 1 cm, outline within 5 cm, no stone inside an opening, no missing slot. Then `npm run test`, `npm run test:every` for the walkable rooms, and `npm run pack:check`. The Lab's inspector gets a *Corners and trim* choice in `houses:src/ui/parameters.ts`, so the look can be judged there.

**Accept when** the tests pass and one house of each dressing, in granite, limestone and sandstone, is accepted by eye beside the game's own test page. **Size** M. **Risk** medium: two merges by hand. **Depends on** 24a.

### PR 24c: hewn stone on castles (Houses)

**Done on 2026-12-30.**

**Goal.** Gates, towers, keeps and halls keep their hewn corners and arches.

**Files.** `houses:src/kernel/workshop/ProceduralMedievalGenerator.js`: `buildOpeningTrim` and `addCorners` in place of `buildArchTrim` and the plain frames. Add a castle switch to the recipe, `stonework?: 'hewn'`, so the Lab's own castles do not change. Keep the library's hollow towers and `isHouseOpen` paths.

**Budget.** The game's notes: a gate 7% more triangles, a keep 21%, a hall 2.4 times (23,000).

**Accept when** gate passages match `SettlementGateProfiles.generated.js` within 1 cm. **Size** M. **Risk** medium. **Depends on** 24b. Only PR 27 waits for it, so it can come last.

### PR 24d: a level for the street (Houses)

**Done on 2026-12-30.** The limit is twice the game's triangles, not 1.2 times: raised by the owner.

**Goal.** Hewn stones up close, without a quarter of a million triangles.

**Why.** The library offers `near`, with every roof tile laid (251,901 triangles for the cottage), or `middle` at detail 1 (33,992), where `addHewnStone` makes plain blocks. The game today draws detail 2 walls with a simple roof, 15,000 to 48,000 triangles. Neither library level is that.

```ts
// houses:src/library/HouseMesh.ts
export type HouseLevel = 'near' | 'street' | 'middle' | 'far';
// houses:src/library/generateHouse.ts: detail 2 as asked, roof in courses, no simplifying
if (level === 'street') return finish(recipe, withoutLaidTiles(() => build(recipe, false, components)), level);
```

`withoutLaidTiles` *(new)* sits in `WorkshopGeometryMode.js` and is read by `hasLaidTiles`. `finish` must treat `street` like `near`, so nothing is thinned. The default list of levels stays as it is.

**For PR 11** this changes one line in the adapter: `tiers: { near: 'street', middle: 'middle', far: 'far' }`.

**Accept when** every fixture house at `street` has at most 20% more triangles than the game's house today and all its hewn stones. The library's figures are to measure with `mesh.stats.triangles`. **Size** S. **Risk** low. **Depends on** 24b.

## Track B: town meshes that are kept

### What is rebuilt today

`SettlementPrototypePool.js` asks one worker for each design, about 0.1 s each, and `prune` drops them when no town in reach uses them. Counted here over all 438 towns:

| Measure | Value |
|---|---|
| Meshes a town needs | 23 to 72, median 51 |
| Of these, houses | Median 37, at most 54 |
| Different meshes on the whole map | 387, of them 276 houses |
| Pool entries the game keeps apart | 2,234, since each set of surfaces gets its own |
| New meshes for the 2nd to 10th Lumeshire town | 0 to 5 each |

**What to expect.** Burg 21 (Hatleham) needs 60 meshes, so about 6 s of one worker. The guide gives 22 to 32 s until its streets and nearby houses stand. The cache can therefore save at most those 6 s. Shaders, uploads, paving and rooms take the rest and are not touched here.

### PR 29: measure before building (world builder)

**Goal.** Real sizes and times for meshes and surfaces. No game code changes except two counters.

**Files.**
- `scripts/measure-settlement-meshes.mjs` *(new)*, in Node: every design of the catalogue by style, with triangles, vertices, bytes, welded bytes, gzip bytes and build time.
- `scripts/count-settlement-meshes.mjs` *(new)*: the town counts above, from the real map, through `scripts/lib/placement-audit/world.mjs`.
- `SettlementSurfaceLibrary.js`: counters `settlementSurfaceBakeMs` and `settlementSurfaceBakes`. Today bakes and photographs share `settlementTextureLoadMs`.

**Runs for the PC,** added to the long-run queue as item 78's missing part:

```bash
npm run qa:perf -- --qa settlement-approach --burg 21 --warmup 10 --settle --revisit
npm run qa:settlement:lab -- --golden --burg 21
```

Burg 21 wears `old-market`, with two baked sets. Take one `black-setts` town with a terracotta roof as well, for brick and tile.

**Accept when** the report under `docs/reports/settlements/` answers three questions: megabytes a town, seconds of bakes on the first and second town, and share of arrival spent building meshes. **Size** S. **Risk** none. **Depends on** nothing; add the counters after PR 2 if both are open.

### PR 30: one key for all towns, small records, a limit that fits (world builder)

**Largely done with PR 23.** The key follows the finished recipe, lab meshes may take 192 MiB in a database of their own beside the 256 of everything else (2026-12-31; before, both shared one of 448), and records are packed. They are packed without loss, so a kept mesh is the built one bit for bit and the table below was not needed.
Open: step 4, more reads at once, only if item 92 of the [queue](../../queue/long-run-queue-2027-01-01.md) shows that reads hold a second visit up.

**Goal.** Any design is built once on a PC, and a region's designs fit on disk.

**1. The key.**

```js
// src/labs/labCacheKey.js (from PR 23)
const recipe = buildingRecipe(style, kind, variant, { architecture });
createDerivedCacheKey({
  domain: CACHE_DOMAINS.LAB_MESH, schema: LAB_MESH_SCHEMA,
  lab: 'workshop', generator: WORKSHOP_GENERATOR_VERSION,
  recipe: recipe.archetype === 'formed' ? recipe : normalizeProceduralRecipe(recipe),
  levels: ['near', 'far'],
});
```

| Changes the key | Does not |
|---|---|
| Recipe: seed, size, stone, finish, dressing, open door, architecture | Surfaces, timber tone, street, snow, wealth |
| Generator source, `craftsmanship.yaml`, opening rules (in the version) | The other colours or dressings in the style's lists |
| Record format, through `LAB_MESH_SCHEMA` | Package version, map, town id |

**2. The record.** `LabMeshCodec.js` packs each part and unpacks it in the worker to the same float arrays as today. Shaders, draw groups and the install path do not change.

| Attribute | In memory | On disk |
|---|---|---|
| Position | 3 × float32 | 3 × uint16 across the part's box: 0.13 mm at most for a 16 m house |
| Normal | 3 × float32 | Octahedral, 2 × uint16 |
| UV | 2 × float32 | 2 × uint16 across the part's range |
| Colour | 3 × float32 | 3 × uint16, scaled by the part's highest value, which passes 1 |
| `bakedAo` | float32 | uint8 |
| Index | None, loose triangles | Welded first, uint16 where it fits |

**Estimate for one design.** Loose triangles take 144 bytes each (3 × 48). The library's welded cottage takes 83. This record should take about 45: 21 bytes × 1.7 corners, plus 6 to 12 for indices.

| A median town, 37 houses of 15,000 to 48,000 triangles, near only | Estimate |
|---|---|
| As in memory today | 80 to 256 MB |
| Welded | 46 to 147 MB |
| Packed | 25 to 80 MB |

Far meshes come on top. `compression: auto` may shrink the packed record further; PR 29 shows by how much.

**3. The limit.** Raise `derivedCache.persistent.maxBytes` from 256 to 448 MiB, with at most 192 MiB for lab meshes, so terrain keeps what it has. PR 29's numbers replace both. The rule: the domain should hold every design of the largest style, 84 meshes for `limestone-slate`, with a quarter to spare.

**Measured on 30 Dec 2026** ([report](../../reports/settlements/settlement-mesh-and-surface-cost-2026-12-30.md)): both numbers stand. The largest style takes 154 MiB packed and
compressed, and a quarter more makes 192. This holds only with the packed record. Unpacked, a style asks for 290 MiB by the same rule, and 67 of the map's 462 meshes are over the
16 MiB that a record may hold.

**Eviction.** Least recently used, first inside the domain and then over all. A record over 16 MiB is not stored, and a warning names it. Nothing is kept in main-thread memory.

**4. More at once on a hit.** The pool asks for two designs at a time, which suits builds and slows reads. Let the builder report a hit early, and allow up to `maxOutstandingBuilds` (4) reads. `maxPendingMeshMiB` still caps what waits.

**Files.** `src/labs/labCacheKey.js`, `LabMeshCodec.js` and `config/labs.yaml` from PR 23, `src/cache/IndexedDbDerivedCacheStore.js`, `editor.config.yaml`, `SettlementPrototypePool.js` (`dispatch`).

**Switch.** `config/labs.yaml`: `cache: true`; `?labCache=0` for A/B. **Fallback:** no IndexedDB, a full disk or a bad record means building as today. **Rollback:** `cache: false`. **Saves:** untouched. The cache can be deleted at any time.

**Tests.**
- New `test/lab-mesh-codec.test.js`: every archetype round-trips within 0.2 mm, 0.1° and 1/255 of shade.
- `test/lab-mesh-cache.test.js`: two surface sets give one key; a changed dressing gives another.
- Existing: `test/settlement-mesh-worker-client.test.js`, `test/settlement-pool-queue.test.js`, `test/derived-cache-core.test.js`, `test/settlement-draw-groups.test.js`, then `npm run qa:ddc`.

PR 23 asks that cached meshes equal fresh ones byte for byte. With packing that becomes the tolerance above. To make both paths equal again, send fresh meshes through the same pack and unpack.

**Accept when**
1. A first visit to a second town of the same style takes at least 80% of its meshes from the cache.
2. A return to a town takes at least 95%.
3. Unpacking takes under 10 ms a design in the worker, and arrival at burg 21 is shorter than with `?labCache=0`, order A B B A.
4. After visiting ten towns of one region, none of that region's designs was evicted.
5. Pictures at noon stay within the noise of two identical runs in `npm run qa:settlement:lab`.

**Size** M. **Risk** medium. **Depends on** 23, 29.

**Rejected: shipping built meshes as files.** 387 designs at 0.7 to 2.2 MB each would be hundreds of megabytes, and stale after every generator change.

### PR 31: fill ahead while idle (world builder, optional)

**Goal.** Even the first town of a region comes from disk.

When the queue is empty and terrain is quiet, one lane builds the designs of the nearest region that are not on disk yet, writes them and transfers nothing. `advanceSettlementPrewarm` already does this within 240 m for meshes it will draw; this reaches further and stops at the disk.

**Limits.** One lane, off while a load is boosted, stops as soon as a town asks. `config/labs.yaml`: `fillAhead: false` until accepted.

**Accept when** `npm run qa:perf -- --qa chunk-cross` shows no more hitches and terrain arrives as fast as before. **Size** S. **Risk** medium: it competes with terrain. **Depends on** 30. **Build it only if** PR 29 shows that meshes are a real part of arriving.

## Track C: town surfaces as files

### What is baked today

`SettlementSurfaceLibrary.bakeSurface` runs when a town with such a set comes near, one bake at a time, and the result is dropped when the last such town leaves. All inputs are constants in `SettlementDressing.js`, so every bake gives the same picture.

| Set | Lab preset | Worn as | Towns, gates and outposts |
|---|---|---|---|
| `roof-shingle` | `roof-shingle` | Slate roofs in three dressings | 349 |
| `brick-flemish` | `brick-flemish` | House walls | 257 |
| `earth-gravel` | `ground-gravel` | Lanes | 212 |
| `cobble-cut` | `cobble-setts` | Streets | 180 |
| `flag-basalt` | `umbral-basalt` | Squares, Umbra'kor | 154 |
| `flag-elven` | `elven-ashlar` | Squares, Elenoria | 122 |
| `brick-english` | `brick-english` | House walls | 66 |
| `roof-plain-tile` | `roof-clay` | Terracotta roofs | 15 |

**A town wears two at most.** Of 438 towns, 75 wear none, 205 one and 158 two (counted here).

| For each set | Baked today | As files |
|---|---|---|
| Download | Nothing, but the Textures runtime must load (its budget is 120 kB compressed) | About 480 kB (estimate) |
| Graphics memory | 22 MB: four 1024 maps, one of which the game never reads | 12.6 MB: two at 1024, one at 512 |
| Work on arrival | About a dozen passes, plus shaders for the first set of a family | Fetch, decode, upload |

**Total download: about 3.8 MB for all eight, under 1 MB for any one town.** The estimate is the average of the 18 photographed sets of the same sizes, 476 kB each. Brick may be heavier: the two photographed brick sets take 688 and 753 kB.

`plaster-aged` is left out. No dressing uses it, and it can go in a separate clean-up.

### PR 28a: bake and commit the files (world builder)

**Goal.** Eight sets of three pictures, made by one command, with a test that catches stale ones.

| File | Change |
|---|---|
| `scripts/bake-settlement-surfaces.mjs` *(new)* | Bakes every set with a `surface`, through `scripts/lib/surface-bake-browser.mjs` |
| `scripts/lib/settlement-surface-key.mjs` *(new)* | The hash below, for the script and the test |
| `public/assets/textures/settlement/<set>-{color,normal,arm}.webp` | 24 new files, named like the photographed ones |
| `public/assets/textures/settlement/baked.json` *(new)* | The manifest |
| `package.json` | `bake:settlement-surfaces` |
| `test/settlement-surface-files.test.js` *(new)* | Freshness, sizes, neutral maps |
| `docs/guides/settlements/settlement-rendering-…md` | How to bake again |

No new YAML: the table in `SettlementDressing.js` stays the one source, or the two would drift.

**Format.** WebP, as for the photographed sets: colour at quality 88 and 1024 pixels, normal at 92 and 1024, `arm` at 92 and 512, no chroma smoothing on the last two. KTX2 would save graphics memory but shows blocks on normals, so try it later for all settlement sets together.

```js
// The recipe exactly as SettlementSurfaceBaker.js builds it; seed and size of the preset included
const preset = surfacePreset(set.surface);
const recipe = { ...preset, shape: { ...preset.shape, ...set.shape }, weather: { ...preset.weather, ...set.weather } };
const key = sha256(canonical({ recipe, size: set.size, encoder: ENCODER_VERSION, library: lockedCommit('procedural-texture-lab') }));
```

```json
{ "brick-english": { "key": "…", "files": { "color": "sha256…", "normal": "sha256…", "arm": "sha256…" } } }
```

**How stale files are caught.** The test needs no browser. It works the key out again from the table and the lock file, hashes the files and compares both. So a changed value, a new library commit or an edited picture each fail with "run `npm run bake:settlement-surfaces`".

**A library bump** changes every key. Bake again and look at the picture hashes. Masonry and roofs should come out equal and only gravel may change, by the integration plan's own comparison of the code.

**Watch the orientation.** A baked target and a loaded picture may store rows in opposite order. Upside down, bricks look right but are lit from below. Bake one test card with a single raised corner and compare it lit, both ways, before baking the eight.

**Run.** Software WebGPU, so the files should not depend on the PC and no graphics card is needed: `CHROME_BIN=… npm run bake:settlement-surfaces`. Time: to measure.

**Accept when** two runs give equal bytes, the test fails on purpose for a changed `exposure`, and the total is under 6 MB. **Size** M. **Risk** low. **Depends on** nothing; it uses today's pin.

### PR 28b: load the files first (world builder)

**Goal.** No bake on the way into a town.

```js
// Before: SettlementSurfaceLibrary.loadSet
if (config.surface) return this.bakeSurface(name, config, isCurrent);
// After
if (config.surface) {
  if (!this.preferFiles) return this.bakeSurface(name, config, isCurrent);
  return this.loadPhotographed(name, config)
    .catch((error) => { warnOnce(name, error); return this.bakeSurface(name, config, isCurrent); });
}
```

`loadPhotographed` already sets colour space, repeat, wrap and `sharedSurface`. Rename it `loadFiles`, since it now loads both kinds. One gain comes free: such textures can be uploaded again after a lost device, which a baked one cannot.

| Topic | Rule |
|---|---|
| Switch | `bakedSurfaces: files` or `runtime` in `config/labs.yaml`; `?surfaces=runtime` for A/B |
| Fallback | Missing or broken file: bake. No bake either: the role's photographed set, as today |
| Browser cache | Ordinary image caching. Nothing goes into IndexedDB |
| Rollback | The switch. The baker stays, for new sets and for the A/B |
| Saves | None hold a texture |

**Tests.** `test/settlement-surface-lifetime.test.js`, `test/settlement-surface-lease.test.js`, `test/settlement-surface-baker.test.js`, `test/settlement-bake-lifecycle.test.js`, `test/settlement-rendering.test.js`. New cases: files win, a 404 bakes, a town left during loading frees its maps.

**On the PC.** `npm run qa:settlement:lab -- --golden` in a town of `dark-quarter`, `black-setts`, `old-market`, `elven-grove` and `umbral-depth`, with `--compare` against `?surfaces=runtime`. That also closes most of queue item 78.

**Accept when** no town loads the Textures runtime with default settings, `settlementSurfaceBakes` stays 0 on a route through the five towns, brick and roofs show no new shimmer at distance, and the look is accepted by eye. **Size** S. **Risk** low. **Depends on** 28a, 2, and 29 for the baseline.

**If PR 29 shows the bakes are cheap,** under half a second for a town's two sets, the time gain is small. The memory gain of 9.8 MB a set and the recovery after a lost device still stand, so it is done anyway ([decision 3](#decisions)).

## All PRs

| # | PR | Repo | Depends on | Size | Risk |
|---|---|---|---|---|---|
| 24a | `dressing` in recipes, straight houses | Houses | None | S | Low |
| 24b | Stone corners, openings and courses | Houses | 24a | M | Medium |
| 24c | Hewn stone on castles | Houses | 24b | M | Medium |
| 24d | `street` level | Houses | 24b | S | Low |
| 28a | Bake eight surfaces to files | World builder | None | M | Low |
| 28b | Load files first | World builder | 28a, 2, 29 | S | Low |
| 29 | Measure meshes and bakes | World builder | None | S | None |
| 30 | Shared key, small records, limits | World builder | 23, 29 | M | Medium |
| 31 | Fill ahead while idle, optional | World builder | 30 | S | Medium |

S is up to a day, M a few days, for one person. PR 11 then waits for 24d and 30 as well as 2, 10 and 23.

## Decisions

All three were settled on 30 Dec 2026.

| # | Question | Options | Decided |
|---|---|---|---|
| 1 | Whose regional look do towns keep? | The game's seven styles with their dressings, or the library's ten kits, which change every region and Contia most | **The game's.** Use kits for landmarks |
| 2 | How much disk may the game's cache take? | 256 MiB in all as now, where meshes and terrain push each other out, or 448 MiB with up to 192 for meshes | **448 MiB,** corrected by PR 29 |
| 3 | Ship the surfaces even if bakes prove quick? | Yes: about 3.8 MB more in the repository and the game. No: keep baking | **Yes,** for memory and lost devices |

## Risks

| Risk | What limits it |
|---|---|
| Two hand merges break library houses | Without `dressing` nothing may change, byte for byte (24a, 24b) |
| Doors move and residents walk into walls | The fixture compares door and window places. `npm run check:settlement-doors` stays the game's truth |
| Old meshes after a generator edit | The source hash from PR 23, with its stale test |
| Terrain is evicted by meshes | The domain limit in PR 30 |
| Rounding opens seams between stones | Weld before packing; one box for each part; the tolerance test |
| Files and table drift apart | `test/settlement-surface-files.test.js` |
| Several sessions edit `main` | The order above, and small commits |

## Limits of this plan

- **Run here, in Node:** the settlement planner for all 1,043 places on the Ilondar map (438 towns, 62 gates, 543 outposts), the recipe checks of both repositories for 308 pooled designs, and the dice for 49 generated houses.
- **Not run:** mesh generation, a bake, a browser, a graphics card and both test suites. Building a mesh needs the projects' packages, which were not installed. So mesh sizes are estimates and PR 29 comes first.
- **Quoted, not measured:** 0.1 s a design, 15,000 to 48,000 triangles, 22 to 32 s to arrive and the triangle costs of hewn stone come from the [settlement guide](../../guides/settlements/settlement-rendering-2027-01-01.md) and the [status page](../../status.md). The library's triangle counts come from its own `docs/library.md`.
- **No code was changed** for this plan.
