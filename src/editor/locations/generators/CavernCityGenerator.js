import { box } from '../gen/propKit.js';
import { bridge } from './kits.js';
import { authoredCavern } from './cavern/authoredCavern.js';
import { CavernDistricts } from './cavern/CavernDistricts.js';
import { cityProgramme } from './cavern/cityProgramme.js';
import { planCavern } from './cavern/planCavern.js';
import { CarvedHomes } from './cavern/carved/CarvedHomes.js';
import { planHomes } from './cavern/carved/planHomes.js';
import { GlowTone } from '../gen/GlowTone.js';
import { LANDMARKS } from './cavern/landmarks.js';
import { LAKE, SHELVES, carveDeep, classifyRock, shapeRock } from './cavern/CavernRock.js';
import { turned } from './cavern/TurnedBuilder.js';
import {
  buildCrystalResonatorObelisk, buildHangingCenserSpire,
  buildTideGondolaSkiff, buildVeilFungusParasol,
} from './umbraExtraProps.js';

/**
 * An Umbra'kor cavern city. The cavern comes first — a void far larger than
 * anything built in it — then the places the rock allowed: standing stone for the
 * market, ledges along the walls, a low shelf by the water for the fungus beds.
 * Bridges do the rest, and the homes are cut out of the rock itself (cavern/carved).
 * Nothing is lit that is not a road, a window or a crop.
 *
 * Which faction holds the city decides how it is carved, what it glows with and what
 * stands by its gate: the params of its archetype in config/instanced-locations.yaml.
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
  const crowned = params.crown && market.core === 'citadel' && market.crown;
  const homes = planHomes(plan, b.seed, { count: plan.hanging, crowned });
  b.glowTone = new GlowTone(params.glow.swaps);
  shapeRock(b, plan, params, homes);
  layGround(b, plan);
  if (plan.deep) carveDeep(b, beds);
  b.classify = classifyRock(b);

  b.prop('water', box(140, 0.05, 140, P(0, LAKE + 2.6, -72)));
  for (const [index, [x, y, z, power]] of VOID_LIGHTS.entries()) {
    b.light(P(x, y, z), params.glow.void[index % params.glow.void.length], power * 2.2, 80, { flat: true });
  }

  const city = new CavernDistricts(b, params);
  city.gate(ledge);
  city.market(market, { crowned });
  new CarvedHomes(b, params).draw(homes);
  city.lampPosts(plan.lampPosts);
  if (plan.spindle) city.spindle(plan.spindle);
  for (const district of districts) if (district !== beds) city.district(district);
  for (const perch of plan.perches) city.perch(perch);
  city.district(beds);
  if (plan.deep) city.deep(beds);

  for (const place of [ledge, market, ...districts]) city.placeGrowth(place);
  for (const at of plan.growth) city.growth(b, at);

  city.tunnel(gate);

  if (plan.shrine) b.station('shrine', plan.shrine.at);
  if (plan.shrine) LANDMARKS[params.landmark](b, plan.shrine.at, plan.shrine.yaw, params);
  if (plan.obelisk) buildCrystalResonatorObelisk(b, plan.obelisk, 0);
  for (const { at, yaw } of plan.censers) buildHangingCenserSpire(b, at, yaw);
  const garden = turned(b, beds.at, beds.yaw);
  for (const { x, z, size } of plan.parasols) buildVeilFungusParasol(garden, P(beds.at.x + x, beds.at.y, beds.at.z + z), size);
  for (const { at, yaw } of plan.boats) buildTideGondolaSkiff(b, at, yaw);

  b.spawn('entry', P(0, gate.y, 2), 0);
  b.exit('gate', P(gate.x, gate.y, gate.z - 0.5), { radius: 2.8, label: 'Take the tunnel back to the surface' });
}
