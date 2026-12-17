import { hash32 } from '../stylized/scatterMath.js';
import { BEAST_DEN } from '../world/settlements/lairs/LairKinds.js';
import { denForm } from '../world/settlements/lairs/denForm.js';
import { planToWorld } from '../world/settlements/view/SettlementPlacements.js';

/**
 * Who lives where: herds in the open country, beasts in their caves, and what is kept in a town. Every group follows from
 * the world's seed, so the same animals are found in the same places. Canonical metres.
 *
 * A group is `{ id, members }`; a member `{ id, name, seed, home, wander, burrow }`, `burrow` being the cave it goes into.
 */

/** Metres a herd keeps together in, and how far from home each kind of animal strays. */
const HERD = 9, STRAY = Object.freeze({ herd: 16, den: 8, town: 7 });
/** Metres before the mouth of a cave at which its beasts are out of it, and how far about that they lie. */
const BEFORE = 2.2, LITTER = 6;
const TRIES = 8;

const part = (seed, salt) => hash32(seed ^ Math.imul(salt, 0x9e3779b1)) / 0x100000000;
const within = (x, z, focus, radius) => Math.hypot(x - focus.x, z - focus.z) <= radius;
const round = ({ x, z }, seed, radius) => { const turn = part(seed, 1) * Math.PI * 2, out = Math.sqrt(part(seed, 2)) * radius; return { x: x + Math.sin(turn) * out, z: z + Math.cos(turn) * out }; };

/** Animals of one place, each at a home it can stand on. */
function settle(id, names, { seed, middle, spread, wander, canStand, burrow = null }) {
  const members = names.flatMap((name, index) => {
    const own = hash32(seed ^ Math.imul(index + 1, 0x85ebca6b));
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      const home = round(middle, hash32(own ^ attempt), spread);
      if (canStand(home.x, home.z)) return [{ id: `${id}:${index}`, name, seed: own, home, wander, burrow }];
    }
    return [];
  });
  return { id, members };
}

/**
 * The herds that may be near, as `[id, make]`: `make` finds out who they are, or null where none is.
 * @param {{ bestiary: import('./Bestiary.js').Bestiary, focus: { x: number, z: number }, radius: number, worldSeed: number, tileAt: (x: number, z: number) => number, canStand: (x: number, z: number) => boolean, settled: (x: number, z: number) => boolean }} world
 */
export function herdsNear({ bestiary, focus, radius, worldSeed, tileAt, canStand, settled }) {
  const { country, settled: share } = bestiary.config, herds = [], cell = (value) => Math.floor(value / country);
  for (let i = cell(focus.x - radius); i <= cell(focus.x + radius); i += 1) for (let j = cell(focus.z - radius); j <= cell(focus.z + radius); j += 1) {
    const seed = hash32(worldSeed ^ Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x6ea5), id = `herd:${i}:${j}`;
    if (part(seed, 3) >= share) continue;
    const middle = { x: (i + 0.15 + part(seed, 4) * 0.7) * country, z: (j + 0.15 + part(seed, 5) * 0.7) * country };
    if (!within(middle.x, middle.z, focus, radius)) continue;
    herds.push([id, () => {
      const living = settled(middle.x, middle.z) ? null : bestiary.livingAt('herds', tileAt(middle.x, middle.z), seed);
      return living && settle(id, Array(living.count).fill(living.name), { seed, middle, spread: HERD, wander: STRAY.herd, canStand });
    }]);
  }
  return herds;
}

/** The cave of a planned den: where its beasts lie, and the spot before its mouth. */
function burrowOf(settlement, { buildings }, tileSize) {
  const { x, z, yaw, variant } = buildings.find(({ kind }) => kind === BEAST_DEN), { chamber, footprint } = denForm(variant), sin = Math.sin(yaw), cos = Math.cos(yaw);
  // The mesh's +x is the footprint's −x (FormedKinds).
  const at = (across, out) => planToWorld(settlement, tileSize, x - cos * across + sin * out, z + sin * across + cos * out);
  return { chamber: at(chamber.x, chamber.z), mouth: at(0, footprint[1] / 2 + BEFORE) };
}

/** Beasts of one cave, or the animals of one town; null where nobody keeps any. */
export function animalsOf(settlement, plan, { bestiary, worldSeed, tileSize, tileAt, canStand }) {
  const seed = hash32(worldSeed ^ Math.imul(settlement.id, 0x2545f491)), { profile } = plan;
  if (settlement.outpost === 'den') {
    const burrow = burrowOf(settlement, plan, tileSize), living = bestiary.livingAt('dens', tileAt(burrow.mouth.x, burrow.mouth.z), seed);
    return living && settle(`den:${settlement.id}`, Array(living.count).fill(living.name), { seed, middle: burrow.mouth, spread: LITTER, wander: STRAY.den, canStand, burrow });
  }
  if (settlement.outpost || profile.gatePost) return null;
  const middle = planToWorld(settlement, tileSize, 0, 0);
  return settle(`town:${settlement.id}`, bestiary.inTown(seed), { seed, middle, spread: profile.radius * 0.8, wander: STRAY.town, canStand });
}
