import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateParticleScreenCoverage } from '../src/editor/vfx/render/ParticleScreenCoverage.js';

const ortho = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
const perspective = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0] };
function streams(rows) {
  return { vfxA: Float32Array.from(rows.flatMap(r => r.slice(0, 4))),
    vfxC: Float32Array.from(rows.flatMap(r => [0, 1, 0, r[4] ?? 0])),
    vfxE: Float32Array.from(rows.flatMap(r => [r[5] ?? 0, r[6] ?? 0, 0, 0])) };
}

test('overlapping rectangles accumulate instead of reporting unique pixels', () => {
  const result = estimateParticleScreenCoverage(streams([[0, 0, -5, 1, 0, 0, 2], [0, 0, -5, 1]]), 2, ortho);
  assert.equal(result.screenRectViewportSum, 2);
  assert.equal(result.billowRectViewportSum, 1);
  assert.equal(result.offscreenXYInstances, 0);
});

test('XY rejection and clipped rectangles remain diagnostic only', () => {
  const result = estimateParticleScreenCoverage(streams([[10, 0, -5, 1], [1, 0, -5, 1]]), 2, ortho);
  assert.equal(result.offscreenXYInstances, 1);
  assert.equal(result.screenRectViewportSum, 0.5);
});

test('eye crossings use a full viewport and entirely behind sprites are excluded', () => {
  const result = estimateParticleScreenCoverage(streams([[0, 0, -0.5, 1], [0, 0, 5, 1]]), 2, perspective);
  assert.equal(result.eyeCrossingInstances, 1);
  assert.equal(result.offscreenXYInstances, 1);
  assert.equal(result.screenRectViewportSum, 1);
});

test('axial extent affects the envelope and invalid coordinates are counted separately', () => {
  const result = estimateParticleScreenCoverage(streams([[0, 0, -10, 1, 3, 1], [NaN, 0, 0, 1]]), 2, perspective);
  const expected = (4 / 8) ** 2 * 0.25;
  assert.equal(result.screenRectViewportSum, expected);
  assert.equal(result.invalidCoverageInstances, 1);
  assert.equal(estimateParticleScreenCoverage(streams([]), 0, perspective).coverageInputInstances, 0);
});
