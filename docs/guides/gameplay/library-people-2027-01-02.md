# People of the NPC library

Everybody in the game is made by [the NPC library](https://github.com/danielsobrado/drusniel-npcs): people of towns, capitals' champions, bandits and
avengers, and the people of cities, holds and halls below. Since 1 January 2027 there are no other people: the stand-ins cut from a model pack are gone, and our
own villager and paladin models are only heroes a player can choose. Every race uses the anatomical heads of revision 3.

## Where it is decided

| What | Where |
| --- | --- |
| Races, each realm's everyday wear and champion, who stands in for a race or trade, bandits | [`config/people.yaml`](../../../config/people.yaml) |
| Which races a town has | `towns` in [`config/region-peoples.yaml`](../../../config/region-peoples.yaml) |
| Who is the simulator's, with a race of their own | [World Simulator residents](world-sim-residents-2027-01-01.md) |
| How many people a place has | `people` of its archetype in `config/instanced-locations.yaml`; `residents` in `config/exploration.yaml` for towns |
| Where they walk below ground, and what they do at which hour | [`locations/residents/`](../../../src/editor/locations/residents/LocationResidents.js) |
| How a race or trade looks | The library. A new one is made there first, then its pin is moved here; `test/people.test.js` fails on a race, realm or trade it does not know |

## Settings

The `libraryPeople` section of [`config/exploration.yaml`](../../../config/exploration.yaml):

- `materialMode` defaults to `procedural`. Use `reduced` for the simplified far shader or `hybrid` to also share procedural detail maps on revision 3 middle bodies. Reload the town, compare two different palettes on one body, walk through both distance thresholds and repeat after leaving the town. Keep painting enabled. Check the scalp, neck seam, mouth lining and ear rims during movement. Exit during a cold tile build and return twice. Verify the last resident releases the maps and the next visit can rebuild them. Restore `procedural` after the [material review](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/procedural-uv-and-texture-baking-plan.md).
- `anatomy` lists the races that use revision 3, all ten since 2027-01-02. Over 108 bodies in a town of every realm they take 8 % fewer triangles up close than with orcs and goblins alone on it (mean 10,610, was 11,500) and as many far away. Set it to `[]` and reload to compare the same town in revision 2. Check both distance changes for ear, jaw, tusk and headwear continuity. Follow the [full review checklist](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/orc-goblin-art-direction.md#revision-3-review) before visual acceptance.
- `jobs` maps profession, trade, sector or role to a stop activity in that order. `tools` assigns a right-hand tool by profession.
- `stopSeconds` sets the minimum pause after a walk. `meetingMeters` sets the approach distance for shoppers and sparring partners.
- `bodies`: how many different bodies a town has at most, or one for each race and sex in it where that is more. Each costs up to two draw calls;
- `cacheMiB`: main-thread memory for finished bodies, so that a town entered again builds nobody. 32 holds about 20, more than one town. 0, or `?peopleCache=0` in the address, builds everybody anew on every visit;
- `simplerMeters` and `pictureMeters`: where a body gets simpler, and where people become pictures.

## How it works

| Piece | Role |
|---|---|
| [`castTown`](../../../src/editor/actors/townCast.js) | Gives everybody a race and a trade |
| [`planTownBodies`](../../../src/editor/people/made/planTownBodies.js) | Decides who shares a body: people of one race, sex and trade. Everybody keeps colours of their own. The library makes the recipes (`recipeOfResident`); the game says trade, revision and tool |
| [`MadePeople`](../../../src/editor/people/made/MadePeople.js) | One crowd to a town, made in workers on approach and let go with its people. `NpcSystem` moves them |
| [`BodyShop`](../../../src/editor/people/made/BodyShop.js) | The library, its one builder and the bodies it keeps, shared by towns, camps and the places below |
| [`FightingBody`](../../../src/editor/people/made/FightingBody.js) | Shows a fight that `Combat` and `NpcSystem` decide: the blow drawn back and landing, a hit, the fall |
| [`LibraryFigures`](../../../src/editor/locations/residents/LibraryFigures.js) | People of a place below in the light baked there, where no lamp of the scene reaches them |
| [`npcLibrary.js`](../../../src/editor/people/made/npcLibrary.js) | The library with the game's workers, through its adapter [`src/labs/npcs.js`](../../../src/labs/npcs.js). It is loaded when the first eligible town is near, never at startup |

- The World Simulator's people keep their id, sex and trade; the same person looks the same on every visit.
- The library has ten races: human, elf, dark elf, dwarf, gnome, giant, goblin, orc, rakhnid on eight legs and serpent on a tail.
- Since `a52e08d` (2027-01-02) a rakhnid has a skeleton of its own, 67 bones with three in each leg and one in the abdomen, and every step, blow and fall turns
  those bones. Serpents still bend their tail with the leg bones of a human. Giants have thick waists, necks, forearms and hands. Giants and bandits wear worn and patched
  clothes. Three blind judges preferred each of the three peoples to library `9f3e086` in both rounds: rakhnids by a large margin, giants clearly, bandits clearly
  for their clothes and alike for their faces. Seen in the game in burgs 293 and 364 and in a camp.
  Judges still name faces and hair, a stiff trunk on the walking rakhnid, and bandits who all stand alike.
- Since `9eb6ad9` (2027-01-02) the neck of a hood starts on the skin inside the hood, so it no longer stands behind the head as a funnel or covers the mouth. Long ears
  and a serpent's spread neck stay under cloth that goes round the whole head, and no sleeve comes through a cape, fur, shawl or hood collar. The library tests it for
  every race. A hooded body takes 50 fewer triangles on average, the same draw calls and the same time to build. Not judged blind.
- A country's everyday wear (`hill-kin`, `drow-matron` and the like) is not known to the library. Those people are dressed as a neighbour or a
  matron of that country.
- If the library cannot be loaded nobody is seen, and the console says so. A failed build is tried once more, and again on the next visit.
- After a jump the people of the town left behind are let go at once (`SettlementResidents.leaveBehind`). Before, all the country between the two
  towns was planned for them first, and a town stood empty for 45 to 50 s.

## Those who fight

- Life, reach, the moment a blow lands and who stays dead are `Combat`'s and `NpcSystem`'s. The library's `BLOW` says at which moments of its `strike` the arm is
  drawn back and the blow lands, and the round of [`swing`](../../../src/editor/combat/swing.js) is laid over them.
- A hit is seen as a jolt: all of it on who stands, a third of a second on who runs. A blow on its way is never hidden by one.
- The slain fall on their back, lie there as long as `foes.lies` says, and sink into the ground.
- Outlaws wear the library's trades of the same ids (`bandit-chief` and four others). Avengers have a crowd of their own, so that they take no body from the town.

## In the places below

A place is entered once its people's bodies are built. When the simulator names other people while one is inside, those there stay until the new ones are ready. Whoever
stands together there is decided by [`ResidentRoutines`](../../../src/editor/locations/residents/ResidentRoutines.js), so nobody spars or trades in pairs as in the streets.

## Historical cost before revision 2

Measured in Hatleham on the RTX 5050 laptop, 1280×720 (item 86): standing in the market square with 15 people about, they take 0.3 ms of a 15 ms frame and 15 draw
calls, and moving them 0.1 ms of processor time. Running into the town shows no difference beyond that between two
runs of one version. Towns with more people have not been measured.

## Limits

- The crowd's mesh uses all eight vertex buffers that every WebGPU card takes, so nothing can be added to it as a buffer of its own. One more, and the card refuses the bodies: they and their shadows are not drawn, and only the console says so. `test/library-people.test.js` and the library's `vertexBuffers.test.ts` count them without a card.
- People drawn as pictures throw no shadow.
- The canopy's coloured shade (V01) does not reach these people.
- Animals are not handled by this adapter.

## Pictures

`node scripts/run-people-qa.mjs --out tmp/people-qa --races giant,rakhnid,serpent,gnome --camp` finds the towns where each race is most common, walks up to
three people in each and notes how long they took to appear.

## Activity checks

The game pins NPC library `19d3f02`. Since `a51b13a`, eyes look level however the head hangs, bags under the eyes come slowly with age, women and elves have wider necks, and fighters hold hands and weapons before the chest, not at the chin (a blind critic took the new faces in three of three sets, eyes clearly; necks still look long and smooth to the critic). Since `d15004c`, brows are level, mouth, nose and chin line up (unevenness half or less), necks are wider columns that flare at the shoulders, with their two front muscles (a blind critic took the new faces in four of four sets; faces still looked tired then, and the critic saw few neck muscles). The default material loads no detail tiles again, which had drawn stripes across hair, skin and cloth, and cuts hair tips by a mask: the alpha test of `d15004c` cost 0.55 ms in a still street view with people (2.0 against 1.46 ms, RTX 4080, four runs), the mask nothing (1.44 and 1.47 ms). Since `5275311`, portraits gained feathered alpha-cutout tips on hanging hair locks, looser A-line draped hood cowls with arched crowns and woven trim hems, tighter human iris/pupil proportions (`0.19`/`0.50` rad) with deeper limbal rings and sharper corneal clearcoat, stronger skin pore normal relief (`0.9×`), ultra-fine skin grain, vertical lip micro-creases, and philtrum/tear-trough shading (2–0 swapped blind-judge sweep over `5275311` at 85% and 78% confidence). Since `9eb6ad9`, revision-3 portraits gained alert resting eyelids, hood-cast forehead/temple AO, circlet/hat brow shadow, deeper orbital/brow/alar/mouth-corner AO, stronger beard-edge stubble blending, boosted anatomical wrinkle shading, and lazy tiled tangent-space pore normals on default `npcMaterial()` (lifting blind-critic scores vs. Skyrim SE Mod 80058 from 3.15 to 4.20/10, anatomy 3.5 → 5.25). Since `5148a77`, capes, shawls, furs and hood collars lay on trunk and sleeves as one cloth without letting shirts or necklines poke through, and a 26-round visual gauntlet against Skyrim SE Mod 80058 (Lein's Perhaps Realistic NPCs) added relaxed upper-eyelid drape and crease folds, recessed sclera and wet corneas with upper-lid shadows and limbal rings, unlocked skin vertex-shade authority, darker lash lines, lower strand-textured brows, fuller sculpted vermilion lips with mouth-corner and orbital/brow/cheek shading, organic skin weathering/grain/age lines, smoother moustache/beard mouth transitions, draped hoods and cowl folds with ears tucked cleanly inside covered headgear, temple-hugging side hair locks with crown UV clamping, fuller long hair curtains, and wider front/side-profile bone-structure diversity (anatomical mandibles, varied face lengths/widths, broader orc/dwarf noses and brow overhangs, two-segment aquiline/straight/upturned nose bridges, individual eye slant, and a `profiles` reference scene; 11 wins, 0 losses, 1 tie across six swapped blind-judge rounds). People have separate fingers that close round what they carry, sleeves that grow out of the trunk, folds in cloth and capes, flat locks of hair and calmer skin. A townsperson still takes two draw calls a look and 10,000 to 12,500 triangles up close; in five of six views in burgs 136 and 11 the whole frame kept its triangles within 2 %, and the sixth had fewer because its surroundings differed. Moods move the mouth as well as brows and lids. Hair no longer shows through nose or chin on any head, and the folds of old orcs and goblins are smooth. Dark elves keep blue-grey skin, white hair and short pointed ears. A resident can work, inspect goods, greet or pray while stopped. A shopper or guard can walk to a nearby available partner over a clear path within the current wander radius. The library coordinates their timing and facing until either moves. Sparring is cosmetic. Combat, world simulation and sleep retain ownership of their existing state.

To preview [revision 4](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/procedural-character-realism-and-locomotion.md#progress-ledger), set `realismRaces: [orc, goblin]` and `dialogueEnabled: true` under `libraryPeople` in `config/exploration.yaml`. Restart the host and approach a moving resident. Check foot contact and watch for a duplicated body or pose reset as detail changes. Restore `[]` and `false` with the same steps after testing. Native visual and performance review remains open.

1. Compare a small town, a large one and a town populated by a World Simulator export. Keep the camera, seed, save and time of day fixed. Record the browser, graphics backend, GPU, town and resident IDs.
2. Follow a named resident to work and the square. Check equipment, reach, grounding and transitions. Look for an obstructed path, hovering tools or an exchange through a wall. Check that nearby guards spar without damage, stop when separated and never replace hostile actors.
3. Walk across the configured detail distances in both directions. Check shadows and poses. Leave and revisit, sleep and reload. Confirm stable IDs, updated rosters and no duplicate crowds. Measure cold and warm body preparation, frame times, draw calls and GPU memory across revisits.
