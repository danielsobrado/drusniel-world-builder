import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGenerationResult, assertRepeatableGeneration } from '../scripts/lib/ez-tree/asset-qa-result.mjs';

const manifestHash = 'a'.repeat(64);
const sample = {directory: 'tmp/ez-tree-candidates/' + manifestHash, manifestHash, prototypes: 23};
const message = 'EZ_TREE_RESULT ' + JSON.stringify(sample);
test('generator result is parsed only from its exact machine-readable record', () => {
  assert.deepEqual(parseGenerationResult('progress\n' + message + '\n'), sample);
  assert.throws(() => parseGenerationResult(message + '\n' + message));
  assert.throws(() => parseGenerationResult('EZ_TREE_RESULT {"directory":"invalid"}'));
});
test('different manifests, paths or prototype counts fail repeatability', () => {
  assert.doesNotThrow(() => assertRepeatableGeneration(sample, {...sample}));
  for (const change of [{manifestHash: 'b'.repeat(64)}, {directory: 'other'}, {prototypes: 22}]) {
    assert.throws(() => assertRepeatableGeneration(sample, {...sample, ...change}), /not reproducible/);
  }
});
