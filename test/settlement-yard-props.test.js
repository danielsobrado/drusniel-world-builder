import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Matrix4, MeshStandardNodeMaterial } from 'three/webgpu';
import { planSettlement } from '../src/editor/world/settlements/SettlementPlanner.js';
import { rect, rectsOverlap } from '../src/editor/world/settlements/SettlementGeometry.js';
import { buildingEntry } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { isAuthoredKind } from '../src/editor/world/settlements/SettlementAuthoredKinds.js';
import { isSmallKind } from '../src/editor/world/settlements/view/SettlementPlacements.js';
import { SettlementPrototypePool } from '../src/editor/world/settlements/view/SettlementPrototypePool.js';
import { SettlementAuthoredLoads } from '../src/editor/world/settlements/view/SettlementAuthoredLoads.js';

const ground = (x, z) => Math.sin(x * 0.01) * 2 + Math.cos(z * 0.013) * 2;
const YARD_KINDS = ['haystack', 'woodpile', 'farmCart', 'wharf'];
/** The sea floor falls away east of the shore at x = 60. */
const seabed = (x, z) => ground(x, z) - Math.max(0, x - 58) * 0.8;
const plan = (settlement, isBuildable = () => true) =>
  planSettlement({ settlement, worldSeed: 1234, routeBearings: [0.4, 2.3, 3.9, 5.2], sampleHeight: seabed, isBuildable });
const TOWN = { id: 7, name: 'Hollin', cellX: 40, cellZ: 70, population: 4 };
const PORT = { id: 9, name: 'Saltmere', cellX: 40, cellZ: 70, population: 6, port: true };
/** Land west of x = 60 in plan space, sea east of it. */
const coast = (x) => x < 60;
const yards = (planned) => planned.props.filter(({ kind }) => YARD_KINDS.includes(kind));
const boxOf = ({ kind, variant, x, z, yaw }) => rect(x, z, ...buildingEntry(kind, variant).footprint, yaw);

test('farms keep haystacks and carts, homes their firewood, the same on every plan', () => {
  const planned = plan(TOWN);
  assert.deepEqual(yards(planned), yards(plan(TOWN)));
  const kinds = new Set(yards(planned).map(({ kind }) => kind));
  for (const kind of ['haystack', 'farmCart', 'woodpile']) assert.ok(kinds.has(kind), `no ${kind}`);
  const farms = planned.buildings.filter(({ kind }) => kind === 'barn' || kind === 'farmhouse');
  for (const stack of yards(planned).filter(({ kind }) => kind === 'haystack')) {
    const near = Math.min(...farms.map((farm) => Math.hypot(farm.x - stack.x, farm.z - stack.z) - Math.max(farm.width, farm.depth) / 2));
    assert.ok(near < 8, `a haystack ${near.toFixed(1)} m from any farm`);
  }
});

test('no yard prop stands in a building or another yard prop', () => {
  const planned = plan(TOWN);
  const props = yards(planned).map(boxOf);
  const buildings = planned.buildings.map(({ x, z, width, depth, yaw }) => rect(x, z, width, depth, yaw));
  props.forEach((box, index) => {
    for (const building of buildings) assert.ok(!rectsOverlap(box, building, -0.01), 'a yard prop inside a building');
    for (const other of props.slice(index + 1)) assert.ok(!rectsOverlap(box, other, -0.01), 'two yard props in one place');
  });
});

test('a port runs its wharves from the shore out over its water, decks at the shore', () => {
  const wharves = yards(plan(PORT, coast)).filter(({ kind }) => kind === 'wharf');
  assert.ok(wharves.length >= 1);
  for (const wharf of wharves) {
    const [, length] = buildingEntry('wharf', 0).footprint;
    const out = [Math.sin(wharf.yaw), Math.cos(wharf.yaw)];
    assert.ok(coast(wharf.x - out[0] * length / 2), 'its landward end is on land');
    assert.ok(!coast(wharf.x + out[0] * length / 2), 'its far end is over water');
    assert.ok(Number.isFinite(wharf.sink) && wharf.sink > 1, 'its piles stand below the deck');
  }
  assert.equal(yards(plan(TOWN)).filter(({ kind }) => kind === 'wharf').length, 0, 'an inland town has none');
  // Water at the foot of a cliff is no harbour either.
  const heights = planSettlement({ settlement: PORT, worldSeed: 1234, routeBearings: [0.4, 2.3, 3.9, 5.2], sampleHeight: (x, z) => (coast(x, z) ? 12 : -4), isBuildable: coast });
  assert.equal(yards(heights).filter(({ kind }) => kind === 'wharf').length, 0, 'a wharf hung from a cliff');
  // Ground too steep to build on, but dry, is no harbour.
  const cliff = planSettlement({ settlement: PORT, worldSeed: 1234, routeBearings: [0.4, 2.3, 3.9, 5.2], sampleHeight: ground, isBuildable: coast });
  assert.equal(yards(cliff).filter(({ kind }) => kind === 'wharf').length, 0, 'a wharf over dry ground');
});

test('yard props are drawn close by, the wharf from as far as its town', () => {
  for (const kind of YARD_KINDS) assert.ok(isAuthoredKind(kind));
  for (const kind of ['haystack', 'woodpile', 'farmCart']) assert.ok(isSmallKind(kind), kind);
  assert.equal(isSmallKind('wharf'), false);
});

test('the pool loads an authored scene off the frame and installs it as one tier', async () => {
  const geometry = new BoxGeometry();
  const loads = new SettlementAuthoredLoads({
    load: async () => ({ family: 'wood', parts: [{ geometry, material: new MeshStandardNodeMaterial(), matrix: new Matrix4() }] }),
  });
  const pool = new SettlementPrototypePool({ root: new Group(), worker: { available: false, inFlight: 0, dispose() {} }, authored: loads });
  try {
    const entry = pool.request('authored|haystack|0', { style: { key: 'test' }, kind: 'haystack', variant: 0, surfaces: null }, 1, 3);
    assert.equal(pool.advance(), false, 'nothing is installed while the scene loads');
    assert.equal(entry.state, 'loading');
    assert.equal(pool.pending, 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(pool.advance(), true);
    assert.equal(entry.state, 'ready');
    assert.ok(entry.near.meshes.length === 1 && entry.far === null);
    assert.equal(pool.pending, 0);
  } finally {
    pool.dispose();
  }
});

test('the capture aims at a furnished room of each kind and at the yards and wharf', async () => {
  const { resolveAuthoredPropPoses } = await import('../src/editor/performance/qa/AuthoredPropPoses.js');
  const poses = resolveAuthoredPropPoses({ settlement: PORT, plan: plan(PORT, coast), tileSize: 2 });
  assert.deepEqual(poses, resolveAuthoredPropPoses({ settlement: PORT, plan: plan(PORT, coast), tileSize: 2 }));
  for (const id of ['interior-home', 'interior-chapel', 'farmyard', 'harbour-wharf']) assert.ok(poses[id], `no ${id} pose`);
  for (const pose of Object.values(poses)) assert.ok([pose.x, pose.z, pose.yaw, pose.pitch].every(Number.isFinite));
});
