import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSnapshot, repeatNoise, seamScore } from '../../scripts/lib/close-foliage/scoring.mjs';

test('rejects invalid captures and distinguishes flat from high contrast bands', () => {
  const limits = { minimumPixels: 256, minimumPairs: 64 };
  const blank = new Float32Array(1024);
  const a = { mask: new Uint8Array(1024).fill(1), luma: blank.map((_,i) => i%2), albedo: blank, shadow: blank };
  assert.equal(seamScore(a,a,32,limits).reduction, 0);
  assert.equal(seamScore(a,{ ...a, luma: blank },32,limits).reduction, 1);
  assert.equal(repeatNoise([blank,blank,blank]), 0);
  assert.throws(() => seamScore(a,{ ...a, mask: blank },32,limits));
  assert.throws(() => checkSnapshot({},{}));
});
