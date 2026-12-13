import assert from 'node:assert/strict';
import test from 'node:test';
import { applyStreamPowerErosion } from '../src/editor/world/mountains/DrainageNetwork.js';

test('reused drainage workspace preserves the full fluvial output and pins', () => {
  for (const size of [3, 8, 24]) for (const iterations of [0, 1, 4, 8]) {
    const length = size ** 2;
    const heights = Float32Array.from({ length }, (_, i) => 70 + Math.sin(i * 0.72) * 32 + Math.cos(i / size) * 13);
    const riverMask = Uint8Array.from({ length }, (_, i) => i % 11 === 0 ? 2 : i % 7 === 0 ? 1 : 0);
    const pinnedMask = Uint8Array.from({ length }, (_, i) => i % 13 === 0 ? 1 : 0);
    const upliftMask = Float32Array.from({ length }, (_, i) => (i % 7) / 6);
    const catchmentPrior = Float32Array.from({ length }, (_, i) => (i % 5) / 4);
    const profile = { fluvialErodibility: 0.45, valleyUShape: 0.5, terraceStrength: 0.3 };
    const options = { iterations, riverMask, pinnedMask, upliftMask, catchmentPrior, catchmentIncisionGain: 0.5 };
    const a = heights.slice(), b = heights.slice();
    const control = applyStreamPowerErosion(a, size, size, 32, profile, options);
    const candidate = applyStreamPowerErosion(b, size, size, 32, profile, { ...options, reuseDrainageWorkspace: true });
    assert.deepEqual(b, a);
    assert.deepEqual(candidate, control);
    for (let i = 0; i < length; i++) if (pinnedMask[i] || riverMask[i] === 2) assert.equal(b[i], heights[i]);
  }
});
