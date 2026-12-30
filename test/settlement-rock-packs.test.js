import assert from 'node:assert/strict';
import test from 'node:test';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { SETTLEMENT_STONES } from '../src/editor/world/settlements/SettlementStones.js';
import { settlementGenerator } from '../src/editor/world/settlements/view/settlementGenerator.js';
import { SettlementMeshWorkerClient } from '../src/editor/world/settlements/view/SettlementMeshWorkerClient.js';
import { LabError } from '../src/labs/LabError.js';

const KINDS = Object.keys(SETTLEMENT_STONES).filter((kind) => SETTLEMENT_STONES[kind].packs);
const STONES = [...new Map(SETTLEMENT_STYLES.map((style) => [style.style, style])).values()];
/** Share of a rock's size that its mesh may stand off the box a walker meets (SOLID_PROPS). */
const OFF_THE_SOLID = 0.2;
const SOLID = Object.freeze({ width: 1, height: 0.6 });
const LEVELS = Object.freeze(['near', 'far']);

const recipeOf = (style, kind, variant) => settlementGenerator.normalize({ style, kind, variant, rockPacks: true });

for (const style of STONES) {
  test(`large rocks of ${style.style} fill the solid they stand for, and get simpler far away`, async () => {
    for (const kind of KINDS) for (let variant = 0; variant < SETTLEMENT_STONES[kind].variants; variant += 1) {
      const recipe = recipeOf(style, kind, variant), [near, far] = await settlementGenerator.generate(recipe, { levels: LEVELS });
      const name = `${style.style} ${kind} ${variant}`;
      assert.ok(settlementGenerator.keeps(recipe), 'a bake is worth keeping');
      assert.ok(near.triangles > 1500 && near.triangles < 4000, `${name}: ${near.triangles} triangles`);
      assert.ok(far.triangles < near.triangles / 2.5, `${name}: ${far.triangles} triangles far away`);
      for (const { bounds: { min, max }, parts: [{ attributes }] } of [near, far]) {
        assert.deepEqual(Object.keys(attributes), ['position', 'normal', 'color', 'uv']);
        for (const { array } of Object.values(attributes)) assert.ok(array.every(Number.isFinite));
        for (const axis of [0, 2]) {
          const stray = Math.max(Math.abs(max[axis] - SOLID.width / 2), Math.abs(min[axis] + SOLID.width / 2));
          assert.ok(stray < OFF_THE_SOLID, `${name}: ${stray.toFixed(2)} off its solid`);
        }
        assert.ok(Math.abs(max[1] - SOLID.height) < OFF_THE_SOLID, `${name}: ${max[1].toFixed(2)} high`);
        assert.ok(min[1] < 0, `${name} stands in the ground`);
      }
    }
  });
}

test('small stones, and all of them without rock packs, stay as they are', () => {
  const [style] = STONES;
  assert.equal(recipeOf(style, 'fieldstone', 0).archetype, 'loose-stone');
  assert.equal(settlementGenerator.normalize({ style, kind: KINDS[0], variant: 0 }).archetype, 'loose-stone');
  assert.notDeepEqual(recipeOf(style, KINDS[0], 0), recipeOf(style, KINDS[0], 1));
});

test('a rock that cannot be baked is the enlarged stone', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {}), asked = [];
  const builder = { state: { degraded: false }, capacity: 1, async build(lab, input) {
    asked.push(Boolean(input.rockPacks));
    if (input.rockPacks) throw new LabError('generation_failed', lab, 'no');
    return [{ level: 'near', parts: [], meta: {} }];
  } };
  await new SettlementMeshWorkerClient({ builder, rockPacks: true }).build(STONES[0], KINDS[0], 0);
  assert.deepEqual(asked, [true, false]);
  assert.equal(warn.mock.callCount(), 1);
  await new SettlementMeshWorkerClient({ builder }).build(STONES[0], KINDS[0], 0);
  assert.deepEqual(asked, [true, false, false]);
});
