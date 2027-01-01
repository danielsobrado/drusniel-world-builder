/** Lays the lore's climate, heights and biomes over an Azgaar map. Rules: config/map-lore.yaml. */
import { AZGAAR_STANDARD_BIOMES } from '../../src/editor/AzgaarBiomeCatalog.js';

/** Azgaar's least height of land, its height of sea level for the air, and °C lost to each km. */
const LAND = 20, TOP = 100, SEA = 18, LAPSE = 6.5;
/** How far a realm reaches, in blends. */
const REACH = 4;
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const smooth = (t) => t * t * (3 - 2 * t);

export function biomeIds(names = AZGAAR_STANDARD_BIOMES.map(({ name }) => name)) {
  const ids = new Map(names.map((name, id) => [name.toLowerCase(), id]));
  ids.set('deciduous forest', ids.get('temperate deciduous forest'));
  return ids;
}

/** Shares of the realms at every point: near a border the land is of both. */
function realmShares(points, realmOf, blend) {
  const held = points.flatMap((at, index) => (realmOf[index] ? [{ at, realm: realmOf[index] }] : []));
  return points.map(([x, y], index) => {
    const shares = new Map();
    let nearest = null, least = Infinity;
    for (const { at, realm } of held) {
      const away = (at[0] - x) ** 2 + (at[1] - y) ** 2;
      if (away < least) { least = away; nearest = realm; }
      if (away < (REACH * blend) ** 2) shares.set(realm, (shares.get(realm) ?? 0) + Math.exp(-away / (2 * blend * blend)));
    }
    if (shares.size === 0) shares.set(realmOf[index] ?? nearest, 1);
    const sum = [...shares.values()].reduce((a, b) => a + b, 0);
    return [...shares].map(([realm, share]) => [realm, share / sum]);
  });
}

const within = (range, value) => !range || (value >= range[0] && value <= range[1]);

/** The biome name that a realm's rows give a place. */
export function landOf(rows, { temperature, rain, height, inland, river }) {
  const row = rows.find((rule) => within(rule.temperature, temperature) && within(rule.rain, rain) && within(rule.height, height)
    && within(rule.inland, inland) && (rule.river === undefined || rule.river === river));
  if (!row) throw new Error('The last row of a realm\'s land must have no conditions');
  return row.biome;
}

/**
 * @param {object} document Azgaar's Full JSON; it is changed in place
 * @param {object} lore config/map-lore.yaml
 */
export function suitMapToLore(document, { realms, basins = [], blend, latitudes }) {
  const { cells, states, rivers, features } = document.pack, grid = document.grid.cells, points = document.grid.points;
  const ids = biomeIds(), before = cells.map(({ h }) => h);
  const realmOf = new Array(grid.length).fill(null);
  for (const cell of cells) {
    if (cell.h < LAND) continue;
    const { name } = states[cell.state];
    if (!realms[name]) throw new Error(`No lore for ${name}`);
    realmOf[cell.g] = name;
  }
  const shares = realmShares(points, realmOf, blend), of = (index, read) => shares[index].reduce((sum, [realm, share]) => sum + share * read(realms[realm]), 0);
  /** How deep in a basin a point lies, 0 to 1; only its own realm sinks. */
  const depth = (index, { at, radius, realm }) => (realmOf[index] === realm ? smooth(clamp((1 - Math.hypot(points[index][0] - at[0], points[index][1] - at[1]) / radius) * 2, 0, 1)) : 0);
  const sink = (index, value, key) => basins.reduce((sunk, basin) => sunk + (basin[key] - sunk) * depth(index, basin), value);

  const height = grid.map(({ h }, index) => {
    if (!realmOf[index]) return h;
    const land = (h - LAND) / (TOP - LAND);
    return clamp(Math.round(sink(index, LAND + (TOP - LAND) * of(index, ({ heights }) => heights.times * land ** heights.power), 'height')), LAND, TOP);
  });
  // No river may climb: where one did after this, its bed is cut down.
  for (const { cells: way } of rivers) {
    let bed = TOP;
    for (const id of way) {
      const cell = cells[id];
      if (!cell || cell.h < LAND) continue;
      bed = height[cell.g] = Math.min(bed, height[cell.g]);
    }
  }
  grid.forEach((cell, index) => {
    const base = sink(index, of(index, ({ temperature }) => temperature), 'temperature'), h = height[index];
    cell.temp = Math.round(base - (h > SEA ? (h - SEA) ** 2 / 1000 * LAPSE : 0));
    cell.prec = clamp(Math.round(sink(index, of(index, ({ rain }) => cell.prec * rain.times + rain.plus), 'rain')), 0, TOP);
    cell.h = h;
  });
  for (const cell of cells) {
    if (cell.h < LAND) continue;
    const { temp: temperature, prec: rain, h } = grid[cell.g];
    cell.h = h;
    cell.biome = ids.get(landOf(realms[realmOf[cell.g]].land, { temperature, rain, height: h, inland: cell.t, river: cell.r > 0 }));
    if (cell.biome === undefined) throw new Error(`Unknown biome in the land of ${realmOf[cell.g]}`);
  }
  // A lake keeps its freeboard under the lowest of its shore.
  for (const lake of features) {
    if (lake?.type !== 'lake' || !lake.shoreline?.length) continue;
    const lowest = (read) => Math.min(...lake.shoreline.map(read));
    lake.height = +(lake.height + lowest((id) => cells[id].h) - lowest((id) => before[id])).toFixed(2);
    lake.temp = grid[cells[lake.firstCell].g].temp;
  }
  Object.assign(document.mapCoordinates, { latN: latitudes.north, latS: latitudes.south });
  return document;
}

/** The same changes in Azgaar's own .map, whose fields are lines: what its editor opens stays what the game plays. */
export function suitAzgaarFile(text, before, after) {
  const lines = text.split('\r\n'), list = (items, read) => items.map(read).join(',');
  const swap = (read) => {
    const old = read(before), at = lines.indexOf(old);
    if (at < 0) throw new Error('The .map file does not hold the same map as the JSON');
    lines[at] = read(after);
  };
  swap(({ mapCoordinates }) => JSON.stringify(mapCoordinates));
  for (const key of ['h', 'prec', 'temp']) swap(({ grid }) => list(grid.cells, (cell) => cell[key]));
  swap(({ pack }) => list(pack.cells, ({ biome }) => biome));
  return lines.join('\r\n');
}
