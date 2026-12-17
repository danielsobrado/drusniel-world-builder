import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { checkRules, moduleText } from '../scripts/generate-opening-rules.mjs';
import { FaceLedger } from '../src/editor/architecture/FaceLedger.js';
import { OPENING_RULES } from '../src/editor/architecture/OpeningRules.generated.js';
import { gapTo } from '../src/editor/architecture/faceShapes.js';
import { planFace } from '../src/editor/locations/generators/cavern/carved/facePlan.js';
import { planHomes } from '../src/editor/locations/generators/cavern/carved/planHomes.js';
import { shapeOf } from '../src/editor/locations/generators/cavern/carved/ornaments.js';
import { createRng } from '../src/editor/locations/gen/noise.js';
import { resolveGeneratedHouseGrammar } from '../src/editor/workshop/village/GeneratedHouseGrammar.js';
import { boxFacades, facadePoint } from '../src/editor/workshop/village/HouseFacade.js';
import { SIDES, storeyHostId } from '../src/editor/workshop/village/HouseStoreys.js';
import { generatedHouseDesign } from '../src/editor/workshop/village/variants/GeneratedHouse.js';
import { rect } from '../src/editor/world/settlements/SettlementGeometry.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { cities } from './helpers/umbrakorTowns.js';

const source = readFileSync('config/opening-rules.yaml', 'utf8');
const window = (change = {}) => ({ kind: 'window', u: 0, v: 1, width: 0.8, height: 1.2, rim: 0.1, ...change });

test('the rules in use are the ones written down, and a missing one is named', () => {
  assert.equal(readFileSync('src/editor/architecture/OpeningRules.generated.js', 'utf8').replaceAll('\r\n', '\n'), moduleText(source), 'run npm run generate:opening-rules');
  const { openings } = yaml.load(source);
  assert.throws(() => checkRules({ ...openings, door: { ...openings.door, ahead: 0 } }), /openings\.door\.ahead/);
});

test('an opening is refused for what is wrong with it', () => {
  const face = () => new FaceLedger({ width: 6, height: 6 });
  assert.equal(face().refusal(window()), null);
  assert.equal(face().refusal(window({ width: 0.1 })), 'too small');
  assert.equal(face().refusal(window({ u: 2.8 })), 'off the wall');
  assert.equal(face().refusal(window({ v: 0.1 })), 'too low');
  assert.equal(face().refusal({ kind: 'door', u: 0, v: 3, width: 1, height: 2 }), 'no floor before it');
  const balcony = face();
  balcony.walk({ from: -1, to: 1, v: 3 });
  assert.equal(balcony.idleWalks().length, 1);
  assert.ok(balcony.cut({ kind: 'door', u: 0, v: 3.05, width: 1, height: 2 }));
  assert.equal(balcony.idleWalks().length, 0);
  assert.equal(balcony.refusal(window({ v: 3.2, u: 1 })), 'too close to another');
  // On a round face, what stands across the seam counts.
  const round = new FaceLedger({ width: 6, height: 6, closed: true });
  round.build({ line: [[-2.95, 0], [-2.95, 6]], half: 0.3 });
  assert.equal(round.refusal(window({ u: 2.7 })), 'behind something solid');
});

test('an opening moves to the nearest free place, and is left out when there is none', () => {
  const face = new FaceLedger({ width: 6, height: 4 });
  face.build({ box: [0.3, 0, 0.9, 4] });
  const made = face.cut(window());
  assert.ok(made.u < 0 && made.width === 0.8);
  const full = new FaceLedger({ width: 2, height: 4 });
  full.build({ box: [-1, 0, 1, 4] });
  assert.equal(full.cut(window(), { reach: 3 }), null);
  assert.equal(full.build({ box: [0, 0, 1, 1] }), true);
  face.cut({ kind: 'door', u: 2, v: 0, width: 1, height: 2 });
  assert.equal(face.build({ line: [[2, 4], [2, 0]], half: 0.1 }), false);
});

test('no carved home of any city has a door nobody fits through, a window behind its carving or a balcony without a door', () => {
  let faces = 0;
  for (const { id, site, plan } of cities) {
    const { carving } = site.params, random = createRng(site.seed);
    for (const home of planHomes(plan, site.seed, { count: plan.hanging, crowned: false })) {
      const closed = home.type !== 'front', face = planFace({ width: closed ? Math.PI * 2 * home.radius : home.width, height: home.height, closed }, carving, random);
      const openings = face.bays.flatMap(({ opening }) => opening ?? []), where = `${home.type} in town ${id}`;
      faces += 1;
      assert.ok(openings.some(({ kind, v }) => kind === 'window' || v > 0), `${where} has no window`);
      assert.equal(openings.filter(({ kind, v }) => kind === 'door' && v === 0).length, 1, where);
      for (const { span: [from, to], v } of face.parts.filter(({ walk }) => walk)) {
        assert.ok(openings.some(opening => opening.kind === 'door' && Math.abs(opening.v - v) < 0.1 && opening.u > from && opening.u < to), `${where}: a balcony nobody can step onto`);
      }
      for (const opening of openings) {
        const { width, height } = OPENING_RULES[opening.kind], box = FaceLedger.boxOf(opening, opening.kind);
        assert.ok(opening.width >= width && opening.height >= height, `${where}: ${opening.kind} ${opening.width} × ${opening.height}`);
        for (const part of face.parts) if (!part.guards) assert.ok(gapTo(shapeOf(part), box) > -1e-6, `${where}: ${part.form} over a ${opening.kind}`);
        for (const other of openings) if (other !== opening) assert.ok(gapTo({ box: FaceLedger.boxOf(other, other.kind) }, box) > 0.1, `${where}: openings touch`);
      }
    }
  }
  assert.ok(faces > 1500, `${faces}`);
});

test('no door of a cavern city is shut by what stands in the city', () => {
  for (const { id, site, plan } of cities) {
    const homes = planHomes(plan, site.seed, { count: 0, crowned: false }).filter(({ far }) => !far);
    for (const { at, yaw, type, radius = 0 } of homes) {
      const reach = (type === 'spire' ? radius : 0) + OPENING_RULES.door.ahead / 2, ahead = { x: at.x + Math.sin(yaw) * reach, z: at.z + Math.cos(yaw) * reach };
      for (const solid of plan.floor.solids) {
        // The floor holds the home's own rock too, behind its door.
        const before = (solid.at.x - at.x) * Math.sin(yaw) + (solid.at.z - at.z) * Math.cos(yaw);
        if (Math.abs(solid.at.y - at.y) > 3 || before <= 0) continue;
        assert.ok(Math.hypot(solid.at.x - ahead.x, solid.at.z - ahead.z) > solid.radius, `town ${id}: a door at ${Math.round(at.x)}, ${Math.round(at.z)}`);
      }
    }
  }
});

test('no window of a generated house looks into its own chimney or wing', () => {
  let moved = 0;
  for (let seed = 1; seed <= 240; seed += 1) {
    const recipe = { seed, width: 6 + seed % 7, depth: 5 + seed % 4, height: 3.4 + seed % 5, roofPitch: 45, roofScale: 1, roofOverhang: 0.5, windows: true };
    const { flue } = resolveGeneratedHouseGrammar(recipe), { storeys, openings } = generatedHouseDesign(recipe);
    const solids = [...storeys.map(({ box }) => box), ...(flue ? [{ x0: flue.x - 0.4, x1: flue.x + 0.4, z0: flue.z - 0.4, z1: flue.z + 0.4, y0: 0, y1: 20 }] : [])];
    const walls = new Map(storeys.flatMap(storey => SIDES.map(side => [storeyHostId(storey, side), boxFacades(storey.box)[side]])));
    for (const opening of openings.filter(({ door }) => !door)) {
      const wall = walls.get(opening.hostId);
      if (Math.abs(opening.centerX) > 0.5 && flue) moved += 1;
      for (const side of [-0.45, 0, 0.45]) {
        const [x, y, z] = facadePoint(wall, wall.length / 2 + opening.centerX + side * opening.width, wall.y0 + opening.bottom + 0.4, 0.4);
        assert.ok(!solids.some(({ x0, x1, y0, y1, z0, z1 }) => x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1), `seed ${seed}: ${opening.componentId}`);
      }
    }
  }
  assert.ok(moved > 0);
});

test('a plot is refused where it would shut a window or a door, its own or another\'s', () => {
  const occupancy = new SettlementOccupancy({ streets: [], isBuildable: () => true, sampleHeight: () => 0 });
  const zones = [{ kind: 'window', x: 3.4, z: 0, width: 1, depth: 0.8, nx: 1, nz: 0 }], house = rect(0, 0, 6, 6, 0);
  occupancy.claim(house);
  occupancy.reserveOpenings(house, zones);
  assert.equal(occupancy.opens(rect(6.5, 0, 6, 6, 0), []), false);
  assert.equal(occupancy.opens(rect(7, 0, 6, 6, 0), []), true);
  assert.equal(occupancy.opens(rect(6.5, 4, 6, 6, 0), []), true);
  // The same window on a newcomer turned half about, against the standing house.
  assert.equal(occupancy.opens(rect(6.5, 4, 6, 6, Math.PI), zones), true);
  assert.equal(occupancy.opens(rect(-6.5, 0, 6, 6, 0), zones), false);
  const door = rect(20, 0, 6, 6, 0);
  occupancy.reserveOpenings(door, [{ kind: 'door', x: 0, z: 3.6, width: 1, depth: 1.2, nx: 0, nz: 1 }]);
  const stall = rect(20, 4, 2, 2, 0);
  assert.equal(occupancy.conflict(stall, { ignoreAccess: true }), null);
  assert.equal(occupancy.conflict(stall, { ignoreAccess: true, clearOfDoors: true }), 'doorway');
});
