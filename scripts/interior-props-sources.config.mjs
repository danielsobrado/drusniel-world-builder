/**
 * Poly Haven (CC0 1.0) scans that furnish settlement rooms
 * (.agents/skills/drusniel-interior-lighting). `npm run fetch:interior-props`
 * fetches them into the git-ignored source cache; `npm run build:interior-props`
 * builds them into public/assets/settlement-props (tools/blender/interior_props).
 *
 * `key` is the runtime prop name, `role` what it stands in for, `triangles` its
 * budget after decimation and `height` its height in metres (null keeps the
 * scan's own size). Budgets are small: a city furnishes hundreds of rooms (one
 * measured town: 1,558 casks, 715 crates and 1.2 km of shelving), and every vertex is
 * baked and kept.
 *
 * Rendered and rejected: Barrel_01 (a painted oil drum), WoodenTable_03 (a
 * modern dresser), antique_ceramic_vase_01 (blue-and-white porcelain), jug_01
 * (a glazed jug painted with roses), wooden_candlestick (cut into loose
 * islands, it keeps 1,000 vertices at any budget) and wine_barrel_01 (its
 * staves come apart below ~600 triangles, too dear for a city's 1,500 casks).
 */

export const lockFile = 'assets/source-library/polyhaven-interior.lock.json';
export const resolution = '2k';

const prop = (id, key, role, triangles, height = null) => ({ id, model: true, key, role, triangles, height });

export const props = [
  // Storage: stores, cellars and the corners of homes.
  prop('wooden_crate_01', 'crate-01', 'crate', 150),
  prop('wooden_crate_02', 'crate-02', 'crate', 150),
  prop('wooden_bucket_01', 'bucket-01', 'floor-ware', 160),
  prop('wicker_basket_02', 'basket-01', 'floor-ware', 200),
  // Pottery and tableware: tables, shelves and hearths.
  prop('ceramic_pot', 'pot-clay-01', 'shelf-ware', 160),
    prop('carved_wooden_plate', 'plate-wood-01', 'tableware', 80),
  prop('wooden_bowl_02', 'bowl-wood-01', 'tableware', 100),
  prop('brass_goblets', 'goblets-01', 'tableware', 160),
  prop('wooden_spoon', 'spoon-wood-01', 'tableware', 60),
  prop('wooden_cutting_board', 'board-wood-01', 'tableware', 80),
  // Light.
  prop('wooden_lantern_01', 'lantern-01', 'lantern', 260),
  // Furniture.
  prop('wooden_stool_02', 'stool-01', 'stool', 200),
  prop('wooden_bookshelf_worn', 'bookshelf-01', 'shelves', 400),
  // Wall and tools.
  prop('kite_shield', 'shield-kite-01', 'wall-ware', 220),
  prop('wooden_axe_02', 'axe-01', 'tool', 120),
];

/** What the fetch script reads. */
export const assets = props.map(({ id, model }) => ({ id, model }));

/**
 * Sketchfab furnishings (CC BY 4.0, credited in assets/README.md), split, sized
 * and budgeted by scripts/authored-asset-extraction.config.mjs, then baked by
 * `npm run build:interior-furnishings` into their own pack: one GLB, one atlas
 * (`furnishingsAtlas`), drawn in the rooms' `furnishings` slot. Room plans
 * choose them (RoomPlan, RoomFurnishings); see docs/guides/assets/authored-props-placement-2026-12-24.md.
 *
 * `front` is the side of the extracted piece that faces the room (glTF axes);
 * the build turns it to +z, like the scans. `lay` turns a piece modelled
 * upright onto its back. `cell: 'quarter'` gives a small piece a quarter of an
 * atlas cell. `floor` is the mean luma its albedo is lifted to (the scans'
 * 0.42 is tinted timber; iron keeps dark), `tone` multiplies its albedo and
 * `saturation` caps it, so lacquer and showroom colours sit with the town's
 * own timber and clay. `color` is the albedo of an untextured piece.
 */
export const furnishingsAtlas = Object.freeze({ cols: 6, rows: 4, cell: 512 });

const IRON = [0.13, 0.12, 0.115];
const CLAY = [0.96, 0.8, 0.62];
// The MegaKit's painted trim sheets are bright and warm: toned down to the town's own, never lifted.
const KIT = { cell: 'quarter', floor: 0, saturation: 0.3, tone: [0.82, 0.78, 0.74] };
// Whitewashed scans that stood out pink and lilac among the rooms' brown timber.
const PALE = { floor: 0.24, tone: [0.72, 0.53, 0.36], saturation: 0.45 };
const furnish = (key, role, triangles, options = {}) => Object.freeze({
  key, role, triangles, file: `assets/extracted/props/interior/${key}.glb`,
  cell: 'full', front: '+z', lay: false, floor: 0.42, saturation: 0.38, tone: null, color: null, ...options,
});

export const furnishings = [
  // Furniture of homes, taverns, chapels and studies: a cell each.
  furnish('bed', 'bed', 400),
  furnish('closet', 'wardrobe', 400),
  furnish('drawer', 'wardrobe', 300, { front: '+x' }),
  furnish('bar', 'counter', 240),
  furnish('table-long', 'table', 400),
  furnish('church-bench', 'pew', 500, { front: '+x', ...PALE }),
  furnish('bookcase-tall', 'bookcase', 900, { floor: 0.3 }),
  furnish('bookcase-low', 'bookcase', 600, { floor: 0.3 }),
  furnish('tall-shelf', 'shelves', 600),
  // Four rugs strewn at angles in one scene: the rooms lay one of them, straight.
  furnish('carpet', 'rug', 8, { floor: 0.3, saturation: 0.55, sheet: 2 }),
  furnish('chest-01', 'chest', 450, { front: '+x', ...PALE }),
  furnish('door', 'door', 300, { floor: 0.34 }),
  // Smaller pieces and wares: a quarter cell each.
  furnish('table-old', 'table', 300, { cell: 'quarter' }),
  furnish('bench', 'bench', 244, { cell: 'quarter' }),
  furnish('chair', 'chair', 500, { cell: 'quarter', floor: 0.3 }),
  furnish('library-shelf', 'bookcase', 213, { cell: 'quarter', front: '+x' }),
  furnish('cabinet', 'wardrobe', 172, { cell: 'quarter' }),
  furnish('chest-02', 'chest', 450, { cell: 'quarter', front: '+x', ...PALE }),
  furnish('cauldron', 'cauldron', 400, { cell: 'quarter', floor: 0.16, saturation: 0.15 }),
  furnish('candles', 'candle', 300, { cell: 'quarter', floor: 0.6, saturation: 0.2 }),
  furnish('wall-candle', 'sconce', 300, { cell: 'quarter', front: '-x', floor: 0.2 }),
  furnish('lantern', 'lantern', 300, { cell: 'quarter', floor: 0.16, color: IRON }),
  furnish('brazier', 'brazier', 400, { cell: 'quarter', floor: 0.16, color: IRON }),
  furnish('torch-stand', 'torch', 400, { cell: 'quarter', floor: 0.16, color: IRON }),
  furnish('book-01', 'book', 80, { cell: 'quarter', floor: 0.3, saturation: 0.45 }),
  furnish('book-02', 'book', 80, { cell: 'quarter', floor: 0.3, saturation: 0.45 }),
  furnish('book-03', 'book', 80, { cell: 'quarter', floor: 0.3, saturation: 0.45 }),
  furnish('book-open', 'book', 300, { cell: 'quarter', lay: true, floor: 0.5 }),
  furnish('scroll', 'scroll', 200, { cell: 'quarter', floor: 0.5 }),
  furnish('mirror', 'mirror', 200, { cell: 'quarter' }),
  furnish('cushions', 'cushions', 328, { cell: 'quarter', floor: 0.3, saturation: 0.5 }),
  furnish('vessel-01', 'vessel', 240, { cell: 'quarter', tone: CLAY }),
  furnish('vessel-02', 'vessel', 300, { cell: 'quarter', tone: CLAY }),
  furnish('vessel-03', 'vessel', 300, { cell: 'quarter', tone: CLAY }),
  furnish('vessel-04', 'vessel', 400, { cell: 'quarter', tone: CLAY }),
  // Quaternius Fantasy Props MegaKit (CC0): tableware, a shop's goods, an altar's cup.
  furnish('mug', 'tableware', 268, KIT),
  furnish('plate', 'tableware', 172, KIT),
  furnish('chalice', 'chalice', 300, { ...KIT, saturation: 0.22 }),
  furnish('bottle', 'goods', 300, KIT),
  furnish('bottles', 'goods', 300, KIT),
  furnish('potion-01', 'goods', 300, { ...KIT, saturation: 0.4 }),
  furnish('potion-02', 'goods', 300, { ...KIT, saturation: 0.4 }),
  furnish('coin-pile', 'goods', 300, { ...KIT, saturation: 0.45 }),
  furnish('book-stack', 'book', 208, KIT),
  // MegaKit floor pieces: a cellar's casks, a smithy's anvil, a table's stools, the hearth's bucket.
  furnish('cask', 'cask', 320, { ...KIT, saturation: 0.24 }),
  // The trim sheet's iron is a pale lilac grey: darkened to the forge's blackened iron.
  furnish('anvil', 'anvil', 480, { ...KIT, saturation: 0.08, tone: [0.4, 0.38, 0.36] }),
  furnish('stool', 'stool', 152, KIT),
  furnish('bucket', 'bucket', 300, KIT),
];
