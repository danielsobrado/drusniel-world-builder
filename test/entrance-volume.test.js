import test from 'node:test';
import assert from 'node:assert/strict';
import { entranceSources, packEntranceCells, validateEntranceLight } from '../src/editor/locations/EntranceVolume.js';

const settings = { side: 16, reach: 8, height: 1.5, tint: '#ffffff', samples: 5, gain: 0.4, haze: 0.03, anisotropy: 0.36, wetCoat: 0.6 };
const grid = { sample: (x, y, z) => x < 0 || z > 5 ? -1 : 1 };

test('ignore buried and duplicate entrances and bound the atlas', () => {
  validateEntranceLight(settings);
  assert.throws(() => validateEntranceLight({ ...settings, side: 128 }));
  assert.throws(() => validateEntranceLight({ ...settings, anisotropy: 1 }));
  const exits = [-10, 1, 2, 15, 25, 35, 45].map(x => ({ x, y: 0, z: 0, radius: 2 }));
  const sources = entranceSources(exits, grid, settings);
  assert.deepEqual(sources.map(s => s.x), [1, 15, 25, 35]);
  assert.equal(sources[0].y, 1.5);
});

test('slice addressing separates entrances, stone and solid props', () => {
  const side = settings.side;
  const data = new Uint8Array(2 * side ** 3);
  const sources = [{ x: 0, y: 0, z: 0 }, { x: 40, y: 0, z: 0 }];
  const props = { solidAt: (x, y) => y > 3 && x < 20 };
  assert.equal([...packEntranceCells(data, sources, settings, grid, props)].length, side * 2);
  const at = (i, x, y, z) => data[((i * side + y) * side + z) * side + x];
  assert.equal(at(0, 0, 8, 8), 0);
  assert.equal(at(0, 9, 8, 8), 255);
  assert.equal(at(0, 9, 13, 8), 0);
  assert.equal(at(1, 0, 13, 8), 255);
  assert.equal(at(1, 9, 8, 15), 0);
});
