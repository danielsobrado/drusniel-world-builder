import { box } from '../gen/propKit.js';
import { bridge } from './kits.js';
import { authoredCavern } from './cavern/authoredCavern.js';
import { CavernDistricts } from './cavern/CavernDistricts.js';
import { cityProgramme } from './cavern/cityProgramme.js';
import { planCavern } from './cavern/planCavern.js';
import { LAKE, SHELVES, carveDeep, classifyRock, shapeRock } from './cavern/CavernRock.js';
import { turned } from './cavern/TurnedBuilder.js';
import {
  buildCrystalResonatorObelisk, buildHangingCenserSpire, buildSpiderWebBalustradeShrine,
  buildTideGondolaSkiff, buildVeilFungusParasol,
} from './umbraExtraProps.js';

/**
 * An Umbra'kor cavern city. The cavern comes first — a void far larger than
 * anything built in it — then the places the rock allowed: standing stone for the
 * market, ledges along the walls for the houses, a low shelf by the water for the
 * fungus beds. Bridges do the rest. Nothing is lit that is not a road, a window or a crop.
 *
 * Where everything stands is a plan: the showcase's is drawn by hand
 * (authoredCavern), a town's is laid out from its seed for what the town holds (planCavern).
 * Both are drawn by the same code.
 */

export const bounds = { min: { x: -72, y: -24, z: -138 }, max: { x: 72, y: 64, z: 16 } };

const P = (x, y, z) => ({ x, y, z });
const BASALT = 0xffffff;
/** Cold light with no source in sight, so the void reads as a space: where, how strong. */
const VOID_LIGHTS = [[32, LAKE + 6, -40, 1.6], [-36, LAKE + 6, -102, 1.6], [0, 46, -40, 1.5], [-30, 40, -80, 1.3], [34, 40, -92, 1.3], [0, 30, -110, 1.2], [-44, 20, -40, 1], [44, 14, -100, 1]];
const VOID_TINTS = ['#a2b3d8', '#a4a5cb', '#8fb8c9'];

function layGround(b, plan) {
  b.nav.addDisc(plan.ledge.at, plan.ledge.radius - 1.5);
  b.nav.addDisc(plan.market.at, plan.market.radius - 1.9);
  for (const { role, at, yaw, halfLength } of plan.districts) {
    const { halfWidth, alongZ } = SHELVES[role];
    const along = halfLength - 1.5, across = halfWidth - 1.8;
    turned(b, at, yaw).nav.addRect(at, alongZ ? across : along, alongZ ? along : across);
  }
  for (const { from, to, width, spans, parapet } of plan.roads) {
    bridge(b, from, to, width, { footY: LAKE, spans, tint: BASALT, parapet });
  }
}

export function generate(b, params) {
  const plan = params.needs ? planCavern(cityProgramme(params.needs, params.town), b.seed) : authoredCavern();
  const { gate, ledge, market, districts } = plan;
  const beds = districts.find(({ role }) => role === 'beds');
  shapeRock(b, plan, params);
  layGround(b, plan);
  if (plan.deep) carveDeep(b, beds);
  b.classify = classifyRock(b);

  b.prop('water', box(140, 0.05, 140, P(0, LAKE + 2.6, -72)));
  for (const [index, [x, y, z, power]] of VOID_LIGHTS.entries()) {
    b.light(P(x, y, z), VOID_TINTS[index % VOID_TINTS.length], power * 2.2, 80, { flat: true });
  }

  const city = new CavernDistricts(b, params);
  city.gate(ledge);
  city.market(market);
  city.lampPosts(plan.lampPosts);
  if (plan.spindle) city.spindle(plan.spindle);
  for (const district of districts) if (district !== beds) city.district(district);
  for (const perch of plan.perches) city.perch(perch);
  city.district(beds);
  if (plan.deep) city.deep(beds);

  for (const side of plan.ledgeGrowth) city.growth(b, P(side * 6.4, ledge.at.y, ledge.at.z - 4));
  const rim = market.radius - 3.3;
  for (const angle of plan.marketGrowth) city.growth(b, P(market.at.x + Math.cos(angle) * rim, market.at.y, market.at.z + Math.sin(angle) * rim));
  for (const district of districts) city.districtGrowth(district);
  for (const at of plan.growth) city.growth(b, at);

  buildSpiderWebBalustradeShrine(b, plan.shrine.at, plan.shrine.yaw);
  if (plan.obelisk) buildCrystalResonatorObelisk(b, plan.obelisk, 0);
  for (const { at, yaw } of plan.censers) buildHangingCenserSpire(b, at, yaw);
  const garden = turned(b, beds.at, beds.yaw);
  buildVeilFungusParasol(garden, P(beds.at.x - 13.5, beds.at.y, beds.at.z - 3.5), 1.15);
  buildVeilFungusParasol(garden, P(beds.at.x + 13.5, beds.at.y, beds.at.z - 3.5), 1.1);
  for (const { at, yaw } of plan.boats) buildTideGondolaSkiff(b, at, yaw);

  b.spawn('entry', P(0, gate.y, 2), 0);
  b.exit('gate', P(gate.x, gate.y, gate.z - 0.5), { radius: 2.8, label: 'Take the tunnel back to the surface' });
}
