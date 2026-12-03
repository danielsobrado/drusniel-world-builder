import assert from 'node:assert/strict';
import test from 'node:test';
import { rect } from '../src/editor/world/settlements/SettlementGeometry.js';
import { SettlementOccupancy } from '../src/editor/world/settlements/SettlementOccupancy.js';
import { findPedestrianRoute, planEntranceAccess, reservePedestrianRoute } from '../src/editor/world/settlements/SettlementPedestrianRoutes.js';
import { planPedestrianSpaces } from '../src/editor/world/settlements/SettlementPedestrianSpaces.js';

const flat = () => 12;
const occupancyFor = (streets = [], isBuildable = () => true) => new SettlementOccupancy({ streets, isBuildable, sampleHeight: flat });

test('pedestrian routes detour around occupied footprints and reserve the complete route', () => {
  const occupancy = occupancyFor();
  assert.deepEqual(findPedestrianRoute([0, 0], [10, 0], { occupancy, heightAt: flat }), [[0, 0], [10, 0]]);
  occupancy.claim(rect(5, 0, 2, 2, 0));
  const path = findPedestrianRoute([0, 0], [10, 0], { occupancy, heightAt: flat });
  assert.ok(path.length > 2);
  assert.deepEqual(path, findPedestrianRoute([0, 0], [10, 0], { occupancy, heightAt: flat }));
  reservePedestrianRoute(occupancy, path, 1.6);
  assert.equal(occupancy.conflict(rect(...path[1], 0.5, 0.5, 0), { ignoreStreets: true }), 'access');
});

test('invalid terrain and grades reject pedestrian corridors', () => {
  assert.equal(findPedestrianRoute([0, 0], [10, 0], { occupancy: occupancyFor([], x => x < 4 || x > 6), heightAt: flat }), null);
  assert.equal(findPedestrianRoute([0, 0], [10, 0], { occupancy: occupancyFor(), heightAt: x => x }), null);
  assert.equal(findPedestrianRoute([0, 0], [NaN, 0], { occupancy: occupancyFor(), heightAt: flat }), null);
});

test('entrance paths leave the reserved building footprint and use the actual stair exit', () => {
  const occupancy = occupancyFor();
  const building = { kind: 'house', x: 0, z: 0, width: 8, depth: 6, yaw: 0, front: [0, 10], door: { x: 1, z: 2 } };
  occupancy.claim(rect(0, 0, 8, 6, 0));
  const plan = foundationPlan => planEntranceAccess({ buildings: [building], foundationPlan, occupancy, heightAt: flat });
  const ground = plan({ steps: [], unresolvedEntrances: [] });
  assert.equal(ground.unresolved.length, 0);
  assert.deepEqual(ground.routes.get(0)[0], [1, 2]);
  const step = { buildingIndex: 0, planX: 0, planZ: 5, width: 1.8, depth: 1, yaw: 0, exit: [0, 5.5] };
  occupancy.claim(rect(0, 5, 1.8, 1, 0));
  const stairs = plan({ steps: [step], unresolvedEntrances: [] });
  assert.deepEqual(stairs.routes.get(0)[0], step.exit);
  assert.equal(plan({ steps: [], unresolvedEntrances: [0] }).routes.size, 0);
});

test('alley extensions prefer existing streets; empty sites can receive a courtyard', () => {
  const lane = { kind: 'lane', width: 3.2, points: [[0, -20], [0, 20]] };
  const other = { kind: 'lane', width: 3.2, points: [[20, -20], [20, 20]] };
  const alley = { kind: 'alley', width: 2.4, points: [[0, 0], [10, 0]] };
  const run = (streets, occupancy = occupancyFor(streets)) => planPedestrianSpaces({ streets, occupancy, heightAt: flat, profile: { rank: 2, radius: 80 } });
  const linked = run([lane, other, alley]);
  assert.deepEqual(linked.links[0].points.at(-1), [20, 0]);
  assert.equal(linked.courtyards.length, 0);
  const deadEnd = { ...alley, points: [[0, 0], [15, 0]] };
  const streets = [lane, deadEnd];
  const courtyard = run(streets);
  assert.equal(courtyard.courtyards.length, 1);
  assert.equal(courtyard.links.length, 1);
  const blocked = occupancyFor(streets);
  blocked.claim(rect(21, 0, 12, 12, 0));
  assert.equal(run(streets, blocked).courtyards.length, 0);
});
