import { LAKE, SHELVES } from './CavernRock.js';
import { P, flat, lerp, outline, outside, spot } from './cavernGeometry.js';
import { turnedPoint } from './TurnedBuilder.js';

const TURN = Math.PI * 2;
const RING_TURNS = 24;
/** Rock a perch needs between its own floor and the roofs below it. */
const ABOVE = 20;

/** Houses and stalls round the market, evenly mixed. A pillar's houses are cut into it and its stalls stand out on the rim. */
function ringOf({ ringHouses, ringStalls }, { core, radius }, turn, ends) {
  const near = (angle, at, r) => ends.some(end => Math.hypot(end.x - at.x - Math.cos(angle) * r, end.z - at.z - Math.sin(angle) * r) < 5);
  if (core === 'pillar') {
    const houses = Array.from({ length: ringHouses }, (_, i) => ({ angle: turn + i / ringHouses * TURN, stall: false, radius: 13.4 }));
    const stalls = Array.from({ length: 12 }, (_, i) => ({ angle: turn + (i + 0.5) / 12 * TURN, stall: true, radius: radius - 3.6 }))
      .filter(({ angle, radius: r }) => !near(angle, ends.centre, r));
    return [...houses, ...stalls.filter((_, i) => Math.floor(i * ringStalls / stalls.length) !== Math.floor((i + 1) * ringStalls / stalls.length))];
  }
  const total = ringHouses + ringStalls;
  return Array.from({ length: total }, (_, i) => ({
    angle: turn + i / total * TURN, stall: Math.floor(i * ringStalls / total) !== Math.floor((i + 1) * ringStalls / total),
  }));
}

/** Crystals round the market: against the citadel or the square's middle, or in the rock between a pillar's houses. */
function lampsOf({ core }, houses, gap) {
  if (core === 'pillar') return { count: houses.length, radius: 14.6, turn: houses[0].angle + gap };
  return core === 'square' ? { count: 4, radius: 3.6, turn: 0 } : { count: 6, radius: 8.4, turn: 0 };
}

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
  const ends = roads.flatMap(({ from, to }) => [from, to]);
  const clearOfRoads = (p, reach = 2.6) => ends.every(end => flat(end, p) > reach);
  ends.centre = market.at;
  const onMarket = (angle, radius) => P(market.at.x + Math.cos(angle) * radius, market.at.y, market.at.z + Math.sin(angle) * radius);
  const radius = market.radius - (market.core === 'square' ? 5.6 : 7.5);
  // Of many ways to turn the ring, the one that leaves the bridges the most open ground.
  const ring = Array.from({ length: RING_TURNS }, () => ringOf(shared, market, r(0, TURN), ends))
    .map(slots => [Math.min(...slots.flatMap(slot => ends.map(end => flat(end, onMarket(slot.angle, slot.radius ?? radius))))), slots])
    .reduce((best, entry) => (entry[0] > best[0] ? entry : best))[1];
  const between = ring.filter(({ stall }) => market.core !== 'pillar' || !stall);
  const gap = between.length > 1 ? (between[1].angle - between[0].angle) / 2 : 1;
  const inner = { citadel: 9.6, pillar: 17.4, square: 5.6 }[market.core];
  const every = Math.max(1, Math.ceil(between.length / 4));
  const rimRadius = market.radius - 3.3, rimStalls = ring.filter(({ stall }) => stall && market.core === 'pillar');
  const perches = perchesFor(shared.perches, places, r);
  const beds = districts.find(({ role }) => role === 'beds');
  const spindleTip = P(market.at.x, market.at.y + (programme.crown && market.core === 'citadel' ? 26 : 19), market.at.z);
  return {
    ...layout,
    gate: P(0, ledge.at.y, 7),
    market: { ...market, ring, crown: programme.crown, ringRadius: radius, lamps: lampsOf(market, between, gap) },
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
    perches,
    pillars: [
      ...naturalPillars(Math.round(r(1, 4)), [...places, ...perches], roads, { from: ledge.at, to: market.at, width: 12 }, r),
      market.core === 'pillar'
        ? { foot: P(market.at.x, LAKE - 2, market.at.z), head: P(market.at.x, 62, market.at.z), footRadius: 10.6, headRadius: r(11, 15) }
        : { foot: P(market.at.x, 64, market.at.z), head: spindleTip, footRadius: r(9, 14), headRadius: 2.2 },
    ],
    spindle: market.core === 'pillar' ? null : spindleTip,
    deep: deepFits(beds),
    lampPosts: [
      ...between.filter((_, i) => i % every === 0).map(({ angle }) => onMarket(angle + gap, inner)),
      ...districts.flatMap(district => (district.role === 'homes' ? [-0.5, 0.5].map(t => spot(district, t * district.halfLength, 5))
        : district.role === 'compound' ? [spot(district, 8, 4.6)] : [])),
    ].filter(p => clearOfRoads(p, 2)),
    marketGrowth: Array.from({ length: 10 }, (_, i) => i / 10 * TURN + 0.2)
      .filter(angle => clearOfRoads(onMarket(angle, rimRadius), 3.2) && rimStalls.every(stall => flat(onMarket(stall.angle, stall.radius), onMarket(angle, rimRadius)) > 3.4)),
    ledgeGrowth: [-1, 1].filter(side => clearOfRoads(P(side * 6.4, ledge.at.y, ledge.at.z - 4))),
    growth: [],
    shrine: { at: P(-6.8, ledge.at.y, ledge.at.z + 2.5), yaw: 0.6 },
    obelisk: programme.temple ? (market.core === 'square' ? market.at : onMarket(between[0].angle + gap, market.core === 'pillar' ? 19 : market.radius - 8)) : null,
    censers: programme.temple && between.length > 2 ? [1, 2].map(i => ({ at: onMarket(between[i].angle + gap, market.core === 'pillar' ? 19 : market.radius - 8), yaw: r(0, TURN) })) : [],
    boats: boatsFor(programme.boats, beds, places, r),
  };
}

/** The way into the deep needs rock to run through behind the beds. */
function deepFits({ at, yaw }) {
  const end = turnedPoint(at, yaw, [-50, 0, -18]);
  return Math.abs(end.x) < 66 && end.z > -134 && end.z < -20;
}
