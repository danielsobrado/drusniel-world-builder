import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { VESSELS } from '../src/editor/world/settlements/view/interior/VesselProfiles.generated.js';
import { turnedWare } from '../src/editor/world/settlements/view/interior/TurnedWare.js';

test('vessel profiles match their source and close both sides of every edge', () => {
  assert.deepEqual(VESSELS, yaml.load(readFileSync('config/interior-vessels.yaml', 'utf8')));
  for (const role of Object.keys(VESSELS.profiles)) {
    const shape = turnedWare(role);
    const { indices, positions, normals, tones } = shape;
    assert.equal(shape, turnedWare(role));
    assert.equal(positions.length, normals.length);
    assert.equal(positions.length, 3 * tones.length);
    assert.ok(tones.every(t => Number.isFinite(t) && t > 0));
    const edges = new Map();
    for (let i = 0; i < indices.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = indices[i + k], b = indices[i + (k + 1) % 3];
        assert.ok(a !== b && a >= 0 && a < tones.length);
        assert.ok(Math.abs(Math.hypot(...normals.slice(a * 3, a * 3 + 3)) - 1) < 1e-6);
        assert.equal(edges.has(a + ':' + b), false);
        edges.set(a + ':' + b, b + ':' + a);
      }
    }
    for (const reverse of edges.values()) assert.ok(edges.has(reverse), role);
  }
});
