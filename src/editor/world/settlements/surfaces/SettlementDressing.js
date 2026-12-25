import { WORKSHOP_UV_DENSITY } from '../../../workshop/WorkshopProjectedUv.js';

/**
 * Which surface textures each settlement wears.
 *
 * A *surface set* is one texture triple (colour, normal, packed
 * AO/roughness/metalness). It is either photographed — CC0, under
 * `public/assets/textures/settlement/`, fetched by
 * `scripts/fetch-settlement-textures.mjs` — or baked on the GPU from a Procedural
 * Texture Lab surface preset (`surface`), or procedural: an older Lab recipe under `public/assets/materials/settlement/`, generated in GPU
 * memory when it is first wanted. A *dressing* names one set per
 * role, and every settlement is given a dressing by its id — so two towns of
 * one culture share stone and render (SettlementProfile) yet are paved and
 * framed differently, and only the sets of the towns in view are ever loaded.
 *
 * Pure data, safe in terrain workers and in node.
 */

/**
 * Set name → its source and the metres one repeat spans on paving.
 *
 * `source` is a Poly Haven asset id. `brightness` lifts a dark photograph toward
 * the other sets without taking its hue or pattern. `neutralMean` sets are stored desaturated
 * at that mean brightness: they are surfaces a material tints (a wall finish, a
 * stone palette, a timber tone). `repeat` scales the workshop's own projected
 * UVs for building surfaces.
 *
 * `ptl` is a Procedural Texture Lab preset id instead: the set is baked at
 * runtime over `bakeMetres` of its procedural domain. `neutralGain` makes such
 * a set tintable — its luminance times the gain, with no hue of its own.
 *
 * `surface` is a Procedural Texture Lab surface preset, baked at `size` texels over the
 * preset's own `tileMetres`, so bricks and setts are the size they are laid at.
 *
 * A town waits for its dressing, so a set must generate in seconds. Baked a
 * layer a pass (SettlementProceduralBaker.bakeStaged) these take 2–4 s on a
 * desktop GPU; as one shader a nine-layer cobble took 45 s. (The Lab's two stone
 * fields were dropped as too blotchy for dressed masonry.) Emitting the noise as
 * shader functions instead of inline was tried first and changed nothing: it
 * is the size of the one shader, not how it is written.
 */
/**
 * Seen from a stride away — walls, roofs, the setts underfoot — a set keeps 1K
 * colour and normals, painted like the rest of the world: a median over a 7 px
 * window at 1K, the 512 px default's softening at twice the resolution
 * (scripts/fetch-settlement-textures.mjs). Photographic grain read as a
 * different game beside the painted rocks, trees and grass.
 */
const CLOSE_UP = Object.freeze({ size: 1024, median: 7 });

/** A baked set worn by a building: its repeat puts the preset's metres on the workshop's projected UVs. */
const wallSurface = (surface, tileMetres, options = {}) => Object.freeze({
  surface, tileMetres, size: CLOSE_UP.size, repeat: 1 / (WORKSHOP_UV_DENSITY * tileMetres), ...options,
});
const pavingSurface = (surface, tileMetres, weather = null, shape = null) => Object.freeze({ surface, tileMetres, size: CLOSE_UP.size, weather, shape });

/** Ageing of a baked set its material tints: no hue and no lichen of its own, lifted by `exposure`. */
const tintable = (exposure) => Object.freeze({ fade: 1, lichen: 0, occlusionStrength: 1.5, exposure });

export const SETTLEMENT_SURFACE_SETS = Object.freeze({
  'cobble-grey': Object.freeze({ source: 'cobblestone_floor_08', tileMetres: 1.9, ...CLOSE_UP }),
  'cobble-mossy': Object.freeze({ source: 'cobblestone_floor_04', tileMetres: 2.2, saturation: 0.6, ...CLOSE_UP }),
  'cobble-dark': Object.freeze({ source: 'cobblestone_05', tileMetres: 1.7, brightness: 1.12, ...CLOSE_UP }),
  // The medieval kit's own setts (medkit/scans.py), so both town renderers pave alike.
  'cobble-kit': Object.freeze({ source: 'cobblestone_floor_01', tileMetres: 1.6, ...CLOSE_UP }),
  'flag-slate': Object.freeze({ source: 'stone_tiles_02', tileMetres: 1.7, ...CLOSE_UP }),
  // Irregular old flags with deep joints: what a medieval square is laid in.
  // At its own 2.6 m a flag was as long as a man is tall.
  // Lifted toward the other sets' brightness: at its photograph's luma (88 of 255)
  // a square paved in it read as a black hole beside the painted world.
  'flag-monastery': Object.freeze({ source: 'monastery_stone_floor', tileMetres: 1.9, saturation: 0.3, brightness: 1.45, ...CLOSE_UP }),
  // Rough, worn field cobbles for back lanes.
  'cobble-old': Object.freeze({ source: 'cobblestone_floor_13', tileMetres: 2.2, saturation: 0.9, ...CLOSE_UP }),
  // The photograph is an orange clay; a town's trodden ground is duller than its setts.
  'earth-dry': Object.freeze({ source: 'dirt_floor', tileMetres: 3.2, saturation: 0.22 }),
  'timber-beam': Object.freeze({ source: 'rough_wood', neutralMean: 196, repeat: 1.4, ...CLOSE_UP }),
  'plaster-lime': Object.freeze({ source: 'white_plaster_02', neutralMean: 222, ...CLOSE_UP }),
  // The medieval kit's own render (tools/blender/medieval_town_kit/medkit/scans.py),
  // so a town reads the same whichever renderer draws it.
  'plaster-painted': Object.freeze({ source: 'painted_plaster_wall', neutralMean: 214, contrast: 0.8, ...CLOSE_UP }),
  // A block reads by its bevel and joints first, but up close it needs a face:
  // pitting, veins and weathered patches. A quarter of the photograph's contrast
  // goes, enough that a street of blocks does not read as blotches (see SettlementGrade).
  // Random rubble, the medieval kit's own wall stone (medkit/scans.py): the
  // fill of a masonry-finished house's frame and the core behind its blocks.
  'stone-rubble': Object.freeze({ source: 'rustic_stone_wall', neutralMean: 196, contrast: 0.9, ...CLOSE_UP }),
  'stone-rock': Object.freeze({ source: 'rock_boulder_dry', neutralMean: 218, repeat: 0.8, contrast: 0.75, ...CLOSE_UP }),
  'roof-slate': Object.freeze({ source: 'grey_roof_tiles_02', neutralMean: 206, repeat: 0.62, ...CLOSE_UP }),
  'roof-clay': Object.freeze({ source: 'roof_09', neutralMean: 206, repeat: 0.62, ...CLOSE_UP }),
  // The tiles of a town's roofs are this pattern: house roofs are decks, and tiles are modelled
  // only at the workshop's finest detail. Tones stay close, or a roof reads as patchwork.
  'roof-plain-tile': wallSurface('roof-clay', 1.5, { shape: Object.freeze({ unitVariation: 0.45, accentChance: 0.06 }), weather: tintable(3.9) }),
  'roof-shingle': wallSurface('roof-shingle', 1.6, { shape: Object.freeze({ unitVariation: 0.45 }), weather: tintable(4.1) }),
  // Render with a hand: daub over wattle, and a lime coat that flakes. A light
  // median only — the 7 px one flattened plaster to paint, and render has no
  // camera grain to lose, only trowel relief to keep.
  'plaster-daub': Object.freeze({ source: 'clay_plaster', neutralMean: 214, contrast: 1.15, size: 1024, median: 3 }),
  'plaster-flaking': Object.freeze({ source: 'white_rough_plaster', neutralMean: 220, contrast: 1.1, size: 1024, median: 3 }),
  // Brick walls in their own fired colour (`ownColour`: not tinted by the town's
  // stone), for a masonry house walled in brick rather than rubble.
  'brick-castle': Object.freeze({ source: 'castle_brick_02_red', ownColour: true, saturation: 0.85, ...CLOSE_UP, median: 5 }),
  'brick-weathered': Object.freeze({ source: 'brick_wall_02', ownColour: true, saturation: 0.9, ...CLOSE_UP, median: 5 }),
  // Living bark for grown buildings, made from the trees' own scan (scripts/build-settlement-bark.mjs);
  // `hue` is how much of the scan's colour stays.
  'bark-living': Object.freeze({ scan: 'swamp', neutralMean: 190, hue: 0.45, contrast: 0.8 }),
  'plaster-aged': Object.freeze({ ptl: 'designer-aged-plaster', bakeMetres: 2.4, neutralGain: 1.3 }),
  // Worn round and of one quarry: with the preset's square corners and brown accents a street read as roof tiles.
  'cobble-cut': pavingSurface('cobble-setts', 1.8, null, Object.freeze({
    accent: '#6d685f', accentChance: 0.15, corner: 0.036, bevel: 0.034, crown: 0.013, jointDepth: 0.009, jointColour: '#6a6253',
  })),
  'earth-gravel': pavingSurface('ground-gravel', 1.2),
  'brick-english': wallSurface('brick-english', 1.35, { ownColour: true }),
  'brick-flemish': wallSurface('brick-flemish', 1.35, { ownColour: true }),
  // Exposed for a street under the sky: pale stone held back, black basalt lifted off black.
  'flag-elven': pavingSurface('elven-ashlar', 2.4, Object.freeze({ exposure: 0.8 })),
  'flag-basalt': pavingSurface('umbral-basalt', 2.2, Object.freeze({ exposure: 2.6 })),
});

/** The roles a dressing fills; the roof set follows the settlement style's roofing. */
export const SETTLEMENT_SURFACE_ROLES = Object.freeze(['cobble', 'flagstone', 'earth', 'timber', 'plaster', 'stone', 'rubble', 'roof']);

/**
 * Roles only some towns fill: living bark and the daub of walls where buildings are grown, and, where the rubble
 * role is brick, the stone `core` of walls and towers. Their far tier is drawn with it.
 */
export const SETTLEMENT_REALM_ROLES = Object.freeze(['bark', 'daub', 'core']);

/**
 * The photographed set each role falls back to when a town's own cannot be made
 * — a procedural set on a device that cannot generate it must not leave a town bare.
 */
export const SETTLEMENT_ROLE_FALLBACK = Object.freeze({
  cobble: 'cobble-grey',
  flagstone: 'flag-slate',
  earth: 'earth-dry',
  timber: 'timber-beam',
  plaster: 'plaster-lime',
  stone: 'stone-rock',
  rubble: 'stone-rubble',
  roof: 'roof-slate',
  bark: 'timber-beam',
  daub: 'plaster-lime',
  core: 'stone-rubble',
});

/** Timber tones a town may frame its houses in, over the one neutral beam set. */
export const TIMBER_TONES = Object.freeze({ brown: '#c9925f', grey: '#b9ae9c', dark: '#94694a' });

/** The set for each roofing of a settlement's style; a dressing may name its own. */
const ROOF_SETS = Object.freeze({ slate: 'roof-slate', terracotta: 'roof-clay' });

const dressing = (key, cobble, flagstone, timberTone, { plaster = 'plaster-lime', earth = 'earth-dry', rubble = 'stone-rubble', roofs = {} } = {}) => (
  Object.freeze({ key, cobble, flagstone, timberTone, stone: 'stone-rock', rubble, plaster, earth, roofs: Object.freeze({ ...ROOF_SETS, ...roofs }) })
);

const DRESSINGS = Object.freeze([
  dressing('grey-setts', 'cobble-grey', 'flag-monastery', 'brown', { plaster: 'plaster-painted' }),
  dressing('mossy-lanes', 'cobble-mossy', 'flag-monastery', 'grey', { plaster: 'plaster-flaking', roofs: { slate: 'roof-shingle' } }),
  dressing('dark-quarter', 'cobble-dark', 'flag-monastery', 'dark', { plaster: 'plaster-daub', rubble: 'brick-english', roofs: { terracotta: 'roof-plain-tile' } }),
  dressing('river-stone', 'cobble-old', 'flag-monastery', 'dark', { plaster: 'plaster-daub', roofs: { slate: 'roof-shingle' } }),
  dressing('old-market', 'cobble-cut', 'flag-monastery', 'grey', { plaster: 'plaster-painted', earth: 'earth-gravel', roofs: { terracotta: 'roof-plain-tile' } }),
  dressing('black-setts', 'cobble-dark', 'flag-monastery', 'brown', { plaster: 'plaster-flaking', rubble: 'brick-flemish', roofs: { terracotta: 'roof-plain-tile' } }),
  dressing('kit-setts', 'cobble-kit', 'flag-monastery', 'dark', { plaster: 'plaster-painted' }),
  dressing('old-town', 'cobble-old', 'flag-monastery', 'brown', { plaster: 'plaster-painted', earth: 'earth-gravel' }),
]);

/** Dressings of one realm alone: its towns always wear theirs, and no other town may. */
const REALM_DRESSINGS = Object.freeze([
  dressing('elven-grove', 'cobble-mossy', 'flag-elven', 'grey', { plaster: 'plaster-flaking', roofs: { slate: 'roof-shingle' } }),
  dressing('umbral-depth', 'cobble-dark', 'flag-basalt', 'dark', { plaster: 'plaster-flaking', rubble: 'brick-flemish' }),
]);

export const SETTLEMENT_REALM_DRESSING_KEYS = Object.freeze(REALM_DRESSINGS.map(({ key }) => key));

export const SETTLEMENT_DRESSING_KEYS = Object.freeze(DRESSINGS.map(({ key }) => key));

/**
 * The dressing of one settlement: a set name per role, and its timber tone.
 *
 * A realm that prefers a dressing (its architecture's `dressingPreference`)
 * gets it in two towns of three, so its towns read as one people's without
 * all being paved alike. A realm's own dressing is worn by every one of its towns.
 *
 * @param {{ id: number }} settlement
 * @param {{ topStyle: string }} style the settlement's style (SettlementProfile)
 * @param {string | null} preference the realm's preferred dressing key, if any
 * @param {{ grown?: boolean }} [options] whether the town has grown buildings
 */
export function dressingFor(settlement, style, preference = null, { grown = false } = {}) {
  let hash = Math.imul((settlement.id | 0) ^ 0x51ed27, 0x9e3779b1);
  hash ^= hash >>> 15;
  const preferred = DRESSINGS.find(({ key }) => key === preference);
  const own = REALM_DRESSINGS.find(({ key }) => key === preference);
  const { roofs, ...base } = own ?? (preferred && (hash >>> 0) % 3 !== 0 ? preferred : DRESSINGS[(hash >>> 0) % DRESSINGS.length]);
  return Object.freeze({
    ...base,
    timber: 'timber-beam',
    roof: roofs[style.topStyle] ?? roofs.slate,
    ...(SETTLEMENT_SURFACE_SETS[base.rubble].ownColour ? { core: 'stone-rubble' } : {}),
    ...(grown ? { bark: 'bark-living', daub: 'plaster-daub' } : {}),
  });
}

/** Where a procedural set's recipe lives, relative to the app's base URL. */
export function surfaceSetRecipe(name) {
  return `assets/materials/settlement/${name}.ptl.json`;
}

export function surfaceSetFiles(name) {
  return Object.freeze({ color: `${name}-color.webp`, normal: `${name}-normal.webp`, arm: `${name}-arm.webp` });
}
