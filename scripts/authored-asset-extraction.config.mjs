const source = (key, input, outputDir, exports) => ({
  key,
  input,
  outputDir,
  exports,
});

const eachChild = ({
  parent,
  include = null,
  exclude = null,
  prefix,
  scale = 1,
  publishDir = null,
  publishIndices = null,
  textureSize = undefined,
  height = undefined,
  triangles = undefined,
  sloppy = false,
}) => ({
  eachChildOf: parent,
  include,
  exclude,
  prefix,
  scale,
  publishDir,
  publishIndices,
  textureSize,
  height,
  triangles,
  sloppy,
});

const grouped = ({
  name,
  roots,
  scale = 1,
  publishDir = null,
  simplifyRatio = undefined,
  simplifyError = undefined,
  textureSize = undefined,
  height = undefined,
  triangles = undefined,
  sloppy = false,
}) => ({
  name,
  roots,
  scale,
  publishDir,
  simplifyRatio,
  simplifyError,
  textureSize,
  height,
  triangles,
  sloppy,
});

/**
 * Offline curation manifest for multi-object source GLBs.
 *
 * `outputDir` is the complete non-runtime library. `publishDir` is optional and
 * receives byte-identical copies only for assets deliberately selected by the
 * runtime. Showroom ground, water, lights, atlas cards and repeated placements
 * are intentionally not exported.
 */
export const AUTHORED_ASSET_EXTRACTIONS = Object.freeze([
  source(
    'low-poly-tree-scene',
    'assets/trees/low_poly_tree_scene_free.glb',
    'assets/extracted/trees/low-poly-tree-scene',
    [
      eachChild({
        parent: 'GLTF_SceneRootNode',
        include: '^Bark',
        prefix: 'tree',
        publishDir: 'public/assets/trees/tree-scene',
        // One dense-crown and one open-crown geometry. Verified by comparing
        // rotation- and scale-invariant shape signatures (surface area / height²
        // plus vertex counts): the other 21 exports are exactly two meshes —
        // tree-02 repeated 14 times and tree-03 repeated 8 times — differing only
        // by node transform, which the scatter already randomises. tree-01 is a
        // third geometry but carries no leaf material, so the tree loader's
        // trunk+leaf contract rejects it.
        publishIndices: [1, 2],
      }),
      // Two 50/80-triangle grass shapes. `grass-dense` covers a 2.9 m footprint
      // for 80 triangles, which is the cheapest broad ground cover in the
      // library; the runtime scales both down to tuft size. They inherit the
      // tree scene's 1024 px atlas, which for a knee-high tuft is 900 KiB of
      // download after KTX2 — hence 256.
      grouped({
        name: 'grass-small',
        roots: ['Grass_B_Low_Small_1'],
        publishDir: 'public/assets/ground/tree-scene',
        textureSize: 256,
      }),
      grouped({
        name: 'grass-dense',
        roots: ['Grass_B_Low_Dense_2'],
        publishDir: 'public/assets/ground/tree-scene',
        textureSize: 256,
      }),
    ],
  ),
  source(
    'low-poly-forest-pack',
    'assets/trees/low_poly_forest_tree_pack.glb',
    'assets/extracted/trees/low-poly-forest-pack',
    [
      eachChild({
        parent: 'RootNode',
        include: '^Rocks(?:\\.\\d+)?$',
        prefix: 'rock',
        publishDir: 'public/assets/rocks/forest-pack',
        publishIndices: [1, 3, 5, 7],
      }),
      grouped({
        name: 'tree-wide-01',
        roots: ['Tree_Branches_01.001', 'Tree_Trunk_01'],
        publishDir: 'public/assets/trees/forest-pack',
      }),
      // Genuinely distinct silhouettes, not transforms of tree-wide-01: their
      // shape signatures are 12.57 and 7.99 against its 8.51. Two more conifer
      // crowns for 630 and 624 triangles.
      grouped({
        name: 'tree-wide-02',
        roots: ['Tree_Branches_01', 'Tree_Trunk_01.001'],
        publishDir: 'public/assets/trees/forest-pack',
      }),
      grouped({
        name: 'tree-wide-03',
        roots: ['Tree_Branches_01.002', 'Tree_Trunk_01.002'],
        publishDir: 'public/assets/trees/forest-pack',
      }),
      grouped({
        name: 'tree-narrow-01',
        roots: ['Tree_Branches_02', 'Tree_Trunk_02'],
        publishDir: 'public/assets/trees/forest-pack',
      }),
    ],
  ),
  source(
    'stylized-oak',
    'assets/trees/stylized_tree.glb',
    'assets/extracted/trees/stylized-oak',
    [
      // 182 154 triangles as authored — 40x the next-heaviest runtime tree, and it
      // scatters into the near band alongside up to 72 accepted trees per chunk
      // over a 3x3 window. So it does need decimating. But the two roots respond to
      // `simplifyRatio` in completely different ways, and a single ratio cannot
      // balance them:
      //
      //   ratio  leaves (`oak 01`)   branches (`oak 01.001`)
      //   0.05    2 982   ( 5.0%)     59 901  (48.9%)
      //   0.15    8 946   (15.0%)     59 888  (48.9%)
      //   0.30   17 894   (30.0%)     64 436  (52.6%)
      //   0.60   35 790   (60.0%)     80 777  (65.9%)
      //
      // The leaves are 29 826 independent quad cards, so they track the ratio
      // exactly — the simplifier just deletes whole cards. The branches are open
      // ended limb cylinders whose every rim is a border edge, and meshopt will not
      // collapse borders, so they floor at ~48.9% until the ratio climbs past 0.55.
      // Neither `simplifyError` (swept 0.02–0.40: moves branches by 456 triangles
      // in total) nor a `weld()` pass shifts that floor.
      //
      // This previously ran at 0.05, on the stated belief that the leaves were what
      // survived decimation worst. The measurements say the reverse: the crown is
      // the only thing that decimates, and at 0.05 it kept 1 491 of 29 826 leaf
      // cards over a 15.6 m canopy, which rendered as a bare branch skeleton with
      // sparse specks. The saving was illusory too — the branches cost ~59 900
      // triangles whatever this is set to, so 0.05 bought almost nothing and paid
      // for it with the entire crown.
      //
      // 0.30 is the knee: 6x the foliage for 31% more triangles than the broken
      // setting. Check `npm run validate:extracted-assets`, which now fails if the
      // two parts diverge like this again.
      //
      // Offline only: savanna, the last biome that drew it, wears the Blender-built
      // acacias (tools/blender/savanna_trees) at 1 400-2 200 triangles.
      grouped({
        name: 'stylized-oak',
        roots: ['oak 01', 'oak 01.001'],
        scale: 14,
        simplifyRatio: 0.3,
        simplifyError: 0.02,
      }),
    ],
  ),
  source(
    'ruined-rock-fence',
    'assets/rocks/ruined_rock_fence.glb',
    'assets/extracted/rocks/ruined-rock-fence',
    [
      eachChild({
        parent: 'RootNode',
        include: '^\\d+_lp$',
        prefix: 'stone',
        scale: 0.01,
        publishDir: 'public/assets/rocks/ruined-fence',
        publishIndices: [0, 2, 5, 7],
      }),
    ],
  ),
  source(
    // grass-test's rock pack, as prepared by scripts/prepare-donor-rock-assets.mjs.
    // The boulders are placed whole from the pack (rockVariants); only its four
    // pebble shapes, which the donor strews along paths (MeadowDetails), are
    // extracted as ground detail, in donor units (the pack's own 0.01 node scale
    // is already in the baked transform).
    'donor-rock-pebbles',
    'assets/runtime-sources/rocks/donor/rocks.glb',
    'assets/extracted/rocks/donor-pebbles',
    [
      // One file, four prototype groups: the four share one painted-stone
      // texture, which a file each would download and install four times.
      // 256 px, since the largest is a quarter of a metre across.
      grouped({
        name: 'pebbles',
        roots: ['SM_Rocks_06', 'SM_Rocks_07', 'SM_Rocks_10', 'SM_Rocks_11'],
        publishDir: 'public/assets/rocks/donor',
        textureSize: 256,
      }),
    ],
  ),
  source(
    'stylized-grass',
    'assets/grass/stylized_grass.glb',
    'assets/extracted/ground/stylized-grass',
    [
      // The 32- and 96-triangle source shapes the clumps are built from. They
      // are the sparse end of the ground-cover range: a single blade and a
      // three-blade sprig for thin taiga, tundra and desert cover.
      eachChild({
        parent: 'RootNode',
        include: '^Grass:(?:Grass_Master|ShapeVariantGRP)$',
        prefix: 'source',
        scale: 0.04,
        publishDir: 'public/assets/ground/stylized-grass',
      }),
      eachChild({
        parent: 'RootNode',
        include: '^Grass:(?:Clump01GRP|Ckump02GRP|Ckump03GRP)$',
        prefix: 'clump',
        scale: 0.04,
        publishDir: 'public/assets/ground/stylized-grass',
      }),
    ],
  ),
  source(
    // Sketchfab "Free Pack - Stylized Grass" (CC BY 4.0): nine tufts on one
    // cutout texture. The fuller six go out as one file of six prototype
    // groups, so the texture downloads once.
    'free-stylized-grass-pack',
    'assets/grass/free_pack_-_stylized_grass.glb',
    'assets/extracted/ground/free-stylized-grass',
    [
      grouped({
        name: 'tufts',
        roots: ['SM_Grass_04', 'SM_Grass_05', 'SM_Grass_06', 'SM_Grass_07', 'SM_Grass_08', 'SM_Grass_09'],
        height: 0.42,
        textureSize: 512,
        publishDir: 'public/assets/ground/free-stylized-grass',
      }),
    ],
  ),
  source(
    // Sketchfab "Grass pack lowpoly game-ready" (CC BY 4.0): fresh, dry and
    // aged short tufts and tall reeds. Its showroom ground and scale figure
    // are not exported.
    'lowpoly-grass-pack',
    'assets/grass/grass_pack_lowpoly_game-ready.glb',
    'assets/extracted/ground/lowpoly-grass-pack',
    [
      grouped({
        name: 'short-fresh',
        roots: ['Grass main fresh', 'Grass main fresh.001', 'Grass main fresh.002'],
        height: 0.32,
        textureSize: 512,
        publishDir: 'public/assets/ground/lowpoly-grass-pack',
      }),
      grouped({
        name: 'short-dry',
        roots: ['Grass main dry', 'Grass main dry.001', 'Grass main aged', 'Grass main aged.001'],
        height: 0.32,
        textureSize: 512,
        publishDir: 'public/assets/ground/lowpoly-grass-pack',
      }),
      grouped({
        name: 'tall',
        roots: ['Grass tall high', 'Grass tall high.001', 'Grass tall low'],
        height: 0.95,
        textureSize: 512,
        publishDir: 'public/assets/ground/lowpoly-grass-pack',
      }),
    ],
  ),
  source(
    // Sketchfab "Lowpoly Fall Foliage Pack" (CC BY 4.0): dead grass, a curly
    // weed and two dead sunflowers for dry and autumn ground.
    'fall-foliage-pack',
    'assets/grass/lowpoly_fall_foliage_pack.glb',
    'assets/extracted/ground/fall-foliage',
    [
      grouped({
        name: 'dead-grass',
        roots: ['DeadGrass1', 'DeadGrass2', 'DeadGrass3'],
        height: 0.6,
        textureSize: 512,
        publishDir: 'public/assets/ground/fall-foliage',
      }),
      grouped({
        name: 'dry-weeds',
        roots: ['CurlyWeed1', 'DeadSunflower2', 'DeadSunflower3'],
        height: 0.9,
        textureSize: 256,
        publishDir: 'public/assets/ground/fall-foliage',
      }),
    ],
  ),
  source(
    'weeds-and-grass',
    'assets/grass/weeds_and_grass.glb',
    'assets/extracted/ground/weeds-and-grass',
    [
      grouped({
        name: 'grass-plant-brown',
        roots: ['Grass plant brown'],
        scale: 2.2,
        publishDir: 'public/assets/ground/aquatic',
      }),
      grouped({
        name: 'grass-plant-green',
        roots: ['Grass Plant green'],
        scale: 2.2,
        publishDir: 'public/assets/ground/aquatic',
      }),
      grouped({
        name: 'weed-01',
        roots: ['weed.001'],
        scale: 2.2,
        publishDir: 'public/assets/ground/aquatic',
      }),
      grouped({
        name: 'weed-02',
        roots: ['weed.000'],
        scale: 2.2,
        publishDir: 'public/assets/ground/aquatic',
      }),
      // Tall 45–115 triangle blades. 01/03 carry Green_Grass and 04/05 the same
      // shapes in Brown_Grass, which is what lets a savanna be dry and a
      // grassland lush without a second geometry. 02 mixes both materials.
      // These already extract at metre scale (1.52 m blades, 0.25 m blossoms),
      // so they keep the default 1 and the runtime `scale` sizes them per biome.
      grouped({
        name: 'grass-blade-01',
        roots: ['Grass Blade'],
        publishDir: 'public/assets/ground/weeds',
      }),
      grouped({
        name: 'grass-blade-02',
        roots: ['Grass Blade.002'],
        publishDir: 'public/assets/ground/weeds',
      }),
      grouped({
        name: 'grass-blade-03',
        roots: ['Grass Blade.003'],
        publishDir: 'public/assets/ground/weeds',
      }),
      grouped({
        name: 'grass-blade-04',
        roots: ['Grass Blade.004'],
        publishDir: 'public/assets/ground/weeds',
      }),
      grouped({
        name: 'grass-blade-05',
        roots: ['Grass Blade.005'],
        publishDir: 'public/assets/ground/weeds',
      }),
      grouped({
        name: 'flower-01',
        roots: ['Flower'],
        publishDir: 'public/assets/ground/weeds',
      }),
      grouped({
        name: 'flower-02',
        roots: ['Flower.001'],
        publishDir: 'public/assets/ground/weeds',
      }),
    ],
  ),
  source(
    'clover',
    'assets/grass/clover_grass.glb',
    'assets/extracted/ground/clover',
    [
      grouped({
        name: 'clover',
        roots: ['foli', 'trunks'],
        scale: 0.004,
      }),
    ],
  ),
  source(
    'lotus',
    'assets/grass/lotus.glb',
    'assets/extracted/ground/lotus',
    [
      eachChild({
        parent: 'GLTF_SceneRootNode',
        include: 'Lotus',
        prefix: 'lotus',
        scale: 4,
        publishDir: 'public/assets/ground/aquatic',
        publishIndices: [3, 10],
      }),
    ],
  ),
  source(
    'simple-grass-chunks',
    'assets/grass/simple_grass_chunks.glb',
    'assets/extracted/ground/simple-grass-chunks',
    [
      // Only the three sub-40-triangle shapes are publishable. chunk-02 (52 188
      // triangles), chunk-08 (18 478), chunk-04 (4 551) and chunk-03 (2 681) are
      // ground patches whose cost was already measured and rejected for ambient
      // streaming; they stay offline for deliberate placed scenery.
      eachChild({
        parent: 'RootNode',
        prefix: 'chunk',
        publishDir: 'public/assets/ground/grass-chunks',
        publishIndices: [0, 4, 5],
        // 7-37 triangle sprigs. At 1024 px their textures dwarfed the geometry
        // by four orders of magnitude — chunk-01 published at 1.2 MiB.
        textureSize: 256,
      }),
    ],
  ),
  // --- Sketchfab furnishings (CC BY 4.0; credits in assets/README.md) --------
  // Split into single pieces, grounded, sized to real metres and cut to a
  // per-role triangle budget. Not published: the room furnishings pack
  // (tools/blender/interior_props, `npm run build:interior-furnishings`) bakes
  // them into one atlas. Budgets follow the scanned room props (60-400 for
  // small wares) and the measured cost of a furnished town: hundreds of rooms.
  source('interior-bed', 'assets/props/interior/wooden_bed.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bed', roots: ['Sketchfab_model'], height: 1.05, triangles: 400, textureSize: 512 }),
  ]),
  source('interior-closet', 'assets/props/interior/old_closet.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'closet', roots: ['Sketchfab_model'], height: 1.9, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-drawer', 'assets/props/interior/medieval_drawer.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'drawer', roots: ['Sketchfab_model'], height: 1.05, triangles: 300, sloppy: true, textureSize: 512 }),
  ]),
  source('interior-cabinet', 'assets/props/interior/wood_cabinet.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'cabinet', roots: ['Cabinet_0202'], height: 1.8, textureSize: 512 }),
  ]),
  source('interior-bar', 'assets/props/interior/worn_medieval_bar.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bar', roots: ['Sketchfab_model'], height: 1.1, textureSize: 512 }),
  ]),
  source('interior-table-long', 'assets/props/interior/medieval_table_free.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'table-long', roots: ['Sketchfab_model'], height: 0.78, triangles: 400, textureSize: 512 }),
  ]),
  source('interior-table-old', 'assets/props/interior/old_wooden_table.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'table-old', roots: ['Sketchfab_model'], height: 0.78, textureSize: 512 }),
  ]),
  source('interior-church-bench', 'assets/props/interior/church_bench.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'church-bench', roots: ['Sketchfab_model'], height: 1.0, triangles: 500, textureSize: 512 }),
  ]),
  source('interior-bench', 'assets/props/interior/wooden_bench.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bench', roots: ['Sketchfab_model'], height: 0.45, textureSize: 512 }),
  ]),
  source('interior-chair', 'assets/props/interior/savonarola_chair.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'chair', roots: ['Sketchfab_model'], height: 0.95, triangles: 500, sloppy: true, textureSize: 512 }),
  ]),
  source('interior-bookcases', 'assets/props/interior/wooden_bookcases_with_books.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bookcase-tall', roots: ['Victorian Bookcase Tall'], height: 1.9, triangles: 700, sloppy: true, textureSize: 512 }),
    grouped({ name: 'bookcase-low', roots: ['Victorian Bookcase Small'], height: 1.2, triangles: 450, sloppy: true, textureSize: 512 }),
  ]),
  source('interior-library-shelf', 'assets/props/interior/library_wooden_-_18mb.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'library-shelf', roots: ['01'], height: 2.1, textureSize: 512 }),
  ]),
  source('interior-tall-shelf', 'assets/props/interior/tall_wooden_medieval_shelf.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'tall-shelf', roots: ['Tall_Shelf_Group_1_low'], height: 2.0, triangles: 700, textureSize: 512 }),
  ]),
  source('interior-cauldron', 'assets/props/interior/old_forged_fire_cauldron.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'cauldron', roots: ['Sketchfab_model'], height: 0.62, triangles: 400, textureSize: 512 }),
  ]),
  source('interior-candles', 'assets/props/interior/candles_-_low_poly.glb', 'assets/extracted/props/interior', [
    // The wax only: the room draws its own flames (HearthFire), lit by the plan's candle light.
    grouped({ name: 'candles', roots: ['Retopo_Candle.001', 'Retopo_Candle.002', 'Retopo_Candle.003'], height: 0.2, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-wall-candle', 'assets/props/interior/wall_candle.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'wall-candle', roots: ['Sketchfab_model'], height: 0.36, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-books', 'assets/props/interior/12_old_books.glb', 'assets/extracted/props/interior', [
    // Three of the twelve, a thick, a thin and a tall binding; already in metres.
    eachChild({ parent: 'RootNode', include: '^Book(?:1|6|9)$', prefix: 'book', textureSize: 512 }),
  ]),
  source('interior-open-book', 'assets/props/interior/medieval_open_book_1.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'book-open', roots: ['Sketchfab_model'], scale: 0.2, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-scroll', 'assets/props/interior/old__ancient_scroll.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'scroll', roots: ['Sketchfab_model'], scale: 0.01, triangles: 200, textureSize: 512 }),
  ]),
  source('interior-mirror', 'assets/props/interior/mirror.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'mirror', roots: ['Sketchfab_model'], scale: 0.01, textureSize: 512 }),
  ]),
  source('interior-ottoman', 'assets/props/interior/ottoman_pillow_and_carpets.glb', 'assets/extracted/props/interior', [
    // The carpet and its cushions keep their authored arrangement at one scale.
    grouped({ name: 'carpet', roots: ['Tapis'], scale: 0.003, textureSize: 1024 }),
    grouped({ name: 'cushions', roots: ['Coussins'], scale: 0.003, textureSize: 512 }),
  ]),
  source('interior-lights', 'assets/props/interior/mega_lights_pack.glb', 'assets/extracted/props/interior', [
    // Geometry only. Their light stays the plan's virtual candle and fire
    // (RoomPlan.lightsOf): no scene light is ever added for a fixture.
    grouped({ name: 'lantern', roots: ['SM_Lantern_003'], height: 0.45, triangles: 300, textureSize: 512 }),
    grouped({ name: 'brazier', roots: ['SM_Brazier_007'], height: 0.95, triangles: 400, textureSize: 512 }),
    grouped({ name: 'torch-stand', roots: ['SM_Torchlight_006'], height: 1.75, triangles: 400, textureSize: 512 }),
  ]),
  source('interior-vessels', 'assets/props/interior/vessel_pack.glb', 'assets/extracted/props/interior', [
    // Four of the forty-one, by silhouette: a squat jar, a tall flask, a small
    // pot and a round-bellied jug. The pack is modelled in tenths of a millimetre.
    eachChild({ parent: 'RootNode', include: '^(?:Plane\\.005|Plane\\.011|Plane\\.023|Circle)$', prefix: 'vessel', scale: 0.0004, textureSize: 512 }),
  ]),
  source('interior-chests', 'assets/props/treasure_chests_asset_pack.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'chest-01', roots: ['Chest1_closed'], height: 0.6, triangles: 450, textureSize: 512 }),
    grouped({ name: 'chest-02', roots: ['Chest3_closed'], height: 0.66, triangles: 450, textureSize: 512 }),
  ]),
  source('interior-door', 'assets/props/interior/medieval_door_pack.glb', 'assets/extracted/props/interior', [
    // A plank leaf with its strap hinges: the doorway around it stays the town's own
    // (SettlementExteriorDoor), at the opening FaceLedger gave the house.
    grouped({ name: 'door', roots: ['DoorOneSide'], height: 2.0, triangles: 300, textureSize: 1024 }),
  ]),

  // --- Quaternius Fantasy Props MegaKit (CC0): table, counter and altar clutter in the same pack ---
  // Each file holds one node named as the file; sizes are a hand's, the budgets a small ware's.
  source('interior-megakit-mug', 'assets/props/fantasy-megakit/Mug.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'mug', roots: ['Mug'], height: 0.11, triangles: 268, textureSize: 512 }),
  ]),
  source('interior-megakit-plate', 'assets/props/fantasy-megakit/Table_Plate.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'plate', roots: ['Table_Plate'], height: 0.03, triangles: 172, textureSize: 512 }),
  ]),
  source('interior-megakit-chalice', 'assets/props/fantasy-megakit/Chalice.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'chalice', roots: ['Chalice'], height: 0.2, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-megakit-bottle', 'assets/props/fantasy-megakit/Bottle_1.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bottle', roots: ['Bottle_1'], height: 0.3, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-megakit-bottles', 'assets/props/fantasy-megakit/SmallBottles_1.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bottles', roots: ['SmallBottles_1'], height: 0.18, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-megakit-potion-01', 'assets/props/fantasy-megakit/Potion_1.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'potion-01', roots: ['Potion_1'], height: 0.16, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-megakit-potion-02', 'assets/props/fantasy-megakit/Potion_2.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'potion-02', roots: ['Potion_2'], height: 0.18, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-megakit-coin-pile', 'assets/props/fantasy-megakit/Coin_Pile.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'coin-pile', roots: ['Coin_Pile'], height: 0.08, triangles: 300, textureSize: 512 }),
  ]),
  source('interior-megakit-book-stack', 'assets/props/fantasy-megakit/Book_Stack_1.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'book-stack', roots: ['Book_Stack_1'], height: 0.16, triangles: 208, textureSize: 512 }),
  ]),
  // Floor pieces of cellars, smithies and tables: a city lays some 1,500 casks, so the cask's budget is a ware's.
  source('interior-megakit-cask', 'assets/props/fantasy-megakit/Barrel.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'cask', roots: ['Barrel'], height: 0.78, triangles: 320, sloppy: true, textureSize: 512 }),
  ]),
  source('interior-megakit-anvil', 'assets/props/fantasy-megakit/Anvil.glb', 'assets/extracted/props/interior', [
    // The iron alone: it stands on the plan's own stump (RoomFurnishings).
    grouped({ name: 'anvil', roots: ['Anvil'], height: 0.28, triangles: 480, textureSize: 512 }),
  ]),
  source('interior-megakit-stool', 'assets/props/fantasy-megakit/Stool.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'stool', roots: ['Stool'], height: 0.46, triangles: 152, textureSize: 512 }),
  ]),
  source('interior-megakit-bucket', 'assets/props/fantasy-megakit/Bucket_Wooden_1.glb', 'assets/extracted/props/interior', [
    grouped({ name: 'bucket', roots: ['Bucket_Wooden_1'], height: 0.24, triangles: 300, textureSize: 512 }),
  ]),

  // --- Sketchfab town, farm and harbour props, drawn by the settlement view ---
  source('settlement-haystacks', 'assets/props/haystack_1.glb', 'assets/extracted/props/settlement', [
    grouped({ name: 'haystack-01', roots: ['Sketchfab_model'], triangles: 600, publishDir: 'public/assets/settlement-props/authored' }),
  ]),
  source('settlement-haystack-small', 'assets/props/haystack_2.glb', 'assets/extracted/props/settlement', [
    grouped({ name: 'haystack-02', roots: ['Sketchfab_model'], triangles: 500, publishDir: 'public/assets/settlement-props/authored' }),
  ]),
  source('settlement-cart', 'assets/props/wooden_cart.glb', 'assets/extracted/props/settlement', [
    grouped({ name: 'cart', roots: ['Sketchfab_model'], height: 1.3, triangles: 1200, sloppy: true, publishDir: 'public/assets/settlement-props/authored' }),
  ]),
  source('settlement-logs', 'assets/props/chopped_logs.glb', 'assets/extracted/props/settlement', [
    grouped({ name: 'logs', roots: ['Sketchfab_model'], publishDir: 'public/assets/settlement-props/authored' }),
  ]),
  source('settlement-wharf', 'assets/props/harbour/the_wharf___lake_sea.glb', 'assets/extracted/props/settlement', [
    grouped({ name: 'wharf', roots: ['Sketchfab_model'], publishDir: 'public/assets/settlement-props/authored' }),
  ]),

  // --- Sketchfab stones and deadwood for open, dry biomes --------------------
  source('sketchfab-rocks', 'assets/rocks/low_poly_rocks.glb', 'assets/extracted/rocks/sketchfab', [
    grouped({ name: 'low-poly-rocks', roots: ['Sketchfab_model'], scale: 1.3, publishDir: 'public/assets/rocks/sketchfab' }),
  ]),
  source('sketchfab-desert-rocks', 'assets/rocks/desert_rocks.glb', 'assets/extracted/rocks/sketchfab', [
    grouped({ name: 'desert-rocks', roots: ['Sketchfab_model'], scale: 1.4, publishDir: 'public/assets/rocks/sketchfab' }),
  ]),
  source('sketchfab-dead-tree', 'assets/trees/dead_tree.glb', 'assets/extracted/ground/deadwood', [
    // A bare, gnarled snag as wide as it is tall: at 2.6 m it reads as dead scrub
    // in steppe and desert, where a full-size dead tree would stand alone on the skyline.
    grouped({ name: 'dead-tree-01', roots: ['Sketchfab_model'], height: 2.6, triangles: 1200, publishDir: 'public/assets/ground/deadwood' }),
  ]),
]);
