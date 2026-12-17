import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { RoomBounce, validateBounce } from '../src/editor/world/settlements/view/interior/RoomBounce.js';
import { RoomContacts } from '../src/editor/world/settlements/view/interior/RoomContacts.js';

const { bounce } = yaml.load(readFileSync('config/qa/interior-bounce.yaml', 'utf8'));
const surfaces = {
  positions: [0, 0, -1, 0, 2, 1], normals: [0, 1, 0, 0, 1, 0],
  reflectance: Array(6).fill(1), indices: []
};

test('dense gather cap never increases requests, including at the threshold', () => {
  const make = (vertices, rays) => new RoomBounce(surfaces, null, { ...bounce, rays, dense: { vertices, rays: 8 } });
  assert.equal(make(3, 10).rays, 10);
  assert.equal(make(2, 10).rays, 8);
  assert.equal(make(1, 4).rays, 4);
  for (const settings of [{ dense: { vertices: 2, rays: 0 } },
    { contact: { ...bounce.contact, small: { ...bounce.contact.small, spacing: 0 } } }]) {
    assert.throws(() => validateBounce({ ...bounce, ...settings }), /Invalid interior bounce/);
  }
});

test('only actual support vertices refine and darken the receiving board', () => {
  const contacts = new RoomContacts(bounce.contact.small, 0);
  const board = [[0, 1, 0], [0, 1, 0.2], [0.2, 1, 0.2], [0.2, 1, 0]];
  contacts.record(0, { positions: [0, 0, 0, 0, 1, 0, 0.1, 0, 0], indices: [0, 1, 2] }, 0, 0);
  assert.equal(contacts.select(...board), null);
  contacts.record(1, { positions: [0.1, 1, 0.1, 0.1, 1, 0.1, 0, 1.2, 0], indices: [0, 1, 2] }, 0, 0);
  const near = contacts.select(...board);
  assert.deepEqual(near, [0.1, 0.1, 1]);
  assert.equal(contacts.shade(board[0], near), 1);
  assert.equal(contacts.shade([0.1, 1, 0.1], near), 1 - bounce.contact.small.darkening);
  const builder = new InteriorBuilder();
  builder.enter({ x: 0, z: 0, yaw: 0 });
  builder.use('wood');
  builder.contacts = contacts;
  builder.quad(...board, [0, 1, 0], [1, 1, 1], 1, [0, 0], 0.12);
  const [group] = builder.arrays();
  assert.equal(group.positions.length, 25 * 3);
  assert.equal(group.indices.length, 96);
  assert.ok(group.colors[12 * 4] < group.colors[0]);
});

test('supports follow transformed geometry, without filling gaps or shading their owner', () => {
  for (const [x, y, width] of [[-2, 0, 1], [4, 3, 2]]) {
    const contacts = new RoomContacts(bounce.contact.small, y);
    const positions = [0, -20, 0], indices = [0, 0, 0];
    for (const dx of [x, x + width]) {
      const i = positions.length / 3;
      positions.push(dx, y - 0.01, 0, dx, y, 1, dx, y + 1, 0);
      indices.push(i, i + 1, i + 2);
    }
    contacts.record(5, { positions, indices }, 3, 3);
    const at = (u, h = y) => Array(4).fill([u, h, 0.5]);
    assert.ok(contacts.select(...at(x)));
    assert.ok(contacts.select(...at(x + width)));
    assert.equal(contacts.select(...at(x + width / 2)), null);
    assert.equal(contacts.select(...at(x, y + 0.1)), null);
    contacts.owner = 5;
    assert.equal(contacts.select(...at(x)), null);
  }
});

test('a thin layer blocks nearby rays without returning light from its underside', () => {
  const mesh = { positions: [-5, 0.04, -5, 0, 0.04, 5, 5, 0.04, -5],
    normals: [0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 1, 2], reflectance: Array(9).fill(1) };
  const room = new RoomBounce(mesh, () => assert.fail('backface emitted light'), bounce);
  assert.ok(room.at([0, 0, 0], [0, 1, 0]).every(v => v === 0));
  assert.ok(room.visibility < 1);
});
