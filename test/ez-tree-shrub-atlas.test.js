import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeShrubGeometry } from '../scripts/lib/ez-tree/shrub-atlas.mjs';

test('a shrub has one indexed mesh with bark and leaf UVs in distinct atlas tiles', () => {
  const branches = new THREE.PlaneGeometry(1, 1);
  const leaves = new THREE.PlaneGeometry(1, 1);
  const merged = mergeShrubGeometry({branches, leaves}, {tileSize: 512, gutter: 8});
  try {
    const uv = merged.getAttribute('uv');
    assert.equal(uv.count, 8);
    assert.equal(merged.index.count, 12);
    for (let i = 0; i < 4; i++) {
      assert.ok(uv.getX(i) > 0 && uv.getX(i) < 0.5);
      assert.ok(uv.getX(i + 4) > 0.5 && uv.getX(i + 4) < 1);
    }
    assert.equal(branches.getAttribute('uv').getX(0), 0);
  } finally { merged.dispose(); branches.dispose(); leaves.dispose(); }
});
