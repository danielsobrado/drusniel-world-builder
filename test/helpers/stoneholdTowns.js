import { LocationNav } from '../../src/editor/locations/LocationNav.js';
import { createRng } from '../../src/editor/locations/gen/noise.js';
import { deepestCut, styleOf } from '../../src/editor/locations/generators/cavern/carved/carveFacade.js';
import { blockFront } from '../../src/editor/locations/generators/cavern/carved/homeRock.js';
import { furnishHold, holdFloor } from '../../src/editor/locations/generators/hold/furnishHold.js';
import { depthIn } from '../../src/editor/locations/generators/hold/holdGeometry.js';
import { holdProgramme } from '../../src/editor/locations/generators/hold/holdProgramme.js';
import { layFloors, raiseCrossing, raiseFlights } from '../../src/editor/locations/generators/hold/holdStructures.js';
import { planHold } from '../../src/editor/locations/generators/hold/planHold.js';
import { factionOf } from '../../src/editor/locations/settlementFaction.js';
import { catalog, exported, townOf } from './umbrakorTowns.js';

/** Every dwarven town of the map with the clan, site and plan its hold gets in the game. */
export const holds = Object.entries(exported.towns).filter(([, { region }]) => region === 'stonehold').map(([id, needs]) => {
  const town = townOf(id), faction = factionOf(town, catalog.entrances.stonehold.factions);
  const base = catalog.settlementSite({ id: Number(id), name: needs.name, realm: 'stonehold', faction });
  const site = { ...base, params: { ...base.params, needs } }, programme = holdProgramme(needs, site.params.hold);
  return { id, needs, town, faction, site, programme, plan: { ...planHold(programme, site.seed), programme } };
});

/** The floors, flights, solids and goods of a plan as a walker meets them, with nothing drawn. */
export function walkable(plan, { carving, look }, seed) {
  const nav = new LocationNav(), random = createRng(seed), nothing = () => {};
  const b = { nav, seed, random, range: (lo, hi) => lo + random() * (hi - lo), prop: nothing, light: nothing, flame: nothing, shaft: nothing };
  layFloors(b, plan, depthIn);
  const floor = holdFloor(plan);
  raiseFlights(b, plan);
  raiseCrossing(b, plan, floor);
  for (const home of plan.homes) {
    const style = styleOf(carving, home);
    blockFront(nav, home, home.room && { width: style.door[0], depth: deepestCut(style) });
  }
  const stood = furnishHold(b, plan, floor, look);
  return { nav, floor, stood, spawns: { entry: { x: 0, y: 0, z: plan.gate.at.z + 7.2 } } };
}
