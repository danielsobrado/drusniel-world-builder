import assert from 'node:assert/strict';
import test from 'node:test';
import { houses } from '../src/labs/houses.js';
import { buildingRecipe } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { roofSnowBlanket } from '../src/editor/world/settlements/snow/roofSnowBlanket.js';

/** A gable of two faces, 4 m by 6 m, its ridge along z at 2 m. */
const gable = () => ({
  slot: 'roof', index: Uint32Array.from([0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5]),
  attributes: { position: { array: Float32Array.from([-2, 0, 0, -2, 0, 6, 0, 2, 6, 0, 2, 0, 2, 0, 6, 2, 0, 0]), itemSize: 3 } },
});
const roofAt = (x) => 2 - Math.abs(x);

test('snow lies over the whole roof, above it, and its rim ends on the slates', () => {
  const { attributes: { position, normal, snowDepth }, index } = roofSnowBlanket([gable()]);
  let most = 0, covered = 0;
  for (let i = 0; i < position.array.length; i += 3) {
    const over = position.array[i + 1] - roofAt(position.array[i]);
    assert.ok(over > -0.1 && over < 0.6, `${over}`);
    assert.ok(snowDepth.array[i / 3] >= 0);
    most = Math.max(most, over);
  }
  assert.ok(most > 0.12);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => [0, 2].map((axis) => position.array[index[i + corner] * 3 + axis]));
    const area = ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])) / 2;
    assert.ok(area > -1e-6, 'every face is seen from above');
    covered += area;
  }
  assert.ok(covered > 21, `${covered} of 24 square metres`);
  assert.ok([...normal.array].every(Number.isFinite));
});

test('a house of the lab brings its blanket, and a building without a roof none', () => {
  const recipe = houses.normalize(buildingRecipe(SETTLEMENT_STYLES[0], 'house', 0));
  const [near] = houses.generate(recipe, { levels: ['near'] });
  const snow = near.parts.find(({ slot }) => slot === 'snow');
  assert.ok(snow.index.length / 3 > 200 && snow.index.length / 3 < 6000, `${snow.index.length / 3}`);
  assert.equal(roofSnowBlanket([{ slot: 'stone', attributes: {}, index: [0, 1, 2] }]), null);
});
