import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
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

test('fitted plain batches reserve finish data for vessels and reset it for adjacent objects', () => {
  const b = new InteriorBuilder();
  b.enter({ x: 0, z: 0, yaw: 0 });
  b.wareFinishes = true;
  b.use('plain');
  for (const role of Object.keys(VESSELS.profiles)) {
    const shape = turnedWare(role);
    const [roughness, metalness] = shape.finish;
    assert.ok(roughness > 0 && roughness <= 1 && metalness >= 0 && metalness <= 1);
    b.mesh(shape, 0, 0, 0, 0, [1, 1, 1], shape.tint);
  }
  b.box(0, 1, 0, 1, 0, 1, [1, 1, 1]);
  const [{ uvs }] = b.arrays();
  let i = 0;
  for (const role of Object.keys(VESSELS.profiles)) {
    const shape = turnedWare(role);
    for (let j = 0; j < shape.positions.length / 3; j++) {
      assert.equal(uvs[i++], Math.fround(shape.finish[0]));
      assert.equal(uvs[i++], Math.fround(shape.finish[1]));
    }
  }
  assert.ok(i < uvs.length && uvs.subarray(i).every(value => value === 0));
});
