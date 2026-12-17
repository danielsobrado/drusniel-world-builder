import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { seatScan } from '../src/editor/world/settlements/view/interior/ScanSupport.js';
import { refineReceiver } from '../src/editor/world/settlements/view/interior/ScanReceiver.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { RoomContacts } from '../src/editor/world/settlements/view/interior/RoomContacts.js';

function board(y, slope = 0) {
  return {
    positions: [-1, y - slope, -1, -1, y - slope, 1, 1, y + slope, 1, 1, y + slope, -1],
    indices: [0, 1, 2, 0, 2, 3], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    uvs: [0, 0, 0, 1, 1, 1, 1, 0], size: [2, y + slope, 2]
  };
}

test('rotated, stretched supports seat the whole base at the requested level', () => {
  for (const height of [0.61, 0.62]) {
    const prop = board(height, 0.01);
    prop.positions.push(...board(1.2).positions);
    prop.normals.push(...board(1.2).normals);
    prop.indices.push(4, 5, 6, 4, 6, 7);
    prop.size[1] = 1.2;
    const parent = { prop, x: -2, y: 3, z: 8, yaw: Math.PI / 2, scale: [2, 1.5, 1] };
    const child = { prop: board(0), x: -2, z: 7, yaw: 0, scale: [0.1, 1, 0.2] };
    assert.ok(seatScan(parent, child, 0.6));
    assert.ok(Math.abs(child.y - (3 + 1.5 * (height + 0.006))) < 1e-8);
    assert.ok(seatScan(parent, child, 1.2));
    assert.equal(child.y, 4.8);
    assert.equal(seatScan(parent, child, 0.9), false);
    child.z = 6.1;
    assert.equal(seatScan(parent, child, 1.2), false);
  }
});

test('missing support and reversed winding cannot suspend a prop over empty space', () => {
  const parent = { prop: board(0.23), x: 0, y: 0, z: 0, yaw: 0, scale: [1, 1, 1] };
  const child = { ...parent, prop: board(0), scale: [0.2, 1, 0.2] };
  assert.ok(seatScan(parent, child));
  assert.equal(child.y, 0.23);
  parent.prop.indices.reverse();
  assert.equal(seatScan(parent, child), false);
  parent.prop.indices = [];
  assert.equal(seatScan(parent, child), false);
});

test('scanned receivers attenuate fire, hearth and sky together, leaving shared tint and yaw intact', () => {
  const settings = yaml.load(readFileSync('config/qa/interior-bounce.yaml', 'utf8')).bounce.contact.small;
  const bake = withSupport => {
    const b = new InteriorBuilder();
    const source = { at: [0, 2, 0], color: [1, 1, 1], strength: 1, radius: 3 };
    b.enter({ x: 0, z: 0, yaw: 0.9 }, [{ ...source, hearth: true }, { ...source, sky: true }]);
    b.splitFire = true;
    if (withSupport) {
      b.contacts = new RoomContacts(settings, 0);
      b.contacts.record(1, board(1), 0, 0);
    }
    b.use('props').mesh(board(1), 0, 0, 0, 0, [1, 1, 1], [1, 1, 1]);
    return b.arrays()[0];
  };
  const base = bake(false), next = bake(true);
  for (const key of ['positions', 'colors', 'indices']) assert.deepEqual(next[key], base[key]);
  assert.ok(next.fire[0] > 0 && next.fire[0] < base.fire[0]);
  assert.deepEqual(next.fire, next.hearth);
  assert.ok((next.sky[0] & 255) < (base.sky[0] & 255));
  assert.equal(next.sky[0] >>> 24, base.sky[0] >>> 24);
});

test('local splits preserve area, winding, texture coordinates and source buffers', () => {
  const scan = board(0.8);
  const hits = [{ face: 0, u: 0.2, v: 0.5, reach: 0.1 }];
  const { indices, positions, uvs } = refineReceiver(scan, [2, 1, 0.5], hits);
  assert.equal(scan.indices.length, 6);
  assert.equal(indices.length, 30);
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3).map(index => index * 3);
    const triangle = ((positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a])
      - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])) / 2;
    assert.ok(triangle > 0);
    area += triangle;
  }
  assert.ok(Math.abs(area - 4) < 1e-10);
  for (let i = 0; i < positions.length / 3; i++) {
    assert.ok(Math.abs(positions[i * 3] - (2 * uvs[i * 2] - 1)) < 1e-10);
    assert.ok(Math.abs(positions[i * 3 + 2] - (2 * uvs[i * 2 + 1] - 1)) < 1e-10);
  }
});
