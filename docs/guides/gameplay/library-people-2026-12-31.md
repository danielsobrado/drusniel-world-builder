# People of the NPC library

The game loads [the NPC library](https://github.com/danielsobrado/drusniel-npcs) on approach to eligible settlements and bandit camps, and on the way into cities, holds and halls below. Shared bodies and individual palettes use revision 3 for orcs and goblins and revision 2 for other races. Use `?libraryPeople=0` for the previous [stand-ins](mock-people-2026-12-31.md).

## Settings

The `libraryPeople` section of [`config/exploration.yaml`](../../../config/exploration.yaml):

- `materialMode` defaults to `procedural`. Use `reduced` for the simplified far shader or `hybrid` to also share procedural detail maps on revision 3 middle bodies. Reload the town, compare two different palettes on one body, walk through both distance thresholds and repeat after leaving the town. Keep painting enabled. Check the scalp, neck seam, mouth lining and ear rims during movement. Exit during a cold tile build and return twice. Verify the last resident releases the maps and the next visit can rebuild them. Restore `procedural` after the [material review](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/procedural-uv-and-texture-baking-plan.md).
- `anatomy` lists the races that use revision 3. Set it to `[]` and reload to compare the same town in revision 2. Check both distance changes for ear, jaw, tusk and headwear continuity. Follow the [full review checklist](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/orc-goblin-art-direction.md#revision-3-review) before visual acceptance.
- `enabled`, and `towns` by name or `['*']` for all towns. Of the outposts only bandit camps take part, by `fighters`.
- `fighters`: whoever can be fought, which is bandits in their camps and avengers outside a town. `?libraryFighters=0|1` overrides it for one visit;
- `places`: the people of underground cities, holds and halls. `?libraryPlaces=0|1` overrides it;
- `jobs` maps profession, trade, sector or role to a stop activity in that order. `tools` assigns a right-hand tool by profession.
- `stopSeconds` sets the minimum pause after a walk. `meetingMeters` sets the approach distance for shoppers and sparring partners.
- `bodies`: how many different bodies a town has at most. Each costs up to two draw calls;
- `cacheMiB`: main-thread memory for finished bodies, so that a town entered again builds nobody. 32 holds about 20, more than one town. 0 builds everybody anew on every visit;
- `simplerMeters` and `pictureMeters`: where a body gets simpler, and where people become pictures.

## How it works

| Piece | Role |
|---|---|
| [`castTown`](../../../src/editor/actors/townCast.js) | Gives everybody a race and a trade, as in any town. Here our own villager models are left out, so that all are comparable |
| [`planTownBodies`](../../../src/editor/people/made/planTownBodies.js) | Decides who shares a body: people of one race, sex and trade. Everybody keeps colours of their own. The library makes the recipes (`recipeOfResident`); the game says trade, revision and tool |
| [`MadePeople`](../../../src/editor/people/made/MadePeople.js) | One crowd to a town, made in workers on approach and let go with its people. `NpcSystem` moves them as it moves the stand-ins |
| [`BodyShop`](../../../src/editor/people/made/BodyShop.js) | The library, its one builder and the bodies it keeps, shared by towns, camps and the places below |
| [`FightingBody`](../../../src/editor/people/made/FightingBody.js) | Shows a fight that `Combat` and `NpcSystem` decide: the blow drawn back and landing, a hit, the fall |
| [`LibraryFigures`](../../../src/editor/locations/residents/LibraryFigures.js) | People of a place below in the light baked there, where no lamp of the scene reaches them |
| [`npcLibrary.js`](../../../src/editor/people/made/npcLibrary.js) | The library with the game's workers, through its adapter [`src/labs/npcs.js`](../../../src/labs/npcs.js). It is loaded when the first eligible town is near, never at startup |

- The World Simulator's people keep their id, sex and trade; the same person looks the same on every visit.
- Races the library has no body for (gnome, giant, rakhnid, serpent) stay stand-ins, and a
  capital keeps its paladin.
- A country's everyday wear (`hill-kin`, `drow-matron` and the like) is not known to the library. Those people are dressed as a neighbour or a
  matron of that country.
- If the library or a town build fails, the stand-ins stay. A failed town build can retry on the next visit.

## Those who fight

- Life, reach, the moment a blow lands and who stays dead are `Combat`'s and `NpcSystem`'s, the same for a stand-in. The library's `BLOW` says at which moments of its `strike` the arm is
  drawn back and the blow lands, and the round of [`swing`](../../../src/editor/combat/swing.js) is laid over them.
- A hit is seen as a jolt: all of it on who stands, a third of a second on who runs. A blow on its way is never hidden by one.
- The slain fall on their back, lie there as long as `foes.lies` says, and sink into the ground.
- Outlaws wear the library's trades of the same ids (`bandit-chief` and four others). Avengers have a crowd of their own, so that they take no body from the town.

## In the places below

A place is entered once its people's bodies are built. When the simulator names other people while one is inside, those there stay until the new ones are ready. Whoever
stands together there is decided by [`ResidentRoutines`](../../../src/editor/locations/residents/ResidentRoutines.js), so nobody spars or trades in pairs as in the streets.

## Historical cost before revision 2

Measured in Hatleham on the RTX 5050 laptop, 1280×720 (item 86): standing in the market square with 15 people about, they take 0.3 ms of a 15 ms frame and 15 draw
calls, and moving them 0.1 ms of processor time. The stand-ins take 0.8 ms and 15 draw calls there. Running into the town shows no difference beyond that between two
runs of one version. Towns with more people have not been measured.

## Limits


- The crowd's mesh uses all eight vertex buffers that every WebGPU card takes, so nothing can be added to it as a buffer of its own. One more, and the card refuses the bodies: they and their shadows are not drawn, and only the console says so. `test/library-people.test.js` and the library's `vertexBuffers.test.ts` count them without a card.
- People drawn as pictures throw no shadow.
- The canopy's coloured shade (V01) does not reach these people.
- Animals are not handled by this adapter.

## Activity checks

The game pins NPC library `c56e56b`. Moods move the mouth as well as brows and lids on the orc and goblin heads. Hair no longer shows through nose or chin on any head, and the folds of old orcs and goblins are smooth. Dark elves keep blue-grey skin, white hair and short pointed ears. A resident can work, inspect goods, greet or pray while stopped. A shopper or guard can walk to a nearby available partner over a clear path within the current wander radius. The library coordinates their timing and facing until either moves. Sparring is cosmetic. Combat, world simulation and sleep retain ownership of their existing state.

To preview [revision 4](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/procedural-character-realism-and-locomotion.md#progress-ledger), set `realismRaces: [orc, goblin]` and `dialogueEnabled: true` under `libraryPeople` in `config/exploration.yaml` for enabled towns. Restart the host and approach a moving resident. Check foot contact and watch for a duplicated body or pose reset as detail changes. Restore `[]` and `false` with the same steps after testing. Native visual and performance review remains open.

1. Compare a small town, a large one and a town populated by a World Simulator export with and without `?libraryPeople=0`. Keep the camera, seed, save and time of day fixed. Record the browser, graphics backend, GPU, town and resident IDs.
2. Follow a named resident to work and the square. Check equipment, reach, grounding and transitions. Look for an obstructed path, hovering tools or an exchange through a wall. Check that nearby guards spar without damage, stop when separated and never replace hostile actors.
3. Walk across the configured detail distances in both directions. Check shadows and poses. Leave and revisit, sleep and reload. Confirm stable IDs, updated rosters and no duplicate crowds. Measure cold and warm body preparation, frame times, draw calls and GPU memory across revisits. Compare against the same route with generated residents off.
