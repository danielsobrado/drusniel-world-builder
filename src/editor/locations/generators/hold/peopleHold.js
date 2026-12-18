import { drawn } from '../../../people/Wardrobe.js';
import { createRng } from '../../gen/noise.js';
import { raceOf } from '../../residents/peoplePlace.js';
import { deepestCut, styleOf } from '../cavern/carved/carveFacade.js';
import { cliffHost } from '../cavern/carved/rockHosts.js';

/** A guard's post: metres out from the front it watches and to each side of its door. */
const POST = Object.freeze({ out: 1.1, side: 1.85 });
/** A trader goes round the end of the stall to stand behind it: metres along it and from its middle. */
const COUNTER = Object.freeze({ end: 1.75, behind: 1.36 });
/** A smith stands this far to the hearth's side of the anvil. */
const AT_ANVIL = 0.8;
/** Seeds apart from those of the plan. */
const SALT = 7919;

const shuffled = (list, roll) => list.map((item) => ({ item, rank: roll() })).sort((a, b) => a.rank - b.rank).map(({ item }) => item);

/**
 * Who is about in a hold, and where each has business. These are nobody in particular, until the World Simulator names
 * people of the town (namedPlace): the watch at both great doors, a smith to each forge, a trader to each
 * stall, and neighbours on every floor.
 *
 * @param {object} options
 * @param {object} options.plan from `planHold`, with its `programme`
 * @param {import('../../residents/Walks.js').Walks} options.walks gets the ways to workplaces added
 * @param {{ kind: string, at: object, yaw: number }[]} options.stood from `furnishHold`
 * @param {object} options.carving of the clan
 * @param {{ realm: string, people: string, perHome: number, most: number, watch: string, posts: Record<string, string>, trades: Record<string, number>, hours: Record<string, number[]> }} options.rules
 *   `people` in config/instanced-locations.yaml
 * @param {number} options.seed
 * @returns {{ trade: string, race: string, seed: number, hours: ?number[], home: number, work: ?{ point: number, yaw: number }, haunts: number[], post: ?string }[]} `post`: the kind of post one stands at
 */
export function peopleHold({ plan, walks, stood, carving, rules, seed }) {
  const { homes, hall, gate, programme } = plan, roll = createRng(seed + SALT), people = [];
  const doors = homes.filter(({ manner }) => !manner).map((home) => ({ home, point: walks.nearest(home.at, 2.5) })).filter(({ point }) => point >= 0);
  const person = (trade, home, work, haunts = [], post = null) => {
    const own = Math.floor(roll() * 2 ** 31);
    people.push({ trade, race: raceOf(rules, own), seed: own, hours: trade === rules.watch ? null : rules.hours[trade] ?? rules.hours.others, home, work, haunts, post });
  };

  for (const { at, yaw } of [gate, hall]) for (const side of [-1, 1]) {
    const spot = cliffHost(at, yaw)(side * POST.side, 0, -POST.out), point = walks.lead(walks.nearest(spot), [spot]);
    if (point >= 0) person(rules.watch, point, { point, yaw }, [], 'watch');
  }

  // Those who work on the floor live round it; a neighbour may live anywhere.
  const below = shuffled(doors.filter(({ home }) => home.level === 0), roll), lodging = (index) => below[index % below.length].point;
  let lodgers = 0;
  for (const forge of homes.filter(({ manner }) => manner === 'forge')) {
    const { room } = forge, host = cliffHost(forge.at, forge.yaw), depth = deepestCut(styleOf(carving, forge));
    const { along, in: [near, far] } = room.furniture.find(({ kind }) => kind === 'anvil'), inward = depth + room.deep - (near + far) / 2;
    const u = along[0] - AT_ANVIL, point = walks.lead(walks.nearest(forge.at), [host(0, 0, 0.4), host(0, 0, depth + 0.6), host(u, 0, inward)]);
    if (point >= 0) person(rules.posts.forge, lodging(lodgers += 1), { point, yaw: forge.yaw + Math.PI / 2 }, [], 'forge');
  }
  for (const { at, yaw } of stood.filter(({ kind }) => kind === 'stall')) {
    const spot = (x, z) => ({ x: at.x + x * Math.cos(yaw) + z * Math.sin(yaw), y: at.y, z: at.z - x * Math.sin(yaw) + z * Math.cos(yaw) });
    for (const end of [1, -1]) {
      const side = spot(end * COUNTER.end, -COUNTER.behind * 0.6), behind = [spot(end * COUNTER.end, COUNTER.behind), spot(0, COUNTER.behind)];
      const point = walks.lead(walks.nearest(side), [side, ...behind]);
      if (point < 0) continue;
      person(rules.posts.stall, lodging(lodgers += 1), { point, yaw: yaw + Math.PI }, [], 'stall');
      break;
    }
  }

  const gateway = walks.nearest({ x: gate.at.x, y: 0, z: gate.at.z - 2 }), wanted = Math.min(rules.most, Math.round(programme.homes * rules.perHome)) - people.length;
  const neighbours = shuffled(doors, roll), along = walks.points.map((_, index) => index).filter((index) => walks.links[index].length > 1);
  for (let index = 0; index < wanted; index += 1) {
    const { point } = neighbours[index % neighbours.length], leads = walks.towards(point);
    const reached = shuffled(along.filter((other) => leads[other] >= 0), roll).slice(0, 5);
    // Whoever works in the mountain comes and goes by the gate.
    const trade = drawn(rules.trades, Math.floor(roll() * 2 ** 31)), leaves = rules.gateway.includes(trade) && leads[gateway] >= 0;
    person(trade, point, null, leaves ? [gateway, ...reached.slice(0, 3)] : reached);
  }
  return people;
}
