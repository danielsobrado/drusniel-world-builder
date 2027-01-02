# Lab integration: NPCs

Part of the [lab integration plan](lab-integration-plan-2027-01-01.md). PRs 7, 8 and 22. Library head `43b5674`, version 0.1.0-beta.1; pinned here at
`35ae819`, one commit behind. That commit changes only the licence.

## What we use, and what the check showed

- **On in all towns:** `libraryPeople` in `config/exploration.yaml`, at most 12 bodies a town, two draw calls each, pictures from 45 m.
- **One importer,** `src/editor/people/made/npcLibrary.js`, loaded on demand. `MadePeople.js` builds the bodies, `planTownBodies.js` decides who shares one.
- **The library is closest to the contract already.** It exports the factory `createNpcBuilder`, `shapeKey`, named levels, `signal`, priorities and the ground
  sampler `(x, z) => { height, normal } | null`. The first plan listed the factory and the key as missing.
- **Its builder call is** `look(recipe, { priority, signal })` for a crowd and `mesh(recipe, level, options)` for one person, not `build(recipe, { levels })`.
- **Bodies are built again on every visit.** We pass no `cacheBytes`, and the default keeps nothing.

**Baselines.** Market square of Hatleham, RTX 5050 laptop, 1280 × 720: 14.9 ms with the library against 14.7 without, 15 draw calls each
([queue item 86](../../queue/long-run-queue-2027-01-02.md)). That run is older than the current library commit. Building the two crowd levels of one body took 86 to 206 ms in a worker-like
run (measured here), for 1.4 to 1.6 MB with motion.

## PR 7: options for the resident mapping (NPCs)

**Goal.** One mapping from a simulator's resident to a recipe that our towns can use without changing a face.

**Why the present one does not fit.** `recipeOfResident` uses revision 1 unless the resident says otherwise, picks a trade by hashing the id among fitting trades, and sets age and wealth. Our
`recipeOf` takes the trade the town cast, uses revision 2, 3 or 4 by race, sets a tool, and leaves age and wealth out. Age and wealth change the body, so people of one race, sex and trade would no
longer be alike, which is what lets 12 bodies dress a town.

**Files.** `npcs:src/library/simulator.ts`, `npcs:src/library/NpcRecipe.ts`, `npcs:src/library/index.ts`, `npcs:src/library/three/NpcBuilder.ts`.

```ts
// Before
export function recipeOfResident(resident: SimulatorResident, culture: CultureId): NpcRecipeInput | null;
// After: without options, the same answer as before
export interface ResidentOptions {
  readonly profession?: string;                        // the trade already chosen
  readonly revision?: NpcRevision;
  readonly tool?: string;                              // held in the right hand, nothing in the left
  readonly shared?: boolean;                           // leave out age and wealth, so equal people share a body
}
export function recipeOfResident(resident: SimulatorResident, culture: CultureId, options?: ResidentOptions): NpcRecipeInput | null;

// New: the key the builder uses inside, with the versions it depends on
export function bodyKey(recipe: BeingRecipeInput, levels: readonly NpcLevel[], motion?: boolean): string;
// New: another name for seedSalt. Both given and different: an error
export interface NpcRecipeInput { readonly seed?: number; readonly seedSalt?: number }
```

**Saves.** The recipe format `drusniel-npc` stays at version 1; `seed` is written back as `seedSalt`.
**Tests.** The library's suite; old calls give equal recipes. **Size** S. **Risk** low. **Depends on** nothing.

## PR 8: one mapping, and bodies kept between visits (world builder)

**Goal.** The rules for who looks how live in the library; a second visit to a town builds nobody.

**Files.** `src/editor/people/made/planTownBodies.js`, `src/editor/people/made/MadePeople.js`, `src/labs/npcs.js` *(new in PR 2)*, `config/exploration.yaml`, `package.json`,
`THIRD_PARTY_NOTICES.md` (MIT becomes CC BY-NC-ND 4.0).

```js
// Before
const recipe = recipeOf(record, culture, clothes);
createNpcBuilder({ createWorker });
// After
const recipe = recipeOfResident(residentOf(record), culture, { profession, revision, tool, shared: true });
createNpcBuilder({ createWorker, workers: lanes, cacheBytes: config.libraryPeople.cacheMiB * 2 ** 20 });
```

The fallback to `matron` or `neighbour` for an unknown trade stays here: it depends on our wardrobe. The grouping in `planTownBodies` also stays.

**Data flow.** Unchanged: worker, transfer, `createNpcCrowd`. With a cache the arrays are shared between towns, so nothing may write to them; `MadePeople.js` only uploads them. Check that disposing one town does not
free geometry another uses.

**Memory.** `cacheMiB: 32` *(starting value)* holds about 20 bodies, more than one town. It is main-thread memory, so count it in the town memory check.

**Saves and cache keys.** None on disk. **Switch:** `cacheMiB: 0` gives today's behaviour; `?libraryPeople=0` turns all library people off. **Rollback:** revert.

**Tests.** `test/library-people.test.js`, `test/world-sim-residents.test.js`, `test/hold-people.test.js`. New: for the 1,699 residents in `public/world-sim/`, old and new mapping give equal recipes.

**Accept when** that test passes, leaving and entering a town again builds no body (`builder.state` shows no orders), and the queue item 86 scenes give the same picture and times within
their noise.

**Out of scope.** New races, materials. **Size** S. **Risk** low. **Depends on** 2, 7.

## PR 22: retire the stand-ins (world builder)

**Goal.** One kind of person in the game.

**Done on 1 January 2027**, at the owner's request and ahead of the native check across towns. The lab gained gnome, giant, rakhnid and serpent people, a paladin and eight
trades (`cd8af1a`). The game lost the stand-ins, the model pack they were cut from, the LOD bake and the code that loaded our villager and paladin as townspeople.
Both stay as heroes a player can choose, so the scripts that prepare character models stay too. Animals are still made here (`src/editor/creatures/`).

**Rollback:** by commit. **Open:** frame times and memory across towns, item 102 of the [queue](../../queue/long-run-queue-2027-01-02.md).

## Worth doing, not in a PR yet

- **Prewarm by distance.** The builder has a `warm` priority. Ordering a town's bodies when the player turns towards it would hide the 1.5 s of building on a first visit. `config/settlement-visual-quality.yaml` already prewarms houses within 240 m.
- **Bodies on disk.** They could use the cache of PR 23. At 0.1 to 0.2 s each the gain is small; first see what is left after PR 8.
