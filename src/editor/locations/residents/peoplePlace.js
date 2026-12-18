import { REGION_RACES } from '../../../worldIdentity/RegionBuildings.generated.js';
import { drawn } from '../../people/Wardrobe.js';
import { createRng } from '../gen/noise.js';

/** People stay about this far from where they belong, and go to this many places there. */
const ROUNDS = 28, HAUNTS = 5;
/** A watch stands this far from a way out, and its two this far apart. */
const WATCH = Object.freeze({ near: 2.6, far: 7, apart: 2.4 });
const SALT = 7919;

const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y) * 2;

/** The race of somebody in a town of a people, by the shares in config/region-peoples.yaml. */
export const raceOf = ({ realm, people }, seed) => drawn(REGION_RACES[realm][people], seed);

/**
 * Who is about in a place that has no plan of its own for them.
 *
 * @param {object} options
 * @param {import('./Walks.js').Walks} options.walks
 * @param {{ kind: string, at: object, yaw: number }[]} options.stations where work is done, as the generator set them
 * @param {{ x: number, y: number, z: number }[]} options.exits
 * @param {{ realm: string, people: string, count: number, watch?: string, posts?: Record<string, string>, trades: Record<string, number> }} options.rules
 *   `people` of the archetype in config/instanced-locations.yaml
 * @param {number} options.seed
 * @returns {object[]} as from `peopleHold`
 */
export function peoplePlace({ walks, stations, exits, rules, seed }) {
  const roll = createRng(seed + SALT), people = [], { points } = walks, taken = new Set();
  const person = (trade, home, work, haunts = [], post = null) => {
    const own = Math.floor(roll() * 2 ** 31);
    people.push({ trade, race: raceOf(rules, own), seed: own, hours: null, home, work, haunts, post });
  };
  const look = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

  if (rules.watch) for (const exit of exits) {
    const near = points.map((point, index) => ({ point, index, away: apart(point, exit) })).filter(({ away }) => away > WATCH.near && away < WATCH.far).sort((a, b) => a.away - b.away);
    const [first] = near, second = near.find(({ point }) => first && apart(point, first.point) > WATCH.apart);
    for (const post of [first, second]) if (post && !taken.has(post.index)) {
      taken.add(post.index);
      person(rules.watch, post.index, { point: post.index, yaw: look(exit, post.point) }, [], 'watch');
    }
  }
  for (const { kind, at } of stations) {
    const trade = rules.posts?.[kind], point = trade ? walks.nearest(at, 4) : -1;
    if (point < 0 || taken.has(point)) continue;
    taken.add(point);
    person(trade, point, { point, yaw: look(points[point], at) }, [], kind);
  }
  const free = points.map((_, index) => index).filter((index) => walks.links[index].length > 2 && !taken.has(index));
  // A small place is not crowded.
  for (let left = Math.min(rules.count, Math.floor(free.length / 9)) - people.length; left > 0; left -= 1) {
    const home = free[Math.floor(roll() * free.length)], near = free.filter((index) => apart(points[index], points[home]) < ROUNDS);
    person(drawn(rules.trades, Math.floor(roll() * 2 ** 31)), home, null, Array.from({ length: HAUNTS }, () => near[Math.floor(roll() * near.length)]));
  }
  return people;
}
