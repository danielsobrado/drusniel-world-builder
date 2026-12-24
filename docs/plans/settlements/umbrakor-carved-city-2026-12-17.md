# Umbra'kor: carved homes below, lone towers above

Status, 17 December 2026: all of this plan is built: the carved homes of all 62 cities in four faction styles, the cut
courts, one home in each city to walk into, and the ruins and towers above ground. It has been seen in software renders
only; the native look and frame times wait in the [long-run queue](../../queue/long-run-queue-2026-12-25.md), items 62 and 65.

Owner direction, 17 December 2026: the houses of Umbra'kor should be carved out of the stone. Above ground there may be
some isolated ruins and towers, but the population lives below. Cities follow their factions, in about four styles
(temples, spiders and others), each with its own glow. Hanging houses are wanted.

## Four factions

![The same terrace in a temple, web, warden and great-house city](../../images/umbrakor-factions-2026-12-17.jpg)

| Faction | Towns | Takes | Carving | Glow | By the gate |
| --- | --- | --- | --- | --- | --- |
| Temple | 14 | The capital, towns with a temple, inland towns with a citadel and a square | Lancets behind three frames, ribs drawn up to needles, a line of script over the door | Ice white | A pylon of script |
| Web | 15 | The ports that are left | Cocoon windows, stone webs over the doors, jointed legs clasping each house | Violet | The web shrine, and a web in the arch |
| Warden | 19 | Towns with a citadel or walls that are left | Walls leaning back, slits behind iron bars, a fighting gallery | Ember orange | A watch fire |
| Great houses | 14 | All others | Ogee arches, planted balconies, a heavy brow | Green | A fungus garden |

A faction is a row in `settlementEntrances.umbrakor.factions` (`config/instanced-locations.yaml`): the first whose
`claims` a town meets, or that lists it in `towns`, holds it. To give a town to another faction, name it there. The
style is the `params` of the faction's archetype: `carving`, `glow`, `windowTint`, `crystalTint`, `lineTint`, `cloth`,
`landmark`, `crown`, `gateWeb`. Which claims go to which faction is our proposal, not published lore.

## What is built

- **Types.** Cliff fronts, stalagmite houses round the market and for the citadel, and hanging houses with one bridge
  (towns over 1,200 people with room over the void, at most three).
- **Cut court.** Behind a compound's wall, a yard sunk 6 m into the cliff between two cliff fronts. Its three faces are
  one height, so one railed gallery runs round them, with a door on each (`cutCourt` in `planHomes`).
- **A home to walk into.** In each city, the terrace home nearest the market stands open: a vaulted room of 4.6 by
  5.5 m with a bed, a table, a bench, jars and a hanging lamp (`homeRoom`).
- **Simpler far homes.** Homes no bridge reaches have one step round each opening and no fine marks: at most about 700
  triangles before they are roofed and lit (`distantStyle`). They also carry no wear.
- **Wear.** Faces stray up to 5 cm from true, ribs and ledges have broken edges, and the rock is darker at its foot and
  below sills, and paler where hands rub it by the doors (`faceWear`). Rails lean, rust and miss a bar here and there.
  Furniture goes through `worn` ([`gen/wear.js`](../../../src/editor/locations/gen/wear.js)).
- **Code.** `src/editor/locations/generators/cavern/carved/`: `planHomes` (where), `homeRock` (the rock they are cut
  from), `facePlan`, `ornaments` and `carveFacade` (the cuts), `CarvedSkin` (the mesh), `rockHosts` (flat or round), `CarvedHomes`.
- **Doors and windows** follow the [opening rules](../../guides/settlements/opening-rules-2026-12-17.md): `facePlan` plans a face, and nothing a
  faction carves crosses an opening.
- **Rock and solids are one shape.** The cliff a front is cut from comes forward to its edges and goes on over its brow.
  Walkers are kept out of that same block, and it is hollow behind the openings as deep as the style cuts them.
- **Measured over all 62 cities.** Every district can be walked to from the gate. No opening has rock in it, and no
  walkable spot lies inside rock. Meshes run from 292,000 to 682,000 triangles (314,000 to 741,000 before the homes
  were carved). Generation takes about 1.5 s in Node, 4 to 11 % more than without the court, the room and the wear.
- **Above ground.** See [region peoples](../../guides/world/region-peoples-2026-12-17.md#ruins-and-towers).

![Cut courts of a great house and of wardens, open homes from outside and within](../../images/umbrakor-court-and-home-2026-12-17.jpg)

The rest of this document is the plan as it was written.

![Cliff front, pillar house, hanging house, and what stands above ground](../../images/umbrakor-carved-houses-2026-12-17.svg)

## What is wrong today

- `house()` in `src/editor/locations/generators/kits.js` draws every home in a cavern city. It is a box of coursed
  blocks with a corbelled parapet, a timber door and windows with sills, standing on a ledge. That is a built house.
- It costs 6,000 to 14,500 triangles and 3 to 8 lights. A city has 12 to 45 homes.
- All 62 cities have a spider-web shrine. The [asset bible](../../asset-bible/regions/umbrakor.md) rules out spider shrines
  unless the lore approves one, and a constant purple glow. Some of the growth and the way into the deep are lit purple.

## What carved homes look like

| Source | What it gives us |
| --- | --- |
| Drow cities in fantasy ([Menzoberranzan](https://www.worldanvil.com/w/there-might-be-pirates-chalkthedm/a/menzoberranzan-settlement), [a discussion of drow architecture](https://www.enworld.org/threads/drow-architecture.201367)) | Homes cut into stalagmites, stalactites and cavern walls. Balconies, bridges, every surface used. Elegant, because they are elves: not squat like dwarven work. |
| Real carved architecture ([Petra](https://www.asme.org/topics-resources/content/engineering-behind-a-world-wonder), [rock-cut architecture](https://en.wikipedia.org/wiki/Rock-cut_architecture)) | Cut from the top down: first a ledge, then a blank face, then the detail. Many imitate built façades. |
| Our own lore and asset bible | Dark basalt, cliff-cut tiers, narrow arches, iron walkways, thin pale mineral lines, small pockets of light. No buried Gothic castles and no unsupported bridges. |

We take the idea of carved homes, not another setting's city or its names. Spiders and violet light belong to one faction.

Rules that follow:

1. **One skin.** A façade is one piece of rock. No courses, no quoins, no separate lintels or sills.
2. **Depth, not decoration.** Doors and windows sit 0.6 to 1.2 m back behind two or three stepped frames.
3. **Tall and narrow.** Pointed openings, thin ribs, faces that taper upward. Dwarven halls stay wide and heavy.
4. **Finish fades.** Smooth at the door and where hands reach, tooled above, raw rock at the edges. Poor homes were left
   unfinished at the bottom, because carving runs from the top down.
5. **Little light.** Warm light only behind windows. A pale line in the rock marks a door or a stair.

## House types

| Type | Cut from | Who lives there | Replaces |
| --- | --- | --- | --- |
| Cliff front | The wall behind a terrace | Many households behind one face, 2 to 5 storeys | Rows of boxes on the home terraces and far perches |
| Pillar house | A standing column, stair winding outside | Traders and craftsmen round the market | The ring round the market, and the citadel |
| Cut court | A yard sunk in the cliff, galleries on three sides | Great houses, garrisons | The walled compound |
| Hanging house | A stalactite, reached by one bridge | Great houses only, one or two in large cities | Nothing today |

A cliff front also fits the simulator's numbers better. Today one small house stands for up to 48 dwellings.

## How to generate them

The cavern is already a volume of rock that shapes are cut from (`DensityGrid`), but its cells are 0.9 m: right for a
niche, too coarse for a door. Halving them would take eight times the memory. So the work is split by size.

1. **Choose the rock.** The city plan names a host for each home: a stretch of cliff, a column or a stalactite. Where the
   form has none, it adds one before anything is cut.
2. **Cut the mass.** The volume gets the large cuts: the flattened face, the niche, the sunk court, the terrace. The
   existing rock roughness is turned down towards a face and left alone beyond it (`roughen` already takes `ampAt`).
3. **Draw the cuts.** A small grammar divides a face into storeys and bays, then lists cuts: outline, depth, kind. It
   takes a width, height, wealth, storey count and seed, and returns plain data.
4. **Make the skin.** One mesh builder turns the cuts into a continuous skin: the face at its own depth, and walls
   joining each cut to the next. It is drawn on a flat plane, then mapped onto its host. The same face then works on
   a cliff, a tapering column or a stalactite, as the walls of the [grown buildings](../../guides/settlements/grown-buildings-2026-12-17.md) do.
5. **Hide the join.** The skin's rim runs more than one cell into the raw rock, so no edge or gap can show.
6. **Finish it.** One basalt material with a mask for smooth, tooled and raw, after the pattern of `stonehold_carved`.
   Iron for doors, rails and walkways. No timber.
7. **Keep people out of the walls.** Solids come from the same cut list. Every stair, landing and door asks `CavernFloor`
   for its place, like everything else in a city.

Proposed files, all under `src/editor/locations/generators/cavern/carved/`: `facadeGrammar.js` (cuts), `carvedSkin.js`
(mesh), `rockHosts.js` (mapping), `carvedHomes.js` (the four types). Sizes, bays and finish go in
`settlementEntrances.umbrakor.params` in `config/instanced-locations.yaml`.

**What varies.** The simulator gives dwellings, tenements, garrisons and merchant houses, which set the number of faces,
their height and their wealth. The seed sets bay rhythm, rib pattern, opening shape and how much was left unfinished.
One city keeps one opening shape, so it reads as one people's work.

## Above ground

Nobody lives there. The published lore disagrees on when the drow left the surface, so the ruins are what was left
behind, and a few towers are still watched.

- **Pieces.** A whole watchtower, a broken tower, a fallen hall, a half-buried arch, a sealed stair. These were built,
  in basalt courses, so the workshop's masonry is right for them and they contrast with the carved city.
- **How they are placed.** As tiny settlements of one to three pieces, planned like the gate towns (`gatePostPlan`). They
  then get level ground, collisions, a distant outline and streaming from code that exists.
- **Rules.** Only in Umbra'kor. On dry ground, on a rise, clear of roads, at least 600 m from a gate town and 1.5 km
  from each other. The seed picks the spots, so every player finds them in the same places.
- **Few.** About 25 in the region, against 58 gates. One in four is a whole tower with one or two wardens.
- **Not towns.** No name on the map, no market, farms or residents.

Counts, spacing and shares become an `outposts` block in Umbra'kor's row of `config/region-peoples.yaml`.

## Order of work

| Step | What | Done when |
| --- | --- | --- |
| 1 | One cliff front and one pillar house in one city, Kerarithalk | Before and after pictures; owner accepts the look |
| 2 | Those two types in all 62 cities; timber and block houses gone | Every city passes the walk test, no solid in a walkway |
| 3 | Cut court, and hanging houses with their bridges | Same, and no bridge without an anchor at both ends |
| 4 | Three ruins and one tower above ground, near one gate town | `npm run audit:placement` finds nothing on a road or in water |
| 5 | Ruins and towers across the region | Same audit; planning time no worse |
| 6 | One home a player can walk into | The walker test goes in and out |

**Limits.** A home's façade stays under 6,000 triangles near, with a version under 1,000 for across the cavern. No city
may exceed today's largest, 741,000 triangles. Lights per home drop from 3 to 8 down to 2 at most, with the other
windows lit by their own material. Generation may take at most a fifth longer. Frame times need a run on the
owner's GPU and go to the long-run queue.

## Risks

- **The join between skin and rock** is the hardest part. Step 1 exists to prove it, on a flat host and a round one.
- **Dark on dark.** Black basalt in a dark cavern can lose all its depth. The skin carries baked shading in its cuts,
  as the workshop's stone does, and step 1 is judged at the city's real light level.
- **Saved games** inside a city store a position. A home that moves could leave a player inside rock, so a resumed
  position must be checked against the floor.

## Decided

Owner, 17 December 2026:

1. **The spider-web shrine** stays, for the web faction only.
2. **Glow** differs by faction. Violet is the web faction's.
3. **Hanging houses:** yes.
