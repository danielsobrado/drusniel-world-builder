# From lab scenes to biomes

What the game should take from each lab scene, and how, so that the matching biome looks as good. An analysis of 2 January
2027; nothing in the game, the labs or the settings was changed. It adds to [what is still to bring](lab-integration-todo-2027-01-02.md)
and does not repeat it. The votes it starts from are in the [biome gauntlet](../../reports/libraries/biome-gauntlet-2027-01-02.md).

Marks: **M** counted by running the game's or the lab's own code in Node, without a browser. **C** read in code or settings.
**P** seen in pictures, by one reader and not by blind critics. **S** only supposed. Costs are **S** unless marked: nothing was timed.

## In short

1. **The labs do not win by drawing more triangles.** Seventeen Valley Lab views draw 113 to 302 calls and 0.2 to 1.4 million
   triangles (M). They win by where things stand: many trees round an open floor, a full layer of plants under them, near haze, low sun.
2. **Our woods hold a third of the lab's trees and a tenth of its undergrowth** (M, C). Shrubs are already level.
3. **Part of that is a setting that does nothing.** `trees.habitat.candidateBudgetPerChunk: 320` is cut to 224, because
   `resolveForestCandidateBudget` allows at most 8 times `trees.perChunk`, which is 28 (C, M).
4. Take first: **closer trees with a closed forest edge** (adapt), **an undergrowth ring near the player** (library, baked),
   **grown conifers that carry snow on their boughs** (library, baked).

## Counted: how full a wood is

Things per 1,000 m². Game: trees and shrubs within 100 m of the places of `config/screenshots.yaml`, built by its own placement
code. Lab: inside the valley, without the trees on the hills behind it.

| Ours (M) | Trees | Shrubs | Nearest lab scenes (M) | Trees | Shrubs | Undergrowth |
|---|---|---|---|---|---|---|
| Deciduous | 4.3 | 14.7 | oak-vale / birch-water | 9.0 / 13.0 | 15.3 / 14.3 | 251 / 271 |
| Taiga | 3.5 | 13.2 | pine-road / snow-pass | 17.3 / 12.0 | 6.0 / 26.4 | 360 / 156 |
| Temperate rainforest | 3.7 | 10.7 | spruce-gorge | 18.0 | 16.2 | 421 |
| Rainforest | 3.7 | 12.2 | jungle-river / coastal-jungle | 15.0 / 13.4 | 27.0 / 6.5 | 708 / 808 |
| Wetland | 6.1 | 12.3 | cypress-fen / bog-marches | 9.0 / 5.3 | 5.4 / 1.5 | 222 / 118 |
| Savanna | 1.4 | 8.4 | acacia-plain | 3.4 | 6.8 | 94 |
| Grassland | 0.2 | 10.8 | grain-march | 1.2 | 3.4 | 22 |

Our undergrowth can be at most 24 (`groundDetails.perChunk: 400` on 16,384 m²), plus 16 pieces of `forestDebris` and, in biomes
5 and 7, 16 of `tropicalKit` (C). That is 40 to 56 against 250 to 800. It explains why 2.5 times the ground plants hardly showed: still far below the
lab, and spread over whole 128 m chunks instead of near the eye. Grass is not counted on either side.

**What holds our trees back.** One chunk at each place, trees per 1,000 m² (M):

| Setting | Deciduous | Taiga | Rainforest | Temperate rainforest |
|---|---|---|---|---|
| Now | 3.5 | 2.6 | 5.3 | 4.0 |
| `perChunk` 40, so that 320 applies | 4.1 | 3.1 | 5.1 | 4.4 |
| `perChunk` 80, 512 candidates | 5.6 | 3.8 | 7.0 | 5.4 |
| The same, species spacing × 0.7 | 7.6 | 4.1 | 10.6 | 8.2 |
| The same, species spacing × 0.6 | 8.7 | 4.3 | 12.4 | 9.3 |

Budget and spacing have to move together. The taiga hardly answers: its habitat covers only 39 % of the ground there, so its patch rows must grow too.
This ran with one stand-in tree model; the real mix may differ a little.

## Composed by hand, and what a rule can do instead

| In the lab | In an endless world |
|---|---|
| The camera starts on the floor of one valley | Nobody can be placed, but roads, camps and towns can prefer valley floors. Reference pictures should stand there too (package 0) |
| A clearing along the middle, trees closing in over 9 m, up the slopes on both sides | Glades exist and close over about the same width (`forestGlade`, S for the width). There is no wall because the wood behind them is thin and no edge plants stand in the rim |
| Water leads into the distance | `GeneratorValleys` and `RiverValley` carve valleys; plants and stones can follow the bank |
| Thirty giants placed one by one (Elenoria), 15 standing stones (golden steppe) | A rule for lone giants and stone rings by chance, distance and slope, as tors already have in `rockFormations.js` |
| One fixed low sun for each scene, 15 to 34° high | Not fixed: the day must pass. Haze and colour can work at every hour. Our noon is the weakest (sun 50°) |
| One style (`amber_wood`, `murk`, `storybook`) for each scene | Rows by biome and realm in the regional grading the game has; never a fixed filter |

## Every scene: what makes it better, and what to do

"Why ours differs" is **missing**, **off**, **low** (tuned lower) or **limit** (streaming, draws, endless world).

### Valley Lab

| Scene | What makes it better (P) | Lab code (C) | Why ours differs (C) | Take? |
|---|---|---|---|---|
| oak-vale | Oaks close over a fern floor; stream, bluebells at the edge | `plantValley.ts` habitats; `valleys.ts` | Trees, plants: low. Our oaks are the lab's already | Rules, plants |
| birch-water | White stems against dark wood, bright water | birch; `water.ts` | Birch: missing. Water: low | Birch, water rim |
| spruce-gorge | Steep sides, tall close conifers, moss and lady fern | `generateTree`, relief 44 m | Conifers: older. Relief here: 16 m in 150 m (M) | Conifers, plants |
| blossom-dell | One colour of blossom | cherry | Missing | Later, for Elenoria and villages |
| jungle-river | Three storeys: canopy, young trees, broad leaves | kapok, canopy, rainforest | Storeys: low, undergrowth limited by its cap of 256 | Trees, plants, rules |
| coastal-jungle | Palms lean over the beach | palm at water | Palms not tied to the shore: S | Rule for shore trees |
| acacia-plain | Flat crowns against low sun, termite mounds, long grass | acacia; elevation 15° | Low: 1.4 trees to 3.4 | Trees, mounds |
| snow-pass | Snow lies on each bough in thick pads | `trees/snowPads.ts` | Missing: colour on leaves only (`canopySnow.js`) | Yes, first rank |
| cypress-fen | Cypresses in still water, cattails along it | cypress, `water.ts` | Cattails only in biome 12's pools; cypress missing | Cypress, cattails |
| long-vale, great-pass | Ridge behind ridge, each paler | `air/valleyHaze.ts`, `plantBackdrop.ts` | Haze tuned for 2,200 m; the lab's works from 20 to 105 m | Haze as a mid range |
| elenoria-eternal-woods | Few but huge ivy-clad trees, light through a gap | placed by hand | Missing | Rule for giants; not the placing |
| frostgard-pine-road | A dark corridor of pines, straw and ruts in snow | pine, straw plants, `path.ts` | Trees: low. Straw: missing | Pines, straw, verge |
| frostgard-fjord | Cliffs in dark water, northern lights | `looks/crags.ts`, `looks/ice.ts`, `auroraRibbon` | Aurora only in ice locations (`LocationSky.js`) | Aurora; cliffs from stones |
| wyrmreach-gray-crust | Ash crust broken in plates | `wyrmreach_crust_heave` | Missing | Realm row, later |
| wyrmreach-black-garden | Dead trees, lanes of glow | fungus and dead trees | Missing | Realm row, later |
| wyrmreach-storm-coast | Stacks and tilted beds, surf at their foot | `headland.ts`, `breakers.ts` | Sea is rich already; rock forms missing | Forms, not the sea |
| grukmar-bog-marches | Trees in mirror water, duckweed, green fog | bog_cypress, `murk`, rafts | Trees close to equal; duckweed missing | Duckweed, trees |
| lumeshire-grain-march | Wheat to the knee, poplars in a row | poplar, hedges | Poplar missing; rows are a town matter | Poplar at roads |
| umbrakor-fungus-deep | Glow in layers | fungus plants | Cavern city has its own kit | Plants only, by the older list |

### Stone Lab

| Scene | What makes it better (P) | Why ours differs | Take? |
|---|---|---|---|
| hero-cliff, high-country, mountain-hamlet | One great mass with ledges; snow only on top | Our formations are boulders scaled 4.5–8.5 times (`rockFormations.js`, C) | Yes: formations |
| red-basin, wind-arches | Bedded red rock, arches, pale pillars behind | Badlands have relief but no free forms (`CanyonRelief.js`, C) | Yes: formations |
| basalt-columns | Clear order, broken pieces at the foot | Missing | Yes: coast and Wyrmreach |
| glacier-field | Blue blocks, snow caps | Glacier is shaded ground (`GlacierIceShading.js`, C) | Yes: ice blocks |
| moss-terrace | Moss as a thick quilt on ledges | Our moss coat is a surface | Form yes; moss stays with our coat |
| Skylines behind them | Three rows of pale shapes | Ours is real far land | No: a painted ring cannot follow a real map |
| azure-lake, giant-beams, snowy-ice-hall | Crystal and ice halls | Locations, not biomes | Older list |
| winter-camp | Evening haze over snow | As haze above | With the haze |

### Texture, House and NPC Labs

| Scene | What makes it better (P) | Take? |
|---|---|---|
| golden-steppe | About 590,000 blades in one view (C), low light through them, two giant stones | Light through blades, and standing stones as a formation. Not the blade count |
| meadow, pinewood | Soft far firs, shafts, fern beds, one clear subject | Same recipe as the valleys: packages 1, 2, 4 |
| drowned-wood | Ribbed trunks, hanging moss, green mist | Hanging moss on swamp trees; lab first, as its scene builds it by hand |
| frozen-north, winter-cabin | Blue shade, warm lamps, soft drifts | Drifts round trunks: adapt, small. Lamps we have |
| cinder-land | Lava cracks light the ground | Later, Wyrmreach surface row |
| mist-isles | A sea of cloud between spires | No: one composed place |
| open-sea | One tall stack, gulls | Stack by package 6. Not the sea |
| garden, jetty, village-lane | Props and paving | Town lists, not biomes |
| House Lab: cottage, courtyard, villages | Even meadow with flowers, two rows of soft far ridges | Flowers are in already. Nothing new for the land |
| NPC Lab: creatures, plazas | Nothing of the land itself | Animals give life, not land quality; older list |

## By biome

Routes: **import** the library and bake to files, **adapt** a rule or formula into the owner we have, **copy** as it is.
No row needs a plain copy. Triangles are the lab's own levels 1 and 2 of one seed (M).

| Biome (id) | From | Take | Route | Goes into | Cost | Gain |
|---|---|---|---|---|---|---|
| Deciduous (6) | oak-vale, birch-water | Density and forest wall | Adapt | `trees.species`, `trees.perChunk`, `forestGlade` | About 2.5 × trees | Large |
| | | Birch | Import, bake | `config/valleys-trees.yaml`, `assets.treeVariants` | 7,008 / 1,996 triangles, 2 textures of 512 px | Medium |
| | | Lady fern, bracken, bluebells, mossy stump, toadstools | Import, bake | `groundDetailVariants`, near ring | 2,200–4,000 each at level 1: needs level 2 | Large |
| Taiga (9) | pine-road, snow-pass | Spruce, pine with snow pads | Import, bake | As birch, plus a snow switch | Spruce with snow 12,920 / 2,880; pine 2,758 / 856 | Large |
| | | Wider patches, moss, lingonberry, straw | Adapt; bake | `habitat.profiles.9`; plants | As above | Large |
| Temperate rainforest (8) | spruce-gorge | Fir and spruce, lady fern, moss cushions, oxalis | Import, bake | As above | Fir 8,576 / 1,868; moss cushion 7,616, too heavy at level 1 | Large |
| Rainforest (7), seasonal (5) | jungle-river, coastal-jungle | Kapok, canopy, rainforest trees; young ones as shrubs | Import, bake | `assets.treeVariants`, `bushes` | 3,392 / 958; 2,502 / 662; 4,084 / 1,210 | Large |
| | | Undergrowth, elephant ear, tree fern | Import, bake | `tropicalKit`, near ring | 448; 2,025; 8,362 | Large |
| Savanna (3) | acacia-plain | Acacia, mounds; bank plants at pools | Import, bake | Trees, debris, `aquaticPlants` | 6,302 / 1,790 | Medium |
| Grassland (4) | meadow, grain-march | Light through blades, low haze, poplars at roads | Adapt; bake | Meadow material; trees | A few instructions a pixel | Medium |
| Wetland (12) | cypress-fen, bog-marches | Cypress, bog cypress, duckweed, sedge | Bake; adapt duckweed | Trees; water material | 5,408 / 1,578; one texture read | Medium |
| Coast (0) | storm-coast, open-sea | Stacks, basalt, bedded cliffs; wet line | Import, bake | Formations by shore and slope | See package 6 | Large |
| Desert (1, 2), badlands (32) | red-basin, wind-arches | Pillars, arches, ledges | Import, bake | Formations | See package 6 | Large |
| | | Dunes | None | `DesertDunes.js`, begun today by another session | – | – |
| Tundra (10), mountains | high-country, hero-cliff | Tors, cliffs with snow on ledges | Import, bake | Formations | See package 6 | Medium |
| Glacier (11) | glacier-field, fjord | Ice blocks; northern lights | Bake; adapt | Formations; sky owner | One sky layer at night | Medium |

## Work packages, in order

Every package has a switch. It is judged by three fresh blind critics under the [protocol](lab-integration-visual-gauntlet-2026-12-30.md):
against our former look and against the lab, at the same pose, at a second place, and on a second seed. Each timing run becomes an item of the
[long-run queue](../../queue/long-run-queue-2027-01-02.md) when its package lands: A B B A A B B A, same `--warmup`.

### 0. Fair views (S)

Our pictures stand on open hills at noon; the lab's on a valley floor in low sun. Add a second row for each biome to `config/screenshots.yaml`, its place found
by a rule (most trees round an open floor, water within 40 m) at 8:00 or 17:00. Keep the old rows. This changes no game look;
it shows how much of the gap is the view. No timing.

### 1. Trees stand closer and close round clearings (S–M) · adapt

- Mend the budget: raise `trees.perChunk`, or let `candidateBudgetPerChunk` rule alone and fail loudly when it is cut.
- Species spacing × 0.6 to 0.7 by biome, as rows; patches of biome 9 wider; the glades stay
  where they are, with edge shrubs and the closest trees in their rim.
- **Target:** at least 8 trees per 1,000 m² in woods 6, 7 and 8, and 10 in the taiga, counted by a test on three seeds.
- **Cost:** up to 2.5 times the trees. Near meshes weigh most; the impostor ring has five chunks. If it is too slow, bring the impostors nearer before thinning the wood.
- **Risks:** walking and fighting space, trees before town views (`npm run audit:placement`), dark floors. The far canopy must thicken alike, or a line shows.
- **Timing:** forest routes of `qa:perf` and a flight over a wood; compare near tree triangles, draws and chunk build time.

### 2. Undergrowth near the player (M) · import, baked

- Not more plants a chunk, but a ring: whole density to about 30 m, gone at 45 m, in cells of 16 m, owned by the ground detail layer.
  At 250 per 1,000 m² that is about 700 plants within 30 m, against 37,000 if the nine chunks the layer keeps were all filled.
- Lab plants the game lacks, at level 2, by `npm run bake:detail-levels`; where both have one, critics choose.
- Habitat as in `planting.ts`: shade, light, edge, water, verge. Patches of one kind, not an even mix.
- **Cost:** 0.3 to 0.7 million triangles and one draw for each kind and pass; at most 8 kinds a biome. Leaf overdraw is the real risk.
- **Timing:** item 119's routes again, standing and walking, because cells change every few metres.

### 3. Grown conifers with snow on their boughs (M) · import, baked

- Spruce, fir and pine from the library through the chain that made the oaks, two trees a kind, `valleysBiomes: [6, 8, 9]`.
- Snow pads are geometry, marked in the leaf `uv.x` from 4 up, and the lab melts them by a uniform (C). Our export keeps uv,
  so our leaf material must learn that mark.
  Impostors need a snowy and a bare bake: about twice the atlas share of these kinds.
- **Cost:** level 1 spruce with snow is above the 6,500 cap; use level 2 (2,880) and raise it only if critics see it. Pads add about a quarter.
- **Risks:** a jump between mesh and impostor; snow on roofs of green trees when it thaws.
- **Timing:** taiga in snow and in summer, and a walk over the line where meshes become impostors. Flicker check on the taiga.

### 4. Haze in the middle distance and softer light (S) · adapt

- From `valleyHaze.ts`: clear to 20 m, grows to about 105 m, warm to the sun and blue away, never above 90 %, so ridges stay apart.
  Add it as a mid range of the sun haze we have, as rows by biome and hour; never a second fog.
- **Wait for the session that is changing `sunHaze.js` and `HorizonMaterial.js` today.** Its change mends the flat pale mountain.
- Try the soft background off at the same time: it blurs from 26 m and hides the depth the haze would show (S).
- **Cost:** some instructions in every fogged pixel, no texture. **Timing:** any view, GPU time only.

### 5. Still water and its bank (M) · adapt, plants baked

- A mirror exists and is on (planar and cube, C). What lacks is the lab's rim, `(1 − cos)^4.2 · 0.92 + 0.035`: ours rises with the
  fifth power from 0.02 and is cut by 0.85. Looking 30° down the lab mirrors 8.5 % and we 4.3 %; 6° down, 63 % and 51 % (C).
  So the rim alone is a modest gain, and the bank counts for more.
- Take the rim, the bed that shows at the edge, the wet dark line and duckweed. Cattails, sedge and lily pads along every still bank, not only in biome 12.
- Mend first, as faults: the dotted pattern on near water, and the savanna pool's bare rim.
- **Cost:** no new pass. **Risk:** the ocean gates; keep this to inland water. **Timing:** the lake and savanna pool views.

### 6. Large stone forms (L) · import, baked

- Hero cliff, tor, basalt, red basin, arches, pillars, canyon wall and ice, as rows by biome, slope and shore beside `config/stone-lab-rocks.yaml`.
- **Cost:** 60,000 to 213,000 triangles each at full detail (M), and 1 to 7 s to make, so never at run time. Bake about 15,000 near and 2,000 far. Collision comes with the pack.
- Seated by asking the ground at every foot point; refused where slope, road, town or water forbids.
- **Timing:** coast, badlands and mountain routes; count rock triangles.

### 7. Rainforest in storeys (M) · import, baked

Kapok, canopy and rainforest trees over young ones and broad leaves, after packages 1 and 2 show what the floor can bear. **Timing:** the rainforest route, where overdraw is worst.

### 8. Trees of the other biomes (M) · import, baked

Birch, acacia, cypress, bog cypress, willow and poplar, one biome at a time, as package 3. **Timing:** one route for each.

### 9. Northern lights in the open world, drifts round trunks (S) · adapt

The game's aurora of `LocationSky.js` moves to the sky owner, with the lab's ribbon as the look to match. **Timing:** a night view in Frostgard.

## Not to take

- **`ValleyWorld`, `ValleyScene`, the lab's sky, terrain, grass and billboards.** They hold one valley; ours streams without end. Settled before, and the code agrees.
- **The lab's water mesh and its walk over ground and canopy maps for reflections.** It needs a map of the whole valley. We draw a real mirror.
- **The lab's sea.** Ours has swell, surf and spray. The coast lacks rock and a visible water line, not waves (the shelter of our picture's place is S).
- **Painted skylines** of the Stone, Texture and House Labs, and far trees as pictures on a ring. They contradict the map.
- **590,000 grass blades in one view**, and level 0 trees of 50,000 to 128,000 triangles.
- **Fixed sun and one-scene styles.** They would break the day, the weather and the fights.
- **More debris and plants spread over whole chunks.** Tried, and hardly seen.
- **Snow and moss of the Stone Lab as coverage.** Our coats own that; only forms come over.

## Where this differs from the older lists

- [What is still to bring](lab-integration-todo-2027-01-02.md) puts animals first, trees of other biomes fourth and undergrowth eighth. For the look of the land
  undergrowth and conifers come first and animals do not count. Its order may still be right for other goals.
- It says the game lacks fallen logs, stumps and toadstools. `forestDebris` has logs, stumps, snags, moss mounds and fungi in biomes 5 to 9 and 12 (C).
  They are sparse: a log has a weight of 0.05 to 0.06. Compare before replacing them.
- It lists pictures of single things. Two of the largest gains here, density and habitat, are rules that no list of assets names.
- The [Valleys track](lab-integration-valleys-2026-12-30.md) waits for the look of items 97 and 105 before more species. Package 1 need not wait, as it brings no new asset.

## Wording proposed for `AGENTS.md`, "Labs and rules"

No package needs a second copy of a mesh or texture, so that ban can stay. But packages 1, 4, 5 and 9 adapt rules and shaders that are
neither small nor exported, which today's text does not clearly allow. Proposed, for the user to decide, in place of its last two sentences before "Everything must fit":

> The labs are our own code and exist for this game, so anything in them may be taken, by the route that suits it. Shapes, textures and grown plants are
> imported from the library or baked from it, never kept here as a second version. A rule, formula or shader that must live in an owner the game already has
> may be copied or adapted there, with a comment that names the lab, the file and its commit. When the same rule is then changed on one side, say so in the other.

## How it was checked, and what was not

- The lab code was read at the pinned versions or the labs' `main`, and the Valley Lab pictures were taken by its own tool. Our pictures are those of `screenshots/0.11/`.
- Counts: `TreeManifestStore`, `StylizedBushView` and `generateValley`, on one game seed and the lab's own seeds. Repeat on two more seeds before tuning.
- Lab plant and tree numbers are its level 1, or levels 1 and 2 where two are given.
- **Not checked:** frame times, overdraw, texture memory in use, whether the mirror had been captured in our savanna picture, the cause of the tundra's hard crease,
  and how exposed the storm coast's place is.
