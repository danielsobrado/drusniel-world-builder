import { CarvedHomes } from './cavern/carved/CarvedHomes.js';
import { furnishHold, holdFloor } from './hold/furnishHold.js';
import { alongOf, depthIn } from './hold/holdGeometry.js';
import { holdWalks } from './hold/holdWalks.js';
import { holdProgramme } from './hold/holdProgramme.js';
import { layFloors, raiseButtresses, raiseCrossing, raiseFlights, raiseParapets } from './hold/holdStructures.js';
import { peopleHold } from './hold/peopleHold.js';
import { MOUTH, planHold } from './hold/planHold.js';
import { classifyHold, shapeHold } from './hold/shapeHold.js';

/**
 * A dwarven hold of Stonehold, cut into its mountain from above. Where the drow hide under the rock, the dwarves
 * opened it: one great cut with the sky over it, its walls stepped back so that the sun reaches every street, and
 * squared homes carved side by side into each step. Forges stand along its floor; at its far end is the council hall,
 * lit by wells through the mountain.
 *
 * The homes are cut by the same rules as Umbra'kor's (cavern/carved); a clan's way of cutting is in its archetype's
 * params (config/instanced-locations.yaml). Where everything stands is a plan made from the town's seed (hold/planHold).
 */

export const bounds = { min: { x: -50, y: -6, z: -122 }, max: { x: 50, y: 52, z: 6 } };
export const open = true;

/** Where one comes in: a little before the bronze doors of the gate hall. */
const ENTRY = 7.2;

export function generate(b, params) {
  const programme = holdProgramme(params.needs, params.hold), plan = { ...planHold(programme, b.seed), programme };
  shapeHold(b, plan, params, bounds);
  layFloors(b, plan, depthIn);
  b.classify = classifyHold(b);

  const floor = holdFloor(plan);
  raiseParapets(b, plan, alongOf);
  raiseFlights(b, plan);
  raiseButtresses(b, plan);
  raiseCrossing(b, plan, floor);
  new CarvedHomes(b, params).draw(plan.homes);
  const stood = furnishHold(b, plan, floor, params.look), walks = holdWalks(plan, b.nav);
  b.residents = { walks, people: peopleHold({ plan, walks, stood, carving: params.carving, rules: params.people, seed: b.seed }) };

  b.spawn('entry', { x: 0, y: 0, z: MOUTH + ENTRY }, 0);
  b.exit('gate', { x: 0, y: 0, z: MOUTH + ENTRY + 2 }, { radius: 1.7, label: 'Open the bronze doors and step outside' });
}
