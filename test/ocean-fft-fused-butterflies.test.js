import assert from 'node:assert/strict';
import test from 'node:test';
import { oceanButterflyPlan } from '../src/editor/water/fft/OceanFftButterflies.js';
import { synthesize2d } from '../src/editor/water/fft/OceanFourierReference.js';
import { TAU } from '../src/editor/water/fft/OceanFftConstants.js';

function transform(input, size, fused) {
  let data = input;
  const evenIndex = (i, sub) => Math.floor(i / sub) * (sub / 2) + i % (sub / 2);
  const butterfly = (i, sub, read) => {
    const even = evenIndex(i, sub);
    const [ar, ai] = read(even), [br, bi] = read(even + size / 2);
    const angle = TAU * (i % sub) / sub, c = Math.cos(angle), s = Math.sin(angle);
    return [ar + br * c - bi * s, ai + br * s + bi * c];
  };
  for (const horizontal of [true, false]) {
    for (const { first, count } of oceanButterflyPlan(Math.log2(size), fused)) {
      const sub = 2 ** first, next = new Float64Array(data.length);
      for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
        const read = index => {
          const offset = 2 * (horizontal ? z * size + index : index * size + x);
          return [data[offset], data[offset + 1]];
        };
        const i = horizontal ? x : z;
        const result = count === 2
          ? butterfly(i, sub * 2, index => butterfly(index, sub, read))
          : butterfly(i, sub, read);
        next.set(result, 2 * (z * size + x));
      }
      data = next;
    }
  }
  return data;
}

test('paired Stockham stage addressing matches the direct 2D inverse DFT', () => {
  for (const size of [8, 16, 32]) {
    const input = Float64Array.from({ length: 2 * size * size }, (_, i) => Math.sin(i * 0.271) + Math.cos(i * 0.139));
    const reference = synthesize2d(input, size);
    const control = transform(input, size, false);
    const candidate = transform(input, size, true);
    for (let i = 0; i < reference.length; i++) {
      assert.ok(Math.abs(candidate[i] - reference[i]) < 1e-8, `size=${size}, index=${i}`);
      assert.equal(candidate[i], control[i]);
    }
  }
});
