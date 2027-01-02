const KEYS = ['cache', 'lanes', 'loadingLanes', 'cacheMiB', 'maxRecordMiB', 'bakedSurfaces', 'townHouses', 'townCastles', 'walls', 'rockPacks', 'townPlants', 'valleysBiomes', 'groveBiomes', 'meadowFlowerBiomes', 'wildRocks', 'mining'];
const SURFACE_SOURCES = Object.freeze(['files', 'runtime']);
const BUILDERS = Object.freeze(['library', 'workshop']);
const ROCK_SETS = Object.freeze(['lab', 'authored']);
const MIB = 2 ** 20;
/** Terrain takes most of the cores already, so more threads here would slow the ground a player walks onto. */
const MOST_LANES = 2;
const lanesFor = (cores) => Math.min(MOST_LANES, Math.max(1, Math.floor((cores - 1) / 4)));

function oneOf(value, name, choices) {
  if (!choices.includes(value)) throw new Error(`labs.${name} must be one of ${choices.join(', ')}.`);
  return value;
}

/** What the address asks for, where that is a choice, and otherwise what the file says. */
function asked(wanted, parameter, value, name, choices) {
  const configured = oneOf(value, name, choices), asking = wanted.get(parameter);
  return choices.includes(asking) ? asking : configured;
}

function positive(value, name, { whole = false } = {}) {
  if (!(whole ? Number.isSafeInteger(value) : Number.isFinite(value)) || value <= 0) throw new Error(`labs.${name} must be a ${whole ? 'whole ' : ''}number above zero.`);
  return value;
}

/**
 * config/labs.yaml as the options of `createLabBuilder`, and what towns take from the labs.
 *
 * @param {object} source
 * @param {{ search?: string, cores?: number, derivedCache?: object }} surroundings `derivedCache` is that block of
 *   editor.config.yaml: lab meshes are kept only where it is on, and make room as it does
 */
export function resolveLabsConfig(source, { search = '', cores = 4, derivedCache } = {}) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('labs must be an object.');
  for (const key of Object.keys(source)) if (!KEYS.includes(key)) throw new Error(`labs.${key} is not a setting.`);
  for (const key of ['cache', 'rockPacks', 'townPlants', 'mining']) if (typeof source[key] !== 'boolean') throw new Error(`labs.${key} must be boolean.`);
  for (const key of ['valleysBiomes', 'groveBiomes', 'meadowFlowerBiomes']) {
    if (!Array.isArray(source[key]) || !source[key].every(tile => Number.isInteger(tile) && tile >= 0)) throw new Error(`labs.${key} must be a list of terrain ids.`);
  }
  const lanes = source.lanes === 'auto' ? lanesFor(cores) : positive(source.lanes, 'lanes', { whole: true });
  const loadingLanes = positive(source.loadingLanes, 'loadingLanes', { whole: true });
  const maxBytes = positive(source.cacheMiB, 'cacheMiB') * MIB, maxRecordBytes = positive(source.maxRecordMiB, 'maxRecordMiB') * MIB;
  const wanted = new URLSearchParams(search), { persistent } = derivedCache ?? {};
  const caching = wanted.get('labCache'), cached = (caching === null ? source.cache : caching !== '0') && wanted.get('ddc') !== '0';
  const kept = cached && derivedCache?.enabled !== false && persistent?.enabled;
  const bakedSurfaces = asked(wanted, 'surfaces', source.bakedSurfaces, 'bakedSurfaces', SURFACE_SOURCES);
  const townHouses = asked(wanted, 'townHouses', source.townHouses, 'townHouses', BUILDERS);
  const townCastles = asked(wanted, 'townCastles', source.townCastles, 'townCastles', BUILDERS);
  const walls = asked(wanted, 'walls', source.walls, 'walls', BUILDERS);
  const switched = (key) => (wanted.has(key) ? wanted.get(key) !== '0' : source[key]);
  const rockPacks = switched('rockPacks'), townPlants = switched('townPlants'), mining = switched('mining');
  const wildRocks = asked(wanted, 'wildRocks', source.wildRocks, 'wildRocks', ROCK_SETS);
  const biomes = (parameter, tiles) => Object.freeze(wanted.get(parameter) === '0' ? [] : [...tiles]);
  const grownTreeBiomes = Object.freeze({ valleys: biomes('valleys', source.valleysBiomes), groves: biomes('groveTrees', source.groveBiomes) });
  const meadowFlowerBiomes = biomes('meadowFlowers', source.meadowFlowerBiomes);
  return Object.freeze({ lanes, loadingLanes, bakedSurfaces, townHouses, townCastles, walls, rockPacks, townPlants, grownTreeBiomes, meadowFlowerBiomes, wildRocks, mining, cache: kept ? Object.freeze({
    maxBytes, highWatermark: persistent.highWatermark, lowWatermark: persistent.lowWatermark,
    compression: derivedCache.records?.compression ?? 'auto', maxRecordBytes,
  }) : null });
}
