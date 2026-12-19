import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { hierarchyReference } from '../../src/editor/stylized/forest/closeNormalReference.js';

const config = load(readFileSync('editor.config.yaml', 'utf8')).stylizedSurface.closeFoliage.normals;
test('opposing cards converge without losing the parent across distance and handoff', () => {
  for (let distance = 0; distance <= 65; distance += 0.25) {
    for (const handoff of [0, 0.5, 1]) {
      const normal = x => hierarchyReference(config, {
        distance, handoff, leaf: [x, 0, 0], crown: [0, 1, 0], branch: [0, 1, 0], softness: 0.82,
      });
      assert.deepEqual(normal(1), normal(-1));
      assert.ok(Math.abs(Math.hypot(...normal(0)) - 1) < 1e-5);
    }
  }
});
