import assert from 'node:assert/strict';
import test from 'node:test';
import { environmentalQaFlag } from '../src/editor/performance/EnvironmentalQaFlags.js';

test('world compute candidates require WebGPU and explicit independent opt-in', () => {
  const renderer = { backend: { isWebGPUBackend: true } };
  for (const value of ['', '0', 'true', 'yes', '2']) {
    assert.equal(environmentalQaFlag(renderer, 'snowDeformationPingPong', '?snowDeformationPingPong=' + value), false);
  }
  assert.equal(environmentalQaFlag(renderer, 'snowDeformationPingPong', '?snowDeformationPingPong=1'), true);
  assert.equal(environmentalQaFlag(renderer, 'snowDeformationSparseTiles', '?snowDeformationPingPong=1'), false);
  assert.equal(environmentalQaFlag(null, 'snowDeformationPingPong', '?snowDeformationPingPong=1'), false);
  assert.equal(environmentalQaFlag({ backend: { isWebGPUBackend: false } }, 'snowDeformationPingPong', '?snowDeformationPingPong=1'), false);
});
