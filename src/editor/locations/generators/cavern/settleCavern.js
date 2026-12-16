import { P } from './cavernGeometry.js';
import { DISTRICTS, LEDGE, PARASOLS, dressed } from './placeDressing.js';
import { turnedPoint } from './TurnedBuilder.js';

const TURN = Math.PI * 2;
/** Floor each thing takes up: the radius of what a walker cannot enter, or of what is seen. */
const SIZE = Object.freeze({ citadel: 3.75, house: 2.9, stall: 2.1, crystal: 0.7, lampPost: 0.38, growth: 0.8, parasol: 0.45, obelisk: 0.95, censer: 0.48, shrine: 1.35 });

/** How far from the middle things stand round each kind of market, nearest wish first. `rim` is the market's radius. */
const MARKET = Object.freeze({
  citadel: { house: rim => [rim - 7.5], stall: rim => [rim - 7.5], crystal: rim => [9.6, rim - 1.6], lampPost: rim => [9.6, rim - 2.6], monument: rim => [rim - 8, rim - 2.6] },
  pillar: { house: () => [13.4], stall: rim => [rim - 2.2], crystal: () => [14.6], lampPost: rim => [19.4, rim - 2], monument: rim => [rim - 2.4] },
  square: { house: rim => [rim - 5.6], stall: rim => [rim - 5.6], crystal: () => [3.4], lampPost: rim => [3.6, rim - 2.4], monument: () => [0, 3.4] },
});
const RIM_GROWTH = [3.3, 2.2, 4.4];

/** Wished spot first, then others ever further along (z or x) and at the other distances given. */
const SHIFTS = [0, ...Array.from({ length: 10 }, (_, index) => (index + 1) * 1.2).flatMap(shift => [shift, -shift])];
/** Where else on each place a thing may stand when its wished line is taken: [across] or, on the beds, [out]. */
const ELSEWHERE = Object.freeze({ ledge: [], homes: [5.2, 4.2], compound: [-5.25], beds: [4.6, 0] });

const ringAngles = (ideal, reach) => {
  const steps = Math.max(1, Math.round(reach / 0.05));
  return [ideal, ...Array.from({ length: steps }, (_, index) => (index + 1) / steps * reach).flatMap(shift => [ideal + shift, ideal - shift])];
};

/**
 * Finds every solid of a city its place on the floor: the market's houses, stalls and lights, then each
 * district's, then the ledge's. What has no room is left out; houses left out are counted in `unhoused`.
 */
export function settle(floor, { ledge, market, districts }, { ringHouses, ringStalls }, programme, r) {
  const around = MARKET[market.core], rim = market.radius;
  const onMarket = ({ angle, radius }) => P(market.at.x + Math.cos(angle) * radius, market.at.y, market.at.z + Math.sin(angle) * radius);
  const standRound = (kind, ideal, reach, radii = around[kind](rim)) => floor.take(
    radii.flatMap(radius => ringAngles(ideal, reach).map(angle => ({ angle, radius }))), SIZE[kind], onMarket);

  if (market.core === 'citadel') floor.found(market.at, SIZE.citadel);
  const turn = r(0, TURN), total = ringHouses + ringStalls, ring = [];
  for (let index = 0; index < total; index += 1) {
    const stall = Math.floor(index * ringStalls / total) !== Math.floor((index + 1) * ringStalls / total);
    const spot = standRound(stall ? 'stall' : 'house', turn + index / total * TURN, Math.PI);
    if (spot) ring.push({ ...spot, stall });
  }
  const monument = (kind) => {
    const spot = floor.take(around.monument(rim).flatMap(radius => ringAngles(r(0, TURN), Math.PI).map(angle => ({ angle, radius }))), SIZE[kind], onMarket);
    return spot && onMarket(spot);
  };
  const obelisk = programme.temple ? monument('obelisk') : null;
  const censers = programme.temple ? [1, 2].map(() => monument('censer')).filter(Boolean).map(at => ({ at, yaw: r(0, TURN) })) : [];
  const evenly = (count, kind, reach, radii) => Array.from({ length: count }, (_, index) => standRound(kind, turn + (index + 0.5) / count * TURN, reach, radii)).filter(Boolean);
  const crystals = evenly(market.core === 'square' ? 4 : 6, 'crystal', 0.5);
  const lampPosts = evenly(4, 'lampPost', 0.7).map(onMarket);
  const marketGrowth = evenly(10, 'growth', 0.25, RIM_GROWTH.map(inset => rim - inset))
    .map(({ angle, radius }) => ({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius }));

  /** Places things given in a place's own frame, each at its wish or at the nearest spot that is free. */
  const standOn = (place, role, wishes, radiusOf, shifts = SHIFTS) => {
    const pointOf = ({ x, z }) => turnedPoint(place.at, place.yaw ?? 0, [x, 0, z]);
    const spots = wish => [role === 'beds' ? wish.z : wish.x, ...ELSEWHERE[role]].flatMap(line => shifts.map(shift => (role === 'beds'
      ? { ...wish, x: wish.x + shift, z: line } : { ...wish, x: line, z: wish.z + shift })));
    return wishes.map(wish => floor.take(spots(wish), radiusOf(wish), pointOf)).filter(Boolean);
  };
  const crystalSize = ({ size }) => SIZE.crystal * size;

  let unhoused = ringHouses - ring.filter(({ stall }) => !stall).length;
  const settled = districts.map(dressed).map((district) => {
    const { role, at, yaw } = district, { built, houseAt } = DISTRICTS[role];
    for (const [x, z, radius] of built(district)) floor.found(turnedPoint(at, yaw, [x, 0, z]), radius);
    const houses = district.houses?.filter(along => standOn(district, role, [houseAt(along)], () => SIZE.house, [0]).length) ?? [];
    unhoused += Math.max(0, (district.houses?.length ?? 0) - houses.length);
    if (role !== 'beds') {
      const posts = role === 'homes' ? [-0.5, 0.5].map(t => ({ x: 5, z: t * district.halfLength })) : [{ x: -4.6, z: 8 }];
      for (const { x, z } of standOn(district, role, posts, () => SIZE.lampPost)) lampPosts.push(turnedPoint(at, yaw, [x, 0, z]));
    }
    return {
      ...district,
      ...(district.houses ? { houses } : {}),
      crystals: standOn(district, role, district.crystals, crystalSize).map(crystal => ({ ...crystal, beside: houses.includes(crystal.beside) ? crystal.beside : houses[0] })),
      growth: standOn(district, role, district.growth, () => SIZE.growth),
    };
  });

  const beds = districts.find(({ role }) => role === 'beds');
  const [shrine] = standOn(ledge, 'ledge', [{ x: -6.8, z: 2.5 }, { x: 6.8, z: 2.5 }], () => SIZE.shrine);
  return {
    unhoused, obelisk, censers, lampPosts, districts: settled,
    ledge: {
      ...ledge,
      crystals: standOn(ledge, 'ledge', LEDGE.crystals(), crystalSize),
      growth: standOn(ledge, 'ledge', LEDGE.growth(), () => SIZE.growth),
    },
    market: { ...market, ring, crystals, growth: marketGrowth, crown: programme.crown },
    parasols: standOn(beds, 'beds', PARASOLS, ({ size }) => SIZE.parasol * size),
    shrine: shrine ? { at: turnedPoint(ledge.at, 0, [shrine.x, 0, shrine.z]), yaw: 0.6 } : null,
  };
}
