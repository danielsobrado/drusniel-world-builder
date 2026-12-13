import assert from 'node:assert/strict';
import test from 'node:test';
import { computeWorkloadFamily, summarizeComputeWorkloads } from '../src/editor/performance/qa/ComputeWorkloadAttribution.js';

test('known groups use stable families without inventing per-kernel costs', () => {
  assert.equal(computeWorkloadFamily(['ocean-fft-evolve', 'ocean-fft-row-2', 'ocean-fft-columns-workgroup']), 'ocean-fft');
  assert.equal(computeWorkloadFamily(['oak reset indirect draw', 'pine frustum cull workgroup']), 'vegetation-impostor');
  assert.equal(computeWorkloadFamily(['snow-deform-sparse-step', 'snow-deform-copy']), 'snow-deformation');
  assert.equal(computeWorkloadFamily(['snow-particles-init', 'snow-particles-step']), 'snow-particles');
  assert.equal(computeWorkloadFamily(['water-ripple-forward']), 'water-ripple');
  assert.equal(computeWorkloadFamily(['coastal-swash-backward']), 'coastal-swash');
});

test('unclassified and mixed groups cannot contribute to a known family', () => {
  assert.equal(computeWorkloadFamily(['unnamed']), 'unclassified');
  assert.equal(computeWorkloadFamily([]), 'unclassified');
  assert.equal(computeWorkloadFamily(['ocean-fft-evolve', 'unnamed']), 'mixed');
  assert.equal(computeWorkloadFamily(['snow-particles-step', 'water-ripple-forward']), 'mixed');
  assert.equal(computeWorkloadFamily(['ocean-fft-output-height']), 'unclassified');
});

test('aggregate only measured whole groups and keep CPU and GPU durations separate', () => {
  assert.deepEqual(summarizeComputeWorkloads([
    { family: 'ocean-fft', gpuMs: 2, cpuMs: 0.25 },
    { family: 'ocean-fft', gpuMs: 3, cpuMs: 0.5 },
    { family: 'mixed', gpuMs: 1, cpuMs: 0.125 },
  ]), { 'ocean-fft': { groups: 2, measured: 2, gpuMs: 5, cpuMs: 0.75 },
    mixed: { groups: 1, measured: 1, gpuMs: 1, cpuMs: 0.125 } });
});

test('missing or invalid samples make a family total unknown, not zero', () => {
  assert.deepEqual(summarizeComputeWorkloads([
    { family: 'snow-particles', gpuMs: 1, cpuMs: 0.25 },
    { family: 'snow-particles', gpuMs: null, cpuMs: 0.25 },
    { family: 'snow-particles', gpuMs: 2, cpuMs: null },
    { family: 'coastal-swash', gpuMs: 0, cpuMs: 0 },
  ]), { 'snow-particles': { groups: 3, measured: 2, gpuMs: null, cpuMs: null },
    'coastal-swash': { groups: 1, measured: 1, gpuMs: 0, cpuMs: 0 } });
});
