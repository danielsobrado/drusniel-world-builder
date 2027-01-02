import assert from 'node:assert/strict';
import test from 'node:test';
import { vec3 } from 'three/tsl';
import { biomeUnderstoryColor } from '../src/editor/stylized/AuthoredFoliageMaterial.js';
import { stormSnowCoverAt } from '../src/editor/weather/storm/snowField/snowFieldState.js';

/** Every node a graph is built from. */
function nodesOf(root) {
  const seen = new Set(), open = [root];
  while (open.length) {
    const node = open.pop();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    for (const child of node.getChildren()) open.push(child);
  }
  return seen;
}

test('a storm\'s snow lies on shrubs, plants and logs as it does on crowns and ground', () => {
  const storm = [...nodesOf(stormSnowCoverAt(vec3(0).xz))].filter((node) => node.isUniformNode);
  const plant = nodesOf(biomeUnderstoryColor(vec3(0.2, 0.3, 0.1)));
  assert.ok(storm.length > 0);
  assert.ok(storm.some((node) => plant.has(node)), 'the plant\'s colour must read the storm\'s snow cover');
});
