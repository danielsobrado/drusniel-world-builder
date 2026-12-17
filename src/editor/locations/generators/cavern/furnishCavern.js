import { CavernFloor } from './CavernFloor.js';
import { LAKE, SHELVES } from './CavernRock.js';
import { P, flat, lerp, outline, outside } from './cavernGeometry.js';
import { cavernWays } from './cavernWays.js';
import { settle } from './settleCavern.js';
import { turnedPoint } from './TurnedBuilder.js';

const TURN = Math.PI * 2;
const HOUSES_PER_PERCH = 3;
/** Rock a perch needs between its own floor and the roofs below it. */
const ABOVE = 20;

/** Shelves high in the walls, clear of everything below them. */
function perchesFor(count, places, r) {
  const perches = [];
  for (let tries = 0; perches.length < count && tries < count * 40; tries += 1) {
    const half = r(8, 12), side = r(0, 1) < 0.5 ? -1 : 1;
    const perch = { role: 'perch', at: P(side * r(43, 48), r(19, 36), r(-106, -48)), yaw: 0, halfLength: half, halfWidth: 6.5, half };
    const points = outline(perch);
    const clear = other => Math.abs(perch.at.y - other.at.y) >= ABOVE && perch.at.y > other.at.y
      || !points.some(p => outside(other, p.x, p.z) < 2) && !outline(other).some(p => outside(perch, p.x, p.z) < 2);
    if (places.every(clear) && perches.every(clear)) perches.push(perch);
  }
  return perches;
}

/** Pillars of rock from the lake to the roof, standing clear of places, roads and the first view from the gate. */
function naturalPillars(count, places, roads, view, r) {
  const pillars = [];
  for (let tries = 0; pillars.length < count && tries < count * 60; tries += 1) {
    const x = r(-48, 48), z = r(-118, -34), radius = r(3.5, 7);
    const free = places.every(place => outside(place, x, z) > radius + 4)
      && [...roads, view].every(({ from, to, width }) => Array.from({ length: 21 }, (_, i) => lerp(from, to, i / 20)).every(p => Math.hypot(p.x - x, p.z - z) > radius + width / 2 + 4))
      && pillars.every(({ foot }) => Math.hypot(foot.x - x, foot.z - z) > 16);
    if (free) pillars.push({ foot: P(x, LAKE - 2, z), head: P(x + r(-4, 4), 62, z + r(-4, 4)), footRadius: radius, headRadius: radius * r(0.6, 1.3) });
  }
  return pillars;
}

function boatsFor(count, beds, places, r) {
  const boats = [];
  for (let tries = 0; boats.length < count && tries < 200; tries += 1) {
    const at = turnedPoint(beds.at, beds.yaw, [r(-26, 26), 0, r(13, 24)]);
    if (Math.abs(at.x) < 50 && at.z > -124 && places.every(place => outside(place, at.x, at.z) > 3.5) && boats.every(boat => flat(boat.at, at) > 6)) {
      boats.push({ at: P(at.x, LAKE + 2.52, at.z), yaw: r(0, TURN) });
    }
  }
  return boats;
}

/**
 * Fills a sound layout: what stands round the market, the homes no bridge reaches, the cavern's own
 * shape about it all, and the lights and growth along the ways.
 *
 * @param {object} layout from one of `CAVERN_FORMS`
 * @param {{ ringHouses: number, ringStalls: number, perches: number }} shared
 * @param {object} programme from `cityProgramme`
 * @param {(lo: number, hi: number) => number} r draws from the city's seed
 */
export function furnishCavern(layout, shared, programme, r) {
  const { ledge, market, districts, roads } = layout;
  const places = [ledge, market, ...districts];
  const floor = new CavernFloor(places, cavernWays(layout));
  const { unhoused, parasols, shrine, lampPosts, obelisk, censers, ...standing } = settle(floor, layout, shared, programme, r);
  const perches = perchesFor(shared.perches + Math.ceil(unhoused / HOUSES_PER_PERCH), places, r);
  const beds = districts.find(({ role }) => role === 'beds');
  const spindleTip = P(market.at.x, market.at.y + (programme.crown && market.core === 'citadel' ? 26 : 19), market.at.z);
  return {
    ...layout, ...standing,
    floor, parasols, shrine, lampPosts, obelisk, censers, perches,
    gate: P(0, ledge.at.y, 7),
    voids: [...layout.voids,
      { at: P(0, ledge.at.y + 6, ledge.at.z), rx: 15, ry: 15, rz: 13, smooth: 4 },
      { at: P(market.at.x, market.at.y + 8, market.at.z), rx: market.radius + 9, ry: 27, rz: market.radius + 9, smooth: 4 },
      { at: P(r(-30, 30), r(16, 26), r(-100, -46)), rx: r(26, 34), ry: r(26, 33), rz: r(26, 34), smooth: 5 }],
    alcoves: [
      ...districts.map(({ role, at, yaw, halfLength }) => ({ at, halfLength: halfLength + 3, halfWidth: SHELVES[role].halfWidth + 3.5, height: 15, yaw: (SHELVES[role].alongZ ? Math.PI / 2 : 0) - yaw })),
      ...perches.map(({ at, half }) => ({ at, halfLength: half + 2.5, halfWidth: 9, height: 11, yaw: Math.PI / 2 })),
    ],
    headroom: [
      ...roads.map(({ from, to, width }) => ({ from, to, halfWidth: width / 2 + 3, height: 9 })),
      { from: P(0, ledge.at.y, 7), to: P(0, ledge.at.y, -14), halfWidth: 3.6, height: 6 },
    ],
    pillars: [
      ...naturalPillars(Math.round(r(1, 4)), [...places, ...perches], roads, { from: ledge.at, to: market.at, width: 12 }, r),
      market.core === 'pillar'
        ? { foot: P(market.at.x, LAKE - 2, market.at.z), head: P(market.at.x, 62, market.at.z), footRadius: 10.6, headRadius: r(11, 15) }
        : { foot: P(market.at.x, 64, market.at.z), head: spindleTip, footRadius: r(9, 14), headRadius: 2.2 },
    ],
    spindle: market.core === 'pillar' ? null : spindleTip,
    deep: deepFits(beds),
    growth: [],
    boats: boatsFor(programme.boats, beds, places, r),
    hanging: programme.hanging,
  };
}

/** The way into the deep needs rock to run through behind the beds. */
function deepFits({ at, yaw }) {
  const end = turnedPoint(at, yaw, [-50, 0, -18]);
  return Math.abs(end.x) < 66 && end.z > -134 && end.z < -20;
}
