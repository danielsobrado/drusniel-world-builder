import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { grow, stream } from '../../scripts/lib/close-foliage/growth.mjs';

test('seeded growth is bounded and rooted', () => {
  const cfg = load(readFileSync('config/close-foliage.yaml', 'utf8'));
  for (const name of Object.keys(cfg.profiles)) {
    const run = () => grow(cfg, name, true, stream(name, 0), new Vector3(), new Vector3(0, 1, 0));
    const nodes = run();
    assert.deepEqual(run(), nodes);
    assert.ok(nodes.length > 1 && nodes.length <= cfg.growth.segments + 1);
    nodes.forEach((n, i) => {
      assert.ok(n.parent < i && n.children.length <= 2 && n.at.length() <= 1);
      if (i) assert.ok(nodes[n.parent].children.includes(i));
    });
  }
});
