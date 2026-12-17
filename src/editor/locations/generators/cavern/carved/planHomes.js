import { createRng } from '../../../gen/noise.js';
import { LAKE } from '../CavernRock.js';
import { outside } from '../cavernGeometry.js';
import { turnedPoint } from '../TurnedBuilder.js';
import { roomFor } from './homeRoom.js';

const P = (x, y, z) => ({ x, y, z });
const ACROSS = Math.PI / 2;
/** Keeps the homes' own draws from shifting anything else a city's seed decides. */
const HOMES_STREAM = 0x6a3e;
/** Houses of a terrace stand this far apart (placeDressing); neighbours share the rock between them. */
const NEIGHBOUR = 7.6;

/**
 * Every home of a city: where it is, which way it looks and how large it is cut. `front` is cut into a wall of
 * rock, `spire` out of a stalagmite, `hanging` out of a stalactite. `at` is the foot of its door, or of its
 * middle for the round ones.
 *
 * @param {object} plan of a cavern (planCavern, authoredCavern)
 * @param {number} seed
 * @param {{ count: number, crowned: boolean }} due how many hanging houses the city gets, and whether a crown is built on its great house
 */
export function planHomes(plan, seed, { count, crowned }) {
  const roll = createRng(seed ^ HOMES_STREAM), r = (lo, hi) => lo + (hi - lo) * roll();
  const { market, districts, perches } = plan, homes = [];
  const front = (place, yaw, [x, z], turn, depth, home) => {
    const look = yaw + turn, middle = turnedPoint(place, yaw, [x, 0, z]);
    homes.push({ type: 'front', yaw: look, at: P(middle.x + Math.sin(look) * depth / 2, place.y, middle.z + Math.cos(look) * depth / 2), ...home });
  };

  if (market.core === 'citadel') homes.push({ type: 'spire', at: market.at, yaw: 0, radius: 3.7, height: 12.6, great: true, crowned });
  for (const { angle, radius, stall } of market.ring) {
    if (stall) continue;
    const at = P(market.at.x + Math.cos(angle) * radius, market.at.y, market.at.z + Math.sin(angle) * radius);
    const inward = Math.atan2(-Math.cos(angle), -Math.sin(angle));
    if (market.core === 'pillar') front(at, inward + Math.PI, [0, 0], 0, 4.4, { width: r(5.2, 5.6), height: r(5, 8.5), rock: { wide: 3, deep: 5, over: 3 } });
    else homes.push({ type: 'spire', at, yaw: inward, radius: r(2.45, 2.75), height: r(5.2, 9) });
  }
  for (const { role, at, yaw, houses, storeys } of districts) {
    if (role === 'homes') {
      for (const z of houses) {
        const beside = side => houses.some(other => (other - z) * side > 0 && Math.abs(other - z) < NEIGHBOUR);
        front(at, yaw, [-5.4, z], ACROSS, 5, { width: r(5.6, 6.1), height: r(...storeys) + 0.6, rock: { wide: beside(1) && beside(-1) ? 3.9 : 3.05, deep: 10, over: 9 } });
      }
    } else if (role === 'compound') {
      homes.push(...cutCourt(at, yaw));
      for (const [z, height] of [[-15, 9], [3, 7]]) front(at, yaw, [3.6, z], -ACROSS, 5.4, { width: 7, height, rock: { wide: 4.6, deep: 10, over: 9 }, great: true });
    }
  }
  for (const { at, half } of perches) {
    const side = Math.sign(at.x);
    for (let offset = 3.5 - half; offset <= half - 3; offset += 6.2) {
      front(at, 0, [side * 1.5, offset], -side * ACROSS, 4.2, { width: 5.2, height: r(4.4, 8), far: true, rock: { wide: 3.2, deep: 8, over: 7 } });
    }
  }
  openHome(homes, districts, market);
  homes.push(...hangingHouses(plan, count, r));
  return homes;
}

/** One home on the terraces stands open: the one whose door is nearest the market, so that people come by it. */
function openHome(homes, districts, { at: market }) {
  const terraces = districts.filter(({ role }) => role === 'homes'), away = ({ at }) => Math.hypot(at.x - market.x, at.z - market.z);
  const [nearest] = homes.filter(({ type, far, at }) => type === 'front' && !far && terraces.some(place => place.at.y === at.y && outside(place, at.x, at.z) < 0))
    .toSorted((a, b) => away(a) - away(b));
  if (nearest) nearest.room = roomFor(nearest);
}

/** The yard sunk in the cliff between a compound's two houses, in the district's own frame: its mouth, middle, half width and depth. */
const COURT = Object.freeze({ mouth: 0.9, middle: -6, half: 4.05, deep: 6, height: 10.6, gallery: 1.1 });

/** The great house round its yard: three faces of one height, so that one gallery runs round all of them. */
function cutCourt(place, yaw) {
  const { mouth, middle, half, deep, height, gallery } = COURT, wing = deep - 0.6, back = mouth + deep;
  const face = (x, z, turn, home) => ({ type: 'front', yaw: yaw + turn, at: turnedPoint(place, yaw, [x, 0, z]), height, great: true, court: true, ...home });
  return [
    face(back, middle, -ACROSS, { width: half * 2 - 0.1, rock: { wide: half + 0.5, deep: 6, over: 9 }, gallery: { rail: [gallery - half, half - gallery] } }),
    // Seen from the yard one wing runs away to the left, the other to the right.
    ...[[-1, 0], [1, Math.PI]].map(([side, turn]) => face(back - 0.05 - wing / 2, middle + side * half, turn, {
      width: wing, rock: { wide: wing / 2 + 0.2, deep: 3, over: 9 }, gallery: { rail: side < 0 ? [-wing / 2, wing / 2 - gallery] : [gallery - wing / 2, wing / 2] },
    })),
  ];
}

/** Room a hanging house keeps from everything below and beside it, seen from above, and over the highest of it. */
const CLEAR = 4.5, ABOVE = 11, ROOF = 64;

/** Stalactites over the open void, where nothing stands beneath and no road passes. */
function hangingHouses({ ledge, market, districts, roads, perches, pillars, spindle }, count, r) {
  const places = [ledge, market, ...districts, ...perches.map(({ at, half }) => ({ role: 'perch', at, yaw: 0, halfLength: half, halfWidth: 6.5 }))];
  const houses = [];
  for (let tries = 0; houses.length < count && tries < 600; tries += 1) {
    const top = r(3.9, 4.8), x = r(-34, 34), z = r(-104, -44), height = r(8.4, 11);
    const y = Math.max(ledge.at.y, market.at.y, ...districts.map(({ at }) => at.y)) + ABOVE + r(0, 5);
    const clear = places.every(place => outside(place, x, z) > top + CLEAR * (place.core ? 0.4 : 1))
      && roads.every(({ from, to, width }) => Array.from({ length: 13 }, (_, i) => i / 12).every(t => Math.hypot(from.x + (to.x - from.x) * t - x, from.z + (to.z - from.z) * t - z) > width / 2 + top))
      && pillars.every(({ foot, head, footRadius, headRadius }) => Math.hypot((foot.x + head.x) / 2 - x, (foot.z + head.z) / 2 - z) > Math.max(footRadius, headRadius) + top + 3)
      && (!spindle || Math.hypot(spindle.x - x, spindle.z - z) > 18)
      && houses.every(other => Math.hypot(other.at.x - x, other.at.z - z) > 20);
    if (!clear || y + height > ROOF - 10) continue;
    houses.push({ type: 'hanging', at: P(x, y, z), yaw: Math.atan2(market.at.x - x, market.at.z - z), radius: top * 0.66, top, height, great: true, drop: Math.min(r(4, 7), y - LAKE - 8) });
  }
  return houses;
}
