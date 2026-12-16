import { P, facing, rim, spot, LANE } from './cavernGeometry.js';

/**
 * The shapes a cavern can take. Each form lays out the ledge, the market and the districts it is
 * asked for, and joins them with roads. `r(lo, hi)` draws from the city's seed. A form may return a
 * plan with faults; the planner checks it and asks again.
 */

const FRONT_Z = -23;
const home = (count) => 5.6 + (count - 1) * 3.7;
const road = (from, to, width = 3.6) => ({ from, to, width, spans: Math.max(2, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / 9)), parapet: 1 });

/** Puts a district `away` metres from `centre` along (dx, dz), looking back at it. */
function around(district, centre, dx, dz, away, y) {
  const at = P(centre.x + dx * away, y, centre.z + dz * away);
  return { ...district, at, yaw: facing(district.role, -dx, -dz) };
}

const length = ({ role, houses }) => (role === 'homes' ? home(houses) : role === 'compound' ? 23 : 25);
const sized = district => ({ ...district, halfLength: length(district) });
const depthOf = { homes: [2, 8], compound: [-5, 3] };
const BEDS_Y = [-7, -4.5];
/** How far a road reaches in over both its ends, and how steeply the steepest one is laid. */
const LANDING = 4, GENTLE = 0.66;

/** Places set round the market like spokes, each reached by its own bridge. */
function spokes(r, wanted, { radius, core, z, height, span }) {
  const market = { at: P(r(-2, 2), r(...height), r(...z)), radius, core };
  const count = wanted.length;
  const spread = count > 3 ? 104 : count === 3 ? r(80, 92) : r(62, 88);
  const districts = wanted.map((district, index) => {
    const angle = (count === 1 ? 0 : -spread + 2 * spread * index / (count - 1) + r(-9, 9)) * Math.PI / 180;
    const gap = r(...span);
    const y = district.role === 'beds' ? Math.max(r(...BEDS_Y), market.at.y - (gap + LANDING) * GENTLE) : market.at.y + r(...depthOf[district.role]);
    return around(sized(district), market.at, Math.sin(angle), -Math.cos(angle), radius + gap + 10, y);
  });
  const ledgeY = market.at.y + (Math.abs(market.at.z) - radius - 30) * r(0.16, 0.45);
  const ledge = { at: P(0, ledgeY, FRONT_Z), radius: 9.5 };
  return {
    ledge, market, districts,
    roads: [road(rim(ledge, market.at, 2.5), rim(market, ledge.at), 5.2),
      ...districts.map(district => road(rim(market, district.at), spot(district, 0)))],
    voids: [{ at: P(market.at.x * 0.5, 20, market.at.z), rx: r(54, 60), ry: r(35, 41), rz: r(50, 55), smooth: 0 }],
  };
}

const island = (r, wanted) => spokes(r, wanted, { radius: r(19.5, 22), core: 'citadel', z: [-70, -63], height: [2, 11], span: [11, 16] });
/** The market rings a pillar of living rock that holds up the roof. */
const pillar = (r, wanted) => spokes(r, wanted, { radius: r(23.5, 25), core: 'pillar', z: [-71, -64], height: [0, 9], span: [10, 13] });

const clampTo = (limit, value) => Math.max(-limit, Math.min(limit, value));
/** Where along a wall that runs front to back the plan line `z` falls. */
const alongTo = (district, z) => (z - district.at.z) * (spot(district, 1).z > spot(district, 0).z ? 1 : -1);

/** Two long walls facing each other over a chasm, the market on a stack between them. */
function canyon(r, wanted) {
  const beds = wanted.find(({ role }) => role === 'beds'), walls = wanted.filter(district => district !== beds).map(sized);
  const radius = r(15.5, 17), market = { at: P(r(-2, 2), r(1, 9), r(-60, -54)), radius, core: 'square' };
  const reach = radius + r(10, 13) + 10;
  const districts = [], roads = [];
  for (const [index, wall] of walls.entries()) {
    const side = index % 2 ? 1 : -1;
    const z = Math.min(FRONT_Z - 11 - wall.halfLength + r(-4, 0), market.at.z);
    const district = { ...wall, at: P(side * reach, market.at.y + r(...depthOf[wall.role]), z), yaw: facing(wall.role, -side, 0) };
    const landing = clampTo(wall.halfLength - 4, alongTo(district, market.at.z));
    const to = spot(district, landing);
    roads.push(road(rim(market, to), to));
    districts.push(district);
  }
  const garden = { ...sized(beds), at: P(r(-1.5, 1.5), r(...BEDS_Y), r(-119, -112)), yaw: 0 };
  districts.push(garden);
  roads.push(road(rim(market, garden.at), spot(garden, 0), 3.2));
  const ledge = { at: P(0, market.at.y + r(2, 5), FRONT_Z), radius: 9.5 };
  roads.unshift(road(rim(ledge, market.at, 2.5), rim(market, ledge.at), 5.2));
  return { ledge, market, districts, roads, voids: [{ at: P(0, 18, -72), rx: r(43, 49), ry: r(37, 42), rz: 56, smooth: 0 }] };
}

/** One great slope: terraces stepping down from the gate to a market by the water. */
function terraces(r, wanted) {
  const homes = wanted.filter(({ role }) => role === 'homes').map(sized);
  const side = r(0, 1) < 0.5 ? -1 : 1;
  const radius = r(18.5, 20), market = { at: P(side * -r(25, 28), r(-2, 2), r(-70, -64)), radius, core: 'citadel' };
  const steps = [r(13, 16), r(6, 8)];
  const districts = homes.map((district, index) => ({
    ...district, at: P(side * (index ? 16.5 : 45) , market.at.y + steps[index], r(-73, -69)), yaw: facing('homes', -side, 0),
  }));
  const [upper, lower] = districts;
  const ledge = { at: P(0, upper.at.y + r(1, 4), FRONT_Z), radius: 9.5 };
  const head = spot(upper, alongTo(upper, upper.at.z + upper.halfLength - 2.2), LANE.homes);
  const roads = [road(rim(ledge, head, 2.5), head, 4.4)];
  const stairZ = upper.at.z - r(4, 12);
  const from = spot(upper, alongTo(upper, stairZ)), to = spot(lower, alongTo(lower, stairZ), -7.4);
  lower.gap = alongTo(lower, stairZ);
  roads.push(road(from, to));
  const down = spot(lower, alongTo(lower, market.at.z));
  roads.push(road(down, rim(market, down)));
  const compound = wanted.find(({ role }) => role === 'compound');
  if (compound) {
    const at = P(side * r(22, 28), lower.at.y + r(-3, 1), r(-115, -111));
    const court = { ...sized(compound), at, yaw: facing('compound', 0, 1) };
    districts.push(court);
    roads.push(road(spot(lower, alongTo(lower, lower.at.z - lower.halfLength + 2.2), LANE.homes), spot(court, 0)));
  }
  const beds = wanted.find(({ role }) => role === 'beds');
  const garden = { ...sized(beds), at: P(side * -r(31, 34), r(...BEDS_Y), r(-117, -111)), yaw: 0 };
  districts.push(garden);
  roads.push(road(rim(market, garden.at), spot(garden, 0), 3.2));
  return { ledge, market, districts, roads, voids: [{ at: P(0, 19, -70), rx: r(56, 61), ry: r(36, 41), rz: 54, smooth: 0 }] };
}

/** How many home terraces each form can take, and which cities it suits. */
export const CAVERN_FORMS = Object.freeze({
  island: { layOut: island, homes: compound => (compound ? 2 : 3), suits: () => true },
  pillar: { layOut: pillar, homes: () => 1, suits: () => true },
  canyon: { layOut: canyon, homes: compound => (compound ? 1 : 2), suits: () => true },
  terraces: { layOut: terraces, homes: () => 2, suits: ({ homeTerraces }) => homeTerraces >= 2 },
});
