import assert from 'node:assert/strict';
import test from 'node:test';
import { frame } from '../src/config/FrameArchitecture.js';
import { buildingEntry, buildingRecipe, SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildRecipeMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';
import { SettlementMeshWorkerClient } from '../src/editor/world/settlements/view/SettlementMeshWorkerClient.js';
import { CASTLE_ARCHETYPES } from '../src/labs/castleArchetypes.js';
import { castles } from '../src/labs/castles.js';
import { LabError } from '../src/labs/LabError.js';
import { createLabMesh } from '../src/labs/labMesh.js';

const designs = Object.entries(SETTLEMENT_BUILDINGS).flatMap(([kind, entries]) =>
  entries.flatMap(({ archetype }, variant) => (CASTLE_ARCHETYPES.has(archetype) ? [{ kind, variant }] : [])));
/** Metres that the outline may differ from ours: near by, and far away, where single stones no longer stand out. */
const REACH = Object.freeze({ near: 0.02, far: 0.1 });
/** Triangles of the heaviest castle far away, a gate. */
const MOST_FAR = 800;
/** Half the way through an open gate in metres, and how high it is clear. The stones of the jambs differ by a few centimetres. */
const PASSAGE = Object.freeze({ half: 1.05, low: 0.2, high: 2.8, step: 0.05 });

test('the library takes every castle of every people with nothing of its recipe lost', () => {
  assert.deepEqual([...new Set(designs.map(({ kind }) => kind))].sort(), ['gatehouse', 'hall', 'keep', 'tower', 'wall']);
  for (const style of SETTLEMENT_STYLES) for (const { kind, variant } of designs) {
    const recipe = buildingRecipe(style, kind, variant), taken = castles.normalize(recipe);
    for (const field of ['seed', 'archetype', 'style', 'width', 'depth', 'height', 'topStyle', 'openDoorId']) {
      assert.deepEqual(taken[field] ?? null, recipe[field] ?? null, `${style.key} ${kind} ${variant}: ${field}`);
    }
    // A straight wall has no corners or openings to dress, and the library leaves the field out.
    if (kind !== 'wall') assert.equal(taken.stonework, 'hewn');
  }
});

test('a castle of the library stands in the place of ours, as heavy near by and light far away', () => {
  designs.forEach(({ kind, variant }, index) => {
    const style = SETTLEMENT_STYLES[index % SETTLEMENT_STYLES.length], recipe = buildingRecipe(style, kind, variant), name = `${style.key} ${kind} ${variant}`;
    const { data } = buildRecipeMeshData(recipe), ours = createLabMesh('near', data.near);
    const [near, far] = castles.generate(castles.normalize(recipe), { levels: ['near', 'far'] });
    assert.equal(near.triangles, ours.triangles, `${name}: triangles`);
    assert.deepEqual(near.parts.map(({ slot }) => slot).sort(), data.near.map(({ slot }) => slot).sort(), `${name}: materials`);
    assert.ok(far.triangles <= MOST_FAR, `${name}: ${far.triangles} triangles far away`);
    // The boxes a walker meets (SettlementCollisionProvider) are laid out for this outline.
    for (const axis of [0, 2]) for (const side of ['min', 'max']) {
      assert.ok(Math.abs(near.bounds[side][axis] - ours.bounds[side][axis]) < REACH.near, `${name}: ${side} ${axis} near by`);
      assert.ok(Math.abs(far.bounds[side][axis] - ours.bounds[side][axis]) < REACH.far, `${name}: ${side} ${axis} far away`);
    }
    assert.ok(Math.abs(near.bounds.max[1] - ours.bounds.max[1]) < REACH.near, `${name}: top`);
  });
});

/** Looks straight through a gate: sight lines along z that some face stands across. */
function blocked(parts) {
  const { half, low, high, step } = PASSAGE;
  let found = 0;
  for (const { attributes: { position: { array } }, index } of parts) {
    const count = index?.length ?? array.length / 3, corner = (at) => 3 * (index ? index[at] : at);
    for (let at = 0; at < count; at += 3) {
      const [a, b, c] = [corner(at), corner(at + 1), corner(at + 2)], [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((i) => [array[i], array[i + 1]]);
      if (Math.min(ax, bx, cx) > half || Math.max(ax, bx, cx) < -half || Math.min(ay, by, cy) > high || Math.max(ay, by, cy) < low) continue;
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      for (let x = -half; x <= half; x += step) for (let y = low; y <= high; y += step) {
        const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) found += 1;
      }
    }
  }
  return found;
}

test('the road goes through every gate, near by and far away', () => {
  for (const style of SETTLEMENT_STYLES) {
    const recipe = castles.normalize(buildingRecipe(style, 'gatehouse', 0));
    for (const { level, parts } of castles.generate(recipe, { levels: ['near', 'far'] })) assert.equal(blocked(parts), 0, `${style.key} ${level}`);
  }
  const shut = castles.normalize({ ...buildingRecipe(SETTLEMENT_STYLES[0], 'gatehouse', 0), openDoorId: undefined });
  assert.ok(blocked(castles.generate(shut, { levels: ['near'] })[0].parts) > 0, 'a shut gate is seen');
});

const clientOf = (choices, refuse = null) => {
  const asked = [], build = async (lab, input, { levels }) => {
    asked.push(`${lab} ${levels}`);
    if (lab === 'castles' && refuse) throw refuse;
    return levels.map((level) => ({ level, parts: [level], triangles: 1, bytes: 1, meta: { archetype: 'tower', houseLod: null } }));
  };
  return { asked, client: new SettlementMeshWorkerClient({ ...choices, builder: { state: { degraded: false }, capacity: 2, build } }) };
};

test('castles go to the library only when they are told to, whoever makes the houses', async (t) => {
  const [style] = SETTLEMENT_STYLES, warn = t.mock.method(console, 'warn', () => {});
  const own = clientOf({ townHouses: 'library' });
  await own.client.build(style, 'tower', 0);
  assert.deepEqual(own.asked, ['workshop near,far']);
  assert.equal(own.client.canSplit('tower', 0), false);

  const library = clientOf({ townHouses: 'workshop', townCastles: 'library' });
  for (const { kind, variant } of designs) await library.client.build(style, kind, variant);
  assert.deepEqual(library.asked, designs.map(() => 'castles near,far'));
  library.asked.length = 0;
  for (const kind of ['house', 'well', 'boulder']) await library.client.build(style, kind, 0);
  assert.deepEqual(library.asked, ['workshop near,far', 'workshop near,far', 'workshop near,far']);
  assert.equal(library.client.canSplit('tower', 0), frame.townTiers);
  assert.equal(library.client.canSplit('house', 0), false);
  assert.equal((await library.client.build(style, 'keep', 0)).houseLod, null, 'counted among the houses');

  const refusing = clientOf({ townCastles: 'library' }, new LabError('invalid_recipe', 'castles', 'no'));
  assert.deepEqual((await refusing.client.build(style, 'gatehouse', 0)).near, ['near']);
  await refusing.client.build(style, 'keep', 0);
  assert.deepEqual(refusing.asked, ['castles near,far', 'workshop near,far', 'castles near,far', 'workshop near,far']);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(buildingEntry('gatehouse', 0).openDoorId, 'door-1');
});

test('a far castle is made without its stones when only that is asked for', async () => {
  const { asked, client } = clientOf({ townCastles: 'library' });
  const data = await client.build(SETTLEMENT_STYLES[0], 'gatehouse', 0, null, { tier: 'far' });
  assert.deepEqual([data.near, data.far], [[], ['far']]);
  assert.deepEqual(asked, ['castles far']);
});
