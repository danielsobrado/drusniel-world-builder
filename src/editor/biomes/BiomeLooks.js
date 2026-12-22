/**
 * Each biome's look (config/biome-looks.yaml): one row per terrain tile id that
 * the grass, terrain, trees, sky and ambient layers all read their column from,
 * so a biome's palette and weather are tuned in one place.
 *
 * Tile ids are Azgaar's standard biome ids 0–12 or custom ids 32–254. Columns
 * resolve to dense `Float32Array(256)` tables so a per-instance or per-sample
 * lookup is an index, not a map read.
 */
import { resolveBiomeSurfaceLooks } from './BiomeSurfaceLooks.js';
import { BUILDING_CHARACTER_FIELDS, TRUNK_CHARACTER_FIELDS } from '../stylized/surfaceCharacter/characterRule.js';
import { FOOTSTEP_GROUNDS } from '../audio/footstep_surface.js';
import { BIOME_CALLS, BIOME_CALL_PERIODS } from '../audio/biome_calls.js';

export const BIOME_SNOW_COLUMNS = Object.freeze(['ground', 'canopy', 'grass', 'air', 'fall']);
/** Bare ground the terrain dresses as rippled sand or frost-broken mineral (AridSubstrateNodes.js). */
export const BIOME_ARID_KINDS = Object.freeze(['sand', 'mineral']);

/**
 * A packed look `[r, g, b, w]` (per-instance `instanceBiomeLook`): rgb multiplies
 * the albedo; w is the moss scale on rocks and the saturation on understory.
 * Neutral is the authored colour with the configured moss and full saturation.
 */
export const NEUTRAL_BIOME_LOOK = Object.freeze([1, 1, 1, 1]);
/** Look columns, the key each packs into w and that key's range. */
/**
 * Snow rides in a look's w beside its own value (rock moss under 2,
 * understory saturation under 1.5), in whole steps of 4:
 * w = value + 4 * round(snow.ground * LOOK_SNOW_STEPS).
 * The per-instance attribute has no free channel, and a vertex buffer more
 * would break the tree parts' eight-buffer limit (StylizedLodRuntime).
 */
export const LOOK_SNOW_STEPS = 16;
const LOOK_COLUMNS = Object.freeze({
  rock: Object.freeze({ w: 'moss', range: Object.freeze([0, 2]) }),
  understory: Object.freeze({ w: 'saturation', range: Object.freeze([0, 1.5]) }),
});

/** What trunks and buildings gather in a biome, as multipliers (surfaceCharacter/characterRule.js). */
const CHARACTER_COLUMNS = Object.freeze({ trunk: TRUNK_CHARACTER_FIELDS, building: BUILDING_CHARACTER_FIELDS });

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** Stops of a biome's optional vegetation ramp, darkest to lightest. */
export const VEGETATION_RAMP_STOPS = Object.freeze(['shadow', 'body', 'sun']);
const PATH = 'biomeLooks';

function fail(path, message) {
  throw new Error(`Invalid biome look configuration: ${path} ${message}.`);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hex(value, path) {
  if (typeof value !== 'string' || !HEX_COLOR.test(value)) fail(path, 'must be a #rrggbb colour');
  return value;
}

function inRange(value, path, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) fail(path, `must be within [${min}, ${max}]`);
  return value;
}

/** `{ tint, tone, <w> }` as one packed rgb multiplier plus the column's w. */
function packLook(row, path, { w, range }) {
  if (!isRecord(row)) fail(path, 'must be an object');
  const keys = ['tint', 'tone', w];
  for (const key of Object.keys(row)) if (!keys.includes(key)) fail(`${path}.${key}`, `is not one of ${keys.join(', ')}`);
  const tint = row.tint === undefined ? 0xffffff : parseInt(hex(row.tint, `${path}.tint`).slice(1), 16);
  const tone = row.tone === undefined ? 1 : inRange(row.tone, `${path}.tone`, 0.25, 2);
  const last = row[w] === undefined ? 1 : inRange(row[w], `${path}.${w}`, range[0], range[1]);
  return [(tint >> 16 & 255) / 255 * tone, (tint >> 8 & 255) / 255 * tone, (tint & 255) / 255 * tone, last];
}

/** `{ shadow, body, sun }`, every stop a colour: a partial ramp would mix two sources. */
function vegetationRamp(row, path) {
  if (!isRecord(row)) fail(path, 'must be an object');
  for (const key of Object.keys(row)) if (!VEGETATION_RAMP_STOPS.includes(key)) fail(`${path}.${key}`, `is not one of ${VEGETATION_RAMP_STOPS.join(', ')}`);
  return Object.freeze(Object.fromEntries(VEGETATION_RAMP_STOPS.map((stop) => [stop, hex(row[stop], `${path}.${stop}`)])));
}

/** One character row's three multipliers, 0 (none) to 2; an unlisted one keeps the default amount. */
function characterRow(row, path, fields) {
  if (!isRecord(row)) fail(path, 'must be an object');
  for (const key of Object.keys(row)) if (!fields.includes(key)) fail(`${path}.${key}`, `is not one of ${fields.join(', ')}`);
  return fields.map((field) => (row[field] === undefined ? 1 : inRange(row[field], `${path}.${field}`, 0, 2)));
}

function unit(value, path) {
  if (value === undefined) return 0;
  if (!Number.isFinite(value) || value < 0 || value > 1) fail(path, 'must be within [0, 1]');
  return value;
}

/** Azgaar's standard ids, or the range custom biomes allocate from. */
function tileId(key, path) {
  const id = Number(key);
  const standard = Number.isInteger(id) && id >= 0 && id <= 12;
  const custom = Number.isInteger(id) && id >= 32 && id <= 254;
  if (!/^\d+$/.test(key) || !(standard || custom)) fail(`${path}.${key}`, 'is not a terrain tile id (0–12 or 32–254)');
  return id;
}

/**
 * @param {object} source the `biomeLooks` block
 * @param {object} [options]
 * @param {boolean} [options.snow] false leaves every snow column at 0 — the
 *   `?biomeSnow=0` A/B control, which draws the biomes without biome snow
 * @returns {Readonly<{
 *   snowColor: string, frostColor: string,
 *   names: Readonly<Record<number, string>>,
 *   canopy: Readonly<Record<number, string>>,
 *   vegetationRamp: Readonly<Record<number, Readonly<{ shadow: string, body: string, sun: string }>>>,
 *   soil: Readonly<Record<number, string>>,
 *   footsteps: Readonly<Record<number, string>>,
 *   calls: Readonly<{ day: Readonly<Record<number, readonly string[]>>, night: Readonly<Record<number, readonly string[]>> }>,
 *   snow: Readonly<Record<string, Float32Array>>,
 *   arid: Readonly<Record<string, readonly number[]>>,
 *   crags: Uint8Array,
 *   formations: Float32Array,
 *   glacier: Float32Array,
 *   rock: Float32Array,
 *   understory: Float32Array,
 *   character: Readonly<{ trunk: Float32Array, building: Float32Array }>,
 *   surface: ReturnType<typeof resolveBiomeSurfaceLooks>,
 * }>}
 */
export function resolveBiomeLooks(source, { snow: withSnow = true } = {}) {
  if (!isRecord(source)) fail(PATH, 'must be an object');
  const snowColor = hex(source.snow?.color, `${PATH}.snow.color`);
  const frostColor = hex(source.snow?.frost, `${PATH}.snow.frost`);
  const names = {};
  const canopy = {};
  const vegetationRamps = {};
  const soil = {};
  const footsteps = {};
  const calls = { day: {}, night: {} };
  const arid = Object.fromEntries(BIOME_ARID_KINDS.map((kind) => [kind, []]));
  const crags = new Uint8Array(256);
  // Chance a rock-formation cell grows a tor (stylized/rockFormations.js).
  const formations = new Float32Array(256);
  // Share of the ground that is bare glacier ice rather than snow (stylized/GlacierIceShading.js).
  const glacier = new Float32Array(256);
  // Four floats per tile id and look column (NEUTRAL_BIOME_LOOK).
  const looks = Object.fromEntries(Object.keys(LOOK_COLUMNS).map((column) => {
    const table = new Float32Array(256 * 4);
    for (let id = 0; id < 256; id += 1) table.set(NEUTRAL_BIOME_LOOK, id * 4);
    return [column, table];
  }));
  const character = Object.fromEntries(Object.keys(CHARACTER_COLUMNS).map((column) => [column, new Float32Array(256 * 3).fill(1)]));
  const snow = Object.fromEntries(BIOME_SNOW_COLUMNS.map((column) => [column, new Float32Array(256)]));
  const surfaceRows = [];
  for (const [key, row] of Object.entries(source.byTileId ?? {})) {
    const path = `${PATH}.byTileId.${key}`;
    const id = tileId(key, `${PATH}.byTileId`);
    if (!isRecord(row)) fail(path, 'must be an object');
    surfaceRows.push([id, row, path]);
    if (row.name !== undefined) names[id] = String(row.name);
    if (row.vegetationRamp !== undefined) vegetationRamps[id] = vegetationRamp(row.vegetationRamp, `${path}.vegetationRamp`);
    // The ramp's body is the crown hue unless the row names its own.
    if (row.canopy !== undefined) canopy[id] = hex(row.canopy, `${path}.canopy`);
    else if (vegetationRamps[id]) canopy[id] = vegetationRamps[id].body;
    if (row.soil !== undefined) soil[id] = hex(row.soil, `${path}.soil`);
    if (row.footsteps !== undefined) {
      if (!Object.hasOwn(FOOTSTEP_GROUNDS, row.footsteps)) fail(`${path}.footsteps`, `is not one of ${Object.keys(FOOTSTEP_GROUNDS).join(', ')}`);
      footsteps[id] = row.footsteps;
    }
    if (row.calls !== undefined) {
      if (!isRecord(row.calls)) fail(`${path}.calls`, 'must be an object');
      for (const [period, list] of Object.entries(row.calls)) {
        if (!BIOME_CALL_PERIODS.includes(period)) fail(`${path}.calls.${period}`, `is not one of ${BIOME_CALL_PERIODS.join(', ')}`);
        if (!Array.isArray(list)) fail(`${path}.calls.${period}`, 'must be a list');
        for (const call of list) if (!Object.hasOwn(BIOME_CALLS, call)) fail(`${path}.calls.${period}`, `${call} is not one of ${Object.keys(BIOME_CALLS).join(', ')}`);
        calls[period][id] = Object.freeze([...list]);
      }
    }
    if (row.arid !== undefined) {
      if (!BIOME_ARID_KINDS.includes(row.arid)) fail(`${path}.arid`, `is not one of ${BIOME_ARID_KINDS.join(', ')}`);
      arid[row.arid].push(id);
    }
    if (row.formations !== undefined) formations[id] = unit(row.formations, `${path}.formations`);
    if (row.glacier !== undefined) glacier[id] = unit(row.glacier, `${path}.glacier`);
    if (row.crags !== undefined) {
      if (typeof row.crags !== 'boolean') fail(`${path}.crags`, 'must be true or false');
      crags[id] = row.crags ? 1 : 0;
    }
    for (const [column, spec] of Object.entries(LOOK_COLUMNS)) {
      if (row[column] !== undefined) looks[column].set(packLook(row[column], `${path}.${column}`, spec), id * 4);
    }
    for (const [column, fields] of Object.entries(CHARACTER_COLUMNS)) {
      if (row[column] !== undefined) character[column].set(characterRow(row[column], `${path}.${column}`, fields), id * 3);
    }
    if (row.snow !== undefined && !isRecord(row.snow)) fail(`${path}.snow`, 'must be an object');
    for (const column of Object.keys(row.snow ?? {})) {
      if (!BIOME_SNOW_COLUMNS.includes(column)) fail(`${path}.snow.${column}`, `is not one of ${BIOME_SNOW_COLUMNS.join(', ')}`);
      const value = unit(row.snow[column], `${path}.snow.${column}`);
      if (withSnow) snow[column][id] = value;
    }
  }
  for (const column of Object.keys(LOOK_COLUMNS)) {
    for (let id = 0; id < 256; id += 1) looks[column][id * 4 + 3] += 4 * Math.round(snow.ground[id] * LOOK_SNOW_STEPS);
  }
  return Object.freeze({
    snowColor,
    frostColor,
    names: Object.freeze(names),
    canopy: Object.freeze(canopy),
    vegetationRamp: Object.freeze(vegetationRamps),
    soil: Object.freeze(soil),
    footsteps: Object.freeze(footsteps),
    calls: Object.freeze({ day: Object.freeze(calls.day), night: Object.freeze(calls.night) }),
    snow: Object.freeze(snow),
    arid: Object.freeze(Object.fromEntries(Object.entries(arid).map(([kind, ids]) => [kind, Object.freeze(ids)]))),
    crags,
    formations,
    glacier,
    ...looks,
    character: Object.freeze(character),
    surface: resolveBiomeSurfaceLooks(source.surface, surfaceRows),
  });
}

/** A tile id's packed look in `column` (`rock`, `understory`); neutral when unlisted or absent. */
export function biomeLook(looks, column, tileId) {
  const table = looks?.[column];
  if (!table || !(tileId >= 0 && tileId < 256)) return NEUTRAL_BIOME_LOOK;
  return table.subarray(tileId * 4, tileId * 4 + 4);
}

/** A tile id's three character multipliers in `column` (`trunk`, `building`), or null when there are none. */
export function biomeCharacter(looks, column, tileId) {
  const table = looks?.character?.[column];
  return table && tileId >= 0 && tileId < 256 ? table.subarray(tileId * 3, tileId * 3 + 3) : null;
}

/**
 * The tile under a placement. Manifest placements carry their tile id; coast,
 * riverbank, seabed and strand placements are looked up where they stand.
 */
export function placementTileId(terrainView, placement) {
  if (placement.tileId !== undefined) return placement.tileId;
  const tileSize = terrainView.worldStore?.tileSize;
  return tileSize ? terrainView.tileMap?.get(Math.floor(placement.x / tileSize), Math.floor(-placement.z / tileSize)) : undefined;
}

/** A snow column as `{ [tileId]: value }`, listing only biomes that carry it. */
export function biomeSnowCover(looks, column) {
  const table = looks.snow[column];
  const cover = {};
  for (let id = 0; id < table.length; id += 1) if (table[id] > 0) cover[id] = table[id];
  return cover;
}
