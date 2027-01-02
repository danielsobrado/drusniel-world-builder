# Interiors, caves and the move to three.js 0.188: local QA

Run on 2027-01-01 on the project's own PC: RTX 4080 (16 GB), i7-13700KF, 64 GB, Windows 11, native WebGPU in Chromium, following
[the local protocol](../../plans/interior-hybrid-gi/local-qa-2027-01-01.md). It covers the interior work up to `c6dcf79f` and what was mended
on the way. Pictures are in [the evidence folder](../../qa/interior-local-qa-2027-01-01/) and, for the state after all of it, in
`screenshots/0.11/`.

## Verdict

- **Look: accepted.** In blind pairs the new rooms and caves win against the old ones almost everywhere. None reaches the Stone Lab's own
  ice caves yet.
- **Errors: none left that we could trace.** No validation error, no WebGL fallback and no GPU readback in normal play. One pipeline
  error was logged once and never again (see [open](#open)).
- **Speed: not accepted yet.** Every timing here was taken while the PC was in use, with browsers open. They show no cost that stands
  out, but queue items 56–58, 110 and 112 still decide.

## Found and mended

| Found | Cause | Mended by |
|---|---|---|
| Ice refuge would not load, and the caves looked put together from parts | A late regression, and ice, ground, snow and props with a palette each | One palette and rules for the ground (`iceGroundRules`), cups and patches as in the Stone Lab |
| Same ripple at one strength over every wall | Melt wore the large cups smooth but left the finer ones | The same wear for both; only the finest stay, close to the eye |
| Icicles cut in two, pale above and blue below | An icicle took its thickness from the air behind it | Its own baked thickness |
| Icicles and crystals tinged violet | Light given back was weighed by what each colour loses, so mostly red | One share for all colours |
| The world was seen moving while a cave loaded | The walk began before the cave stood | The curtain holds the world still; late rooms are tried again |
| Hot deserts drawn as brown stone, in every world | A `smoothstep` with falling edges was clamped, so "hot meets cold" held everywhere | `EnvironmentalField.js`, with a test |
| A brown band across all snow country | Ground drawn before its bake left out snow | `TerrainProvisionalFarColor.js`, at no cost (3.7 to 4.0 ms a tile, 3.8 before) |
| A farm window in Dudgeford behind a town wall's tower | Towers claimed one square metre of ground | They claim their whole footprint |
| Draws of nothing, warned about by the browser | Batches emptied by culling were still submitted | `skipEmptyDraws.js` |
| Soil and gravel showing through a town's paving | 106 of Marlne's 14,329 flagstone pieces dipped up to 27 cm under ground that steps sharply | Such pieces are cut finer and follow it (`followGround`); none dips now |
| Wall stones with half a face beside dressed arches | Trimming round the arch left slivers in its joints, which the bevel folded over the stone | `withoutTongues` takes them off |

## Streets and halls beside the Texture Lab

The Lab's village lane, snowed-in cabin and crypt set the mark for the game's own towns, snow country and halls. What they have and we lacked
was brought over by rule: lamplight in the evening air, mist, damp setts that give lamps back, roofs under snow, white streets, flagstone
decks on bridges, goods before the houses. Two judges then saw six unlabelled pictures, three of each side:

| Picture | Judge one | Judge two |
|---|---|---|
| Lab: crypt | 4.2 | 4.4 |
| Lab: snowed-in cabin | 4.1 | 4.2 |
| Lab: village lane | 3.8 | 4.3 |
| Game: dwarven hall | 2.9 | 2.9 |
| Game: town street at dusk | 2.4 | 2.6 |
| Game: glacier town in snowfall | 1.6 | 1.9 |

Every fault both of them named in the two town pictures was traced, and these were mended:

| Named | Cause | Mended by |
|---|---|---|
| Dotted black lines across the snow | The paving's depth offset grew with each triangle's tilt, so slabs parted in depth | `layOverGround.js` moves the corners, not the triangles |
| A hard band across the fog | Mist lay at the walker's feet and hung out over the valley | It lies only on level ground and in hollows |
| Far houses as grey cut-outs | Snow air at dusk was paler than the sky behind it | `stormAirLook.js` keeps it near the sky's own light |
| Jagged lamp posts, facets in the snow | Lamplight read its surfaces from screen derivatives | It reads the nearer neighbour in depth |
| Orange plaster | One tone of paint-like yellow | A limewashed earth tone |
| Stones too perfect, in the hall's parapets and elsewhere | Each was a box with even edges | One rule for cut stone after the House Lab, `CutStone.js`, for halls, caverns, mines, bridges, foundations, doorsteps, wall stairs, lamp plinths and troughs; fungus beds and log-house plinths are laid in stones |
| A dwarven hall without light on its floor | Shafts of daylight ended in the air | A pool of light where each shaft lands |
| Fine ribs on stone seen at a low angle | The normal map bent the light as strongly edge-on as face-on | Relief fades with the viewing angle (`GRAZED` in `LocationShading.js`) |
| Cavern ground that reads as snow | Its tint was paler than the rock | A darker tint for `umbra_basalt` |
| An empty avenue | Nothing stood on it | Carts and casks at the kerbs, 5.5 m of roadway free |

Two other judges saw the next set: twelve pictures of the game and the labs, in mixed order. Their scores are not strictly comparable with the
first two's, and partly from other views.

| Scene | Game | Earlier | Nearest lab scene |
|---|---|---|---|
| Street at night | 3.5, 3.4 | | House Lab's night village: 3.2, 3.1 |
| Dwarven hall | 3.3, 3.2 | 2.9, 2.9 | Great hall: 4.3, 4.3 |
| Street by day | 2.8, 2.5 | 2.4, 2.6 (at dusk) | House Lab's street: 3.1, 3.5 |
| Forest | 2.7, 2.6 | | |
| House room | 2.4, 2.3 | | House Lab's room: 2.3, 2.6 |
| Snow town | 2.3, 1.9 | 1.6, 1.9 | |

They called the new stones cushions of clay. Two more judges then saw the hall before and after the cure, unlabelled: both preferred the new
stones in both views, slightly to clearly (3.2 and 3.5 against 2.8 and 3.0 for the whole picture).

| Named | Cause | Mended by |
|---|---|---|
| Stones like cushions | One shading normal leant over each whole face | Broad faces are flat; only worn edges turn |
| Corduroy on slabs and posts | The dressed stone texture had 64 even ribs a tile, 4 cm apart | Filtered out by `scripts/remove-texture-ribs.py`; its scan finds no other plain texture with ribs |
| A wedge in the hall's parapet | The base stones of every coursed wall narrowed along the wall as well as leaning in | They lean through the wall's thickness alone (`inCourse`) |

The last two were mended after that round and looked at, but not judged. The same judges gave townspeople 1.5 to 1.8 and the squares they stand
in 3.0 to 3.2; the NPC Lab's own street scene got 2.3 and 2.5 for its people.

**Townspeople, 2027-01-02** (library `5148a77`). Two fresh judges saw the same people before and after, sides swapped, in the lab and in the
squares of burgs 136 and 11. Both prefer the new ones each time. People overall, old to new: in the lab 1.5 to 2 and 1.2 to 1.9, in the game 1.5 to 2
and 1.6 to 2. Hands gained most (about 1 to 2.4); faces did not change (1.5). They find the collar of capes more ragged than before.

**Their faces and capes, later that day** (library `4d3b02c`, in the lab only). Every race now has the anatomical head that only orcs and goblins
had, and capes, shawls and furs are one cloth on trunk and sleeves. Four fresh judges in two rounds saw 16 people of seven races with sides swapped.
All four prefer the new ones, two at 90 % and two at only 60 %; overall 1.5 to 2.5, 1.75 to 2.5, and twice 2 to 2.5. Over 108 bodies in a town of
every realm the new heads take 8 % fewer triangles up close (mean 10,610, was 11,499), as many far away, and the same number of bodies, so of draw
calls. Still named: furs and mantles like stuffed tubes, long thick necks, smeared lips, dark eye sockets, locks of hair like slabs.

### Snow towns, mended on 2027-01-02

The faults both judges named in the snow town, each with a cause of its own:

| Named | Cause | Mended by |
|---|---|---|
| Glaring cyan patches of ice | The ice's own colour was cyan and the light's path through it took out the red again. Its mean was `#6aa6cc`, where the far ground draws `#a3b7c1` | A nearly grey body and a weathered crust, blue only in hollows and cracks (`glacierIceBody`); a test holds near and far together |
| A hard straight seam in the snow | Snow filled the broken border of the paving to its very end, so the straight side of the ribbon showed | The snow thins out by the border's own noise (`snowedBorder`) |
| Bare bridges | Their material had no snow coat | The towns' snow coat, by the snow of the country it crosses, storm snow included |

Seen in Meroya and Nehamn (glacier) and Vikroya (tundra). A temperate street and river bridge look as before.

Two older faults, left open then, were mended later that day:

| Fault | Cause | Mended by |
|---|---|---|
| Where a street is trodden bare changed with the way the player came | The paving and the snow on houses and bridges read their noises in render space | Paving reads them in the town's own frame, the snow with the floating origin added (`placeSettlementSnow`) |
| Worn earth met the cobbles in hard straight edges | Earth slabs float up to 7 cm over a dip, above stones that lie lower, and being transparent they were drawn after them | Earth is still blended, but drawn before the stones (`PAVING_ORDER`), which now cover it whatever the heights |

Nehamn from one pose, reached from Meroya and from Vikroya: the ground of the two pictures differed by 34 of 255 on average
before and by 0.5 after. That pose is now snowed over, so the edges were looked at with the town's snow thinned in the page.

![Snow towns before and after](../../qa/interior-local-qa-2027-01-01/snow-towns-before-after.jpg)

*Meroya's street and bridge, Nehamn's and Vikroya's bridges. Before on the left, after on the right.*

The broken blocks of ice on glacier land were the same fault, worse: blue sky seen through blue ice under three more blue
tints, all of it see-through. They are now solid and made of the ground's own ice (`seracIce`).
Each was also a cone run up to one tip, which read as a crystal. They are now blocks split off along crevasses, with broken
tops and fallen pieces beside them. A group near by has 2,120 to 2,620 triangles, as a crag has; far off it has 400 to 480.

![Ice blocks before and after](../../qa/interior-local-qa-2027-01-01/ice-blocks-before-after.jpg)

*Ice blocks on the Glacier of Frostgard. Before on the left, after on the right.*

## Blind judges

Judges saw unlabelled pairs in random order and sides, and nothing of the code. Scores run from 0 to 5; 3 is a solid independent game.

| Round | Pairs | New won | Tied | Lost | Mean score, new against old |
|---|---|---|---|---|---|
| Town rooms, first look | 12 | 10 | 2 | 0 | not scored |
| Caves, first look | 12 | 4 | 5 | 3 | not scored; the caves were rebuilt after it |
| Rooms and ice, second | 10 | 8 | 2 | 0 | 2.5 against 1.7 |
| Ice caves and glacier, rebuilt (two judges) | 22 | 22 | 0 | 0 | 3.0 against 1.8 |
| The same, calmer walls and clear icicles | 11 | 7 | 1 | 3 | 2.9 against 2.8 |
| Our ice against the Stone Lab's caves (three judges) | 9 | 0 | 0 | 9 | 3.0 against 4.2 |

The clearest loss of the fifth round, the narrow passage, was mended afterwards (fine cups close by) and not judged again.

What the Stone Lab's caves have and ours lack, in the judges' words: one clear source of light with a warm answer to the cold, water that
mirrors it, and a view at the end.

![Ice caves before and after](../../qa/interior-local-qa-2027-01-01/ice-caves-before-after.jpg)

*Ice refuge: bridge, rose, vault, passage, mouth and organ. Before on the left, after on the right.*

![Room shadows off and on](../../qa/interior-local-qa-2027-01-01/room-shadows-off-on.jpg)

*Shadows on room floors and walls, off and on.*

![Townspeople before and after](../../qa/interior-local-qa-2027-01-01/townspeople-before-after.jpg)

*The same six townspeople, before on the left, after on the right. They walk, so pose and view differ.*

![Market hall floor](../../qa/interior-local-qa-2027-01-01/market-hall-floor.jpg)

![Mine with the new switches off and on](../../qa/interior-local-qa-2027-01-01/mine-off-and-now.jpg)

## Switches compared

Each switch off against all on, same seed, camera, hour and weather, in a fresh page. No arm logged an error.

- Mine: `wetRock=0`, `indoorOptics=0`, `locationQuality=low`. Without `indoorOptics` the mine is much darker (mean brightness 21 to 30
  against 37 to 45): keep it on.
- Ice refuge: `spectralIce=0`, `locationQuality=low`.
- Town rooms: `interiorShadows=0`, `interiorAir=0`, `interiorDetail=0`, `interiorTransport=0`, and `interiorMeshShadows=0` with a torch in hand.

Hours noon, 18:30 and midnight were seen in a market hall and a southern house; rain at a house; a storm at the mine, which changes
nothing inside, as it should.

## Measured

Provisional: PC in use. "On" has every interior switch on, "off" has the five of the protocol off. Two runs each.

| Place | GPU p95 on | GPU p95 off | Frame p95 on | Frame p95 off | Worst frame on / off |
|---|---|---|---|---|---|
| House, 2560 × 1440 | 6.2, 7.1 ms | 6.5, 6.7 ms | 23.6, 18.0 ms | 17.5, 17.1 ms | two over 50 ms in one run / none |
| Mine | 1.7, 1.7 ms | 1.7, 1.7 ms | | | |
| Ice refuge | | | 3.2, 3.3 ms | 3.1, 3.2 ms | 48.6, 51.3 / 31.0, 35.2 ms |
| Dwarven hall | | | 3.1, 3.3 ms | 3.2, 3.4 ms | |
| Umbra'kor | | | 2.4, 2.3 ms | 2.3 ms | |

The hall again with hand-cut stones (657,000 triangles, 30 % more), one 15 s walk in a window at `84d9576b5`: GPU p50 1.16, p95 1.55, worst
7.6 ms; frames p95 3.4, worst 33.1 ms. Its cost does not show.

Towns on the approach route at `84d9576b5`, two runs each, in a window, with other programs open:

| Town | GPU p50 | GPU p95 | Average FPS | Frames over 33 ms in 12 s |
|---|---|---|---|---|
| Hatleham, 20:00, evening air on | 3.87, 3.90 ms | 5.06, 4.69 ms | 68, 70 | 14, 10 |
| Hatleham, 20:00, `streetAir=0` | 4.01, 3.99 ms | 4.78, 4.69 ms | 69, 69 | 16, 15 |
| Meroya in snow, noon | 6.13, 6.12 ms | 8.20, 8.33 ms | 97, 96 | 5, 4 |

Evening air has no measurable cost. The long frames are not new: 24 earlier runs of this route had 13 to 70 of them and 52 to 72 FPS. They come from
outside the timed phases and from drawing, not from the GPU.

The house is the one to watch: its GPU time does not rise, but its frames spread more with everything on, and two went over 50 ms.

**Ways in and out**, mine, five rounds: no errors. Entering holds one frame of 1.7 to 1.9 s behind the loading screen, leaving at most
15 ms, and the first return to a place had frames of 72 to 396 ms. The cause of that last one was removed afterwards; the 50 ms target is
not proven. Memory stays level at 563 to 588 MB and 903 textures over the rounds.

**Readbacks in play:** rainforest, a town and the coast read nothing back from the GPU: no mapped buffer, no timestamp. The probe itself was
proven against a page that does read back.

## three.js 0.188

The game, its five labs and their type packages use 0.188.0, and only one copy is installed. Two of our workarounds became needless and went. One function
the House Lab used was replaced in three.js; its voxel comparison now gives light and coverage together. Pictures of 59 lab scenes before and after
match, except that shade outdoors in the Stone Lab is slightly deeper. GPU times of 0.188 run from the first pass to the last, so they
cannot be set beside older ones.

## Open

1. **Ice against the Stone Lab** (4.2 against our 3.0): water on the cave floor that mirrors the exit, and one warm light per hall. Give each as a
   rule of the generator, not a prop for one place.
2. **Snow on ledges** still ends like cut paper, and hoar frost reads as specks. Judges name both in every round.
3. **Dark cliffs behind the glacier front** have no form beside the ice.
4. **Mountains outside two prepared regions** are smooth walls: `automaticRegionCount` is 2, and 27 regions of Ilondar qualify. Measure the cost of more.
5. **Town rooms:** flat rugs, a blurred tabletop, flame cards through a pot, and a patch of wall in a Goriedbad bedroom that is blurred and red.
6. **Once each, not seen again:** a faint dark square in the air of the ice passage, and "Async render pipeline creation failed" for a
   basic material without a depth format.
7. **House Lab:** grass and snow grow through the floor in its goblin and Frostgard rooms.
8. **People**, all for their library. Fingers, grip, folds and hair were mended on 2027-01-02. Faces and cape collars were mended the same day.
   Open: furs like stuffed tubes, long necks, necklines with a small spike, belt pouches that show through capes; drow skin and gold were not judged again.
9. **Towns by day:** the judges want ground with more on it (ruts, litter, grass), clearer daylight, narrower and busier streets. A pale blank
   panel stands beside some barn doors, and stall fronts have stretched grain.
10. **Snow towns:** mended on 2027-01-02, not judged again; see [snow towns](#snow-towns-mended-on-2027-01-02).

## Next

1. On an idle PC: items 56–58, 110 and 112, with the house first (frames over 50 ms).
2. Light and water of the ice halls (open 1), then snow's edge (open 2).
3. The towns' ground by day (open 9), then what is left on the townspeople (open 8).
4. More prepared mountain regions, with their cost.
