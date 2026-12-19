import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { resolveLocationCatalog } from '../../src/editor/locations/LocationCatalog.js';
import { cityProgramme } from '../../src/editor/locations/generators/cavern/cityProgramme.js';
import { planCavern } from '../../src/editor/locations/generators/cavern/planCavern.js';
import { LOCATION_GENERATORS } from '../../src/editor/locations/generators/index.js';
import { factionOf } from '../../src/editor/locations/settlementFaction.js';
import { settlementsFromBurgs } from '../../src/editor/world/settlements/SettlementData.js';

const MAP = 'maps/Ilondar Full 2026-07-23-20-37.json';
const FRAME = { sourceWidth: 1, sourceHeight: 1, bounds: { minCellX: 0, minCellZ: 0, widthCells: 1, heightCells: 1 } };
const STEP = 0.75;

export const catalog = resolveLocationCatalog(yaml.load(readFileSync('config/instanced-locations.yaml', 'utf8')), { generatorKeys: Object.keys(LOCATION_GENERATORS) });
export const exported = JSON.parse(readFileSync(`public/${catalog.policy.townNeeds}`, 'utf8'));
const burgs = new Map(settlementsFromBurgs(JSON.parse(readFileSync(MAP, 'utf8')).pack.burgs, FRAME).map(town => [town.id, town]));

/** A town of the map by its burg's id. */
export const townOf = (id) => burgs.get(Number(id));

/** Every underground town of the map with the faction, site and plan it gets in the game. */
export const cities = Object.entries(exported.towns).filter(([, { region }]) => region === 'umbrakor').map(([id, needs]) => {
  const town = burgs.get(Number(id)), faction = factionOf(town, catalog.entrances.umbrakor.factions);
  const base = catalog.settlementSite({ id: Number(id), name: needs.name, realm: 'umbrakor', faction });
  const site = { ...base, params: { ...base.params, needs } };
  const programme = cityProgramme(needs, site.params.town);
  return { id, needs, town, faction, site, programme, plan: planCavern(programme, site.seed) };
});

/** Every spot a walker reaches from the gate. */
export function walk({ nav, spawns: { entry } }) {
  const queue = [[0, 0, entry.y]], seen = new Map([['0,0', [{ x: entry.x, y: entry.y, z: entry.z }]]]);
  while (queue.length) {
    const [i, j, y] = queue.pop(), x = entry.x + i * STEP, z = entry.z + j * STEP;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const { blocked, position, supportHeight } = nav.resolve({ start: { x, y, z }, displacement: { x: di * STEP, z: dj * STEP } });
      const key = `${i + di},${j + dj}`, known = seen.get(key) ?? [];
      if (blocked || known.some(spot => Math.abs(spot.y - supportHeight) < 1)) continue;
      seen.set(key, [...known, { x: position.x, y: supportHeight, z: position.z }]);
      queue.push([i + di, j + dj, supportHeight]);
    }
  }
  return [...seen.values()].flat();
}
