# What is still to bring from the labs

Compared on 2 January 2027 from the code: what each lab offers at the version the game uses against what the game takes from
it. All six versions are the labs' newest, so nothing waits for an update. What is switched on is in the
[status](../../status.md), and how a lab is brought in is in the [integration plan](lab-integration-plan-2027-01-01.md).

Rules for every row: the lab makes it, the game moves its version and adds rows of data, and it must fit any place and seed.
Each gets a switch, pictures in `screenshots/`, and a timed A/B in the [long-run queue](../../queue/long-run-queue-2027-01-02.md)
when it can cost frame time. Size: S is a day's work or less, M a few days, L more.

## Next, in this order

| # | Bring | Lab | Where it goes | Done when | Size |
|---|---|---|---|---|---|
| 1 | Its 11 animals and monsters: dog, sheep, ox, horse, wolf, boar, stag, bear, warg, drake, wyvern, with their gaits | NPCs | Rows of `config/wildlife.yaml`, drawn by `Crowd`. The 667 lines of `src/editor/creatures` go as each species is replaced; species the lab lacks are made there first | No animal is modelled in the game, which the "never keep a second version" rule asks; horses, wargs, drakes and wyverns exist in the world | L |
| 2 | Large forms: cliffs, spires, basalt columns, tors, arches, desert pillars, canyon walls, ice blocks. None of its 17 formations is used | Stones | Formations by biome and slope, as rows beside `config/stone-lab-rocks.yaml`, baked to files as the wild rocks are | Mountains, coasts and deserts have landmarks; each form is seated by asking the ground, on three seeds | L |
| 3 | Ground and roofs by region: thatch, pantile, planks, sandstone, granite and slate cliff, mud, dune, salt flat, river pebbles, crusted and melting snow, lake ice | Textures | Rows of `SettlementDressing.js` for towns, `config/terrain-surface-bake.yaml` for land | Every realm wears its own set. About 15 of 98 presets are named today, and the norse, pinewood, swamp, steppe, mist, cinder, sea and aurora groups not at all | M |
| 4 | Trees for the other biomes (PR 21): conifers, birch, swamp, cypress, poplar, dead and fungus trees. The game uses 3 of about 40 species, in one biome | Valleys | `config/valleys-trees.yaml` and `valleysBiomes`, one biome at a time | Each biome wins its blind comparison and its timed run. Waits for the look of items 97 and 105 | L |
| 5 | Ruins for every region, toll, watch and camp posts, the orc war fort, the goblin bog village, Frostgard ice houses, the dragon lair | Houses | `RuinKinds`, `outposts` and `lairs` rows; each asks the placement and opening rules | One of each stands in its realm. First mend in the lab: fort and village take 27–29 s to build, and ground shows through some floors | L |
| 6 | Props: lanterns, brazier, totem, shrines, well, fountain, stall, cart, barrels, crates, bench, signpost, fences, chest (PR 27) | Houses | Town props of `SettlementBuildingCatalog.js` | Towns use the library's props, and `townCastles` is on after the look of item 107 | M |
| 7 | Remove our own copies of the building generators (PR 13): `src/editor/workshop` and `src/editor/construction`, 449 files and about 78,000 lines | Houses | About 27 files outside them import from them | Rows 5 and 6 are done and the looks of items 95 and 98 accepted | L |
| 8 | Undergrowth the game lacks: ferns, bluebells, cattails, toadstools, fallen logs, stumps, lily pads, sedge, and the plants of Frostgard, Umbra'kor and Wyrmreach | Valleys | The three plant layers of each biome, then `npm run bake:detail-levels` | Every biome passes `tests/biomeContract.test.js` with them. Where both have a plant, keep the one that wins | M |

## Good looks worth taking

Shaders and formulas may be copied with a comment that names their source, where no library exports them.

| Bring | Lab | Where | Size |
|---|---|---|---|
| Sky styles and spray | Valleys | Sky and water owners the game has; never a second one | S |
| Water mirror of its ice hall. The lab draws the hall a second time for it, so it needs a cheaper way first | Stones | Ice kit of the locations | M |
| The three surface scenes you picked (`surface-scenes`): compare the same ground in the game and close what differs | Textures | Terrain and town paving | M |
| Realm scenes as references: 9 of 12 are built; the dry ridge of Grukmar, the terraces of Contia and the high pass of Stonehold are only planned | Valleys | Blind comparison with the same realm in the game | S each |

Done or found in the game already:

- **Mining** of the Stone Lab: cracks, pieces, veins, crystals, tools, dust, sparks and sound ([guide](../../guides/gameplay/mining-2027-01-02.md)).
- **Northern lights** on clear nights in snow country (`sky.northernLights`, `?northernLights=0`). Ours, from the sky of a location: the Valleys' one takes 72 samples a pixel.
- Puddles, cloud shade, the waterline, and sun shafts and dust in town rooms had owners in the game; the first list missed them.

## Smaller or later

- **Textures:** soot, rust, streaks and rain wear from its 14 layers (PR 18, optional). Moss and snow stay with our coats.
- **Mining:** cliffs (after row 2), ore pockets in mine walls, mined rocks in the save file, and the lab's beam as a spell.
- **Stones:** four crag shapes and the basalt river boulder; 4 of 13 crystals.
- **Houses:** waterwheels that turn (to be made in the lab), and its `designed`, `storybook` and `street` looks.
- **People:** faces, hands and cloth are being worked on in the lab. The fisher, healer and hunter trades and the sowing and dodging movements are not named in the game.
- **World Simulator:** plots, rumours to follow and comparing moments exist in the library and are shown nowhere in the game.
- **All labs:** prebuilt packages (PR 26). `npm ci` took 13 minutes on 2 January, with the labs built from their repositories.
- **Cohesion:** PRs 35, 38, 39 and 40, and idle preparation (PR 31, which waits for item 92).

## Waits for a look or a run

| What | Where |
|---|---|
| Speed runs on the RTX 5050 laptop | [Item 117](../../queue/long-run-queue-2027-01-02.md#117-speed-runs-on-the-rtx-5050-laptop) |
| Looks by hand: people and bandits, walking view, grass, trees, castles, undergrowth, doors and rooms | Items 102–105, 107, 108, 112 and 113 |
| Flicker: 68 of 89 scenes, after its self-test is mended | Item 114 |
| Copied Valleys formulas: timing | Item 115 |
| Talking to townspeople with a real language model | Item 111 |
| Ice halls, glacier cliffs, snow edges, mountains beyond two regions, town rooms | [Interior report](../../reports/settlements/interior-local-qa-2027-01-02.md) |

## Not counted

The numbers come from names in the code, not from the running game. A preset name that the game also uses in its own catalogue
was not counted as taken from the lab. The unused exports of the World Simulator were not listed one by one.
