import assert from 'node:assert/strict';
import test from 'node:test';
import { buildingDoor, buildingEntry, buildingRecipe, SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildRecipeMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';
import { SettlementMeshWorkerClient } from '../src/editor/world/settlements/view/SettlementMeshWorkerClient.js';
import { houses } from '../src/labs/houses.js';
import { LabError } from '../src/labs/LabError.js';
import { createLabMesh } from '../src/labs/labMesh.js';

/** What a house of the library may cost against one of our own: triangles, bytes of vertices and indices, and triangles far away. */
const MOST = Object.freeze({ triangles: 2, bytes: 2, far: 1.25 });
/** Metres that eaves, sills and corner stones may stand out further than ours. */
const REACH = 0.15;

const designs = Object.entries(SETTLEMENT_BUILDINGS).flatMap(([kind, entries]) =>
  entries.flatMap(({ archetype, variant: plan }, variant) => (archetype === 'house' ? [{ kind, variant, plan }] : [])));

test('the library takes every house of every people', () => {
  for (const style of SETTLEMENT_STYLES) for (const { kind, variant } of designs) {
    const recipe = buildingRecipe(style, kind, variant), taken = houses.normalize(recipe);
    assert.deepEqual([taken.seed, taken.variant, taken.openDoorId], [recipe.seed, recipe.variant, recipe.openDoorId], `${style.key} ${kind} ${variant}`);
  }
});

/** Corners of a mesh in the way of someone who comes in and walks about the room; +x of the mesh is -x of the footprint. */
function inTheWay(parts, { x, z, width, height, room }) {
  const doorway = [-x - width / 2 + 0.25, -x + width / 2 - 0.25, 0.45, height - 0.3, z - 0.4, z + 0.4];
  const clear = room ? [-room[1] + REACH, -room[0] - REACH, 0.25, 2.2, room[2] + REACH, room[3] - REACH] : null;
  const within = ([x0, x1, y0, y1, z0, z1], array, at) => array[at] > x0 && array[at] < x1 && array[at + 1] > y0 && array[at + 1] < y1 && array[at + 2] > z0 && array[at + 2] < z1;
  let found = 0;
  for (const { attributes: { position: { array } } } of parts) {
    for (let at = 0; at < array.length; at += 3) if (within(doorway, array, at) || (clear && within(clear, array, at))) found += 1;
  }
  return found;
}

test('a house of the library stands in the place of ours, for a like cost', () => {
  const plans = new Map(designs.map((design) => [design.plan, design]));
  [...plans.values()].forEach(({ kind, variant }, index) => {
    const style = SETTLEMENT_STYLES[index % SETTLEMENT_STYLES.length], recipe = buildingRecipe(style, kind, variant), name = `${style.key} ${kind} ${variant}`;
    const { data } = buildRecipeMeshData(recipe), ours = createLabMesh('near', data.near);
    const [near, far] = houses.generate(houses.normalize(recipe), { levels: ['near', 'far'] });
    assert.ok(near.triangles <= ours.triangles * MOST.triangles, `${name}: ${near.triangles} triangles for ${ours.triangles}`);
    assert.ok(near.bytes <= ours.bytes * MOST.bytes, `${name}: ${near.bytes} bytes for ${ours.bytes}`);
    const simplest = data.far ? createLabMesh('far', data.far).triangles * MOST.far : near.triangles;
    assert.ok(far.triangles <= simplest, `${name}: ${far.triangles} of ${near.triangles} far away`);
    for (const axis of [0, 2]) for (const side of ['min', 'max']) {
      assert.ok(Math.abs(near.bounds[side][axis] - ours.bounds[side][axis]) < REACH, `${name}: ${side} ${axis}`);
    }
    // The snow on the roof is laid by the town, over whatever the library built (roofSnowBlanket).
    const slots = new Set([...data.near.map(({ slot }) => slot), 'snow']), strange = near.parts.filter(({ slot }) => !slots.has(slot)).map(({ slot }) => slot);
    assert.deepEqual(strange, [], `${name}: materials that ours has not`);
    assert.equal(new Set(near.parts.map(({ slot, attributes }) => `${slot} ${Object.keys(attributes)}`)).size, near.parts.length, `${name}: one draw for a material`);
    assert.ok(near.parts.length <= data.near.length + 1, `${name}: ${near.parts.length} draws for ${data.near.length}`);
    const door = buildingDoor(style.key, kind, variant);
    if (door) assert.ok(inTheWay(near.parts, door) <= inTheWay(data.near, door), `${name}: more in the way than in ours`);
  });
});

test('nothing stands in the open door of a cottage, whose ground floor is hardly higher than its door', () => {
  const [{ kind, variant }] = designs.filter(({ plan }) => plan === 'cottage');
  for (const style of SETTLEMENT_STYLES) {
    const { x, z, width } = buildingDoor(style.key, kind, variant);
    const [{ parts }] = houses.generate(houses.normalize(buildingRecipe(style, kind, variant)), { levels: ['near'] });
    let found = 0;
    for (const { attributes: { position: { array } } } of parts) {
      for (let at = 0; at < array.length; at += 3) {
        if (Math.abs(array[at] + x) < width / 2 - 0.15 && array[at + 1] > 0.2 && array[at + 1] < 1.5 && Math.abs(array[at + 2] - z) < 0.4) found += 1;
      }
    }
    assert.equal(found, 0, style.key);
  }
});

const FINE = { near: { level: 'near', parts: [], meta: { archetype: 'house', houseLod: null } } };
const clientOf = (townHouses, refuse = null) => {
  const asked = [], build = async (lab) => { asked.push(lab); if (lab === 'houses' && refuse) throw refuse; return [FINE.near]; };
  return { asked, client: new SettlementMeshWorkerClient({ townHouses, builder: { state: { degraded: false }, capacity: 2, build } }) };
};

test('only houses go to the library, and one that it refuses is made by us', async (t) => {
  const [style] = SETTLEMENT_STYLES, { kind, variant } = designs[0], warn = t.mock.method(console, 'warn', () => {});
  const library = clientOf('library');
  await library.client.build(style, kind, variant);
  await library.client.build(style, 'tower', 0);
  await library.client.build(style, 'boulder', 0);
  assert.deepEqual(library.asked, ['houses', 'workshop', 'workshop']);
  assert.notEqual(buildingEntry('tower', 0).archetype, 'house');

  const refusing = clientOf('library', new LabError('invalid_recipe', 'houses', 'no'));
  await refusing.client.build(style, kind, variant);
  await refusing.client.build(style, kind, variant);
  assert.deepEqual(refusing.asked, ['houses', 'workshop', 'houses', 'workshop']);
  assert.equal(warn.mock.callCount(), 1);

  const ended = clientOf('library', new LabError('disposed', 'houses', 'over'));
  await assert.rejects(ended.client.build(style, kind, variant), { code: 'disposed' });
  const own = clientOf('workshop');
  await own.client.build(style, kind, variant);
  assert.deepEqual(own.asked, ['workshop']);
});
