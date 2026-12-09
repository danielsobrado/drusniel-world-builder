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
  prop('brass_pot_01', 'pot-brass-01', 'hearth-ware', 160),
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
