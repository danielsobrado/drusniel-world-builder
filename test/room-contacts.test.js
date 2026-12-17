import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { RoomSurfaces } from '../src/editor/world/settlements/view/interior/RoomSurfaces.js';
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

test('stacked members follow shelf edits without bridging open space or shading themselves', () => {
  for (const height of [0.6, 1.2]) {
    const contacts = new RoomContacts(bounce.contact.small, 0);
    const surfaces = new RoomSurfaces(null);
    surfaces.parts = surfaces.collectContacts = contacts;
    contacts.beginPiece(surfaces, 7);
    const white = [1, 1, 1];
    surfaces.use('wood').box(0, 0.1, 0, 0.2, 0, height, white);
    surfaces.box(0, 1, 0, 0.2, height, height + 0.04, white);
    surfaces.prism(0.5, 0.1, 0.05, height + 0.04, height + 0.2, white, { cap: false });
    surfaces.box(0.48, 0.52, 0.08, 0.12, height + 0.2, height + 0.3, white);
    const at = (x, y) => contacts.select(...Array(4).fill([x, y, 0.1]));
    assert.ok(at(0, 0));
    assert.equal(at(0.5, 0), null);
    assert.ok(at(0.55, height + 0.04));
    assert.equal(at(0.8, height + 0.04), null);
    assert.ok(at(0.5, height + 0.2));
    assert.equal(at(0.5, height + 0.1), null);
    const receiver = new InteriorBuilder();
    receiver.enter({ x: 0, z: 0, yaw: 0 });
    receiver.parts = receiver.contacts = contacts;
    contacts.beginPiece(receiver, 7);
    receiver.use('wood').box(0, 0.1, 0, 0.2, 0, height, white);
    receiver.box(0, 1, 0, 0.2, height, height + 0.04, white);
    assert.ok(contacts.remaining < bounce.contact.small.extraVertices);
    contacts.boundary(receiver, true);
    assert.equal(at(0.55, height + 0.04), null);
    assert.ok(at(0.5, height + 0.2));
  }
});

test('contact decays across vertical clearance and duplicate bearings never compound', () => {
  const settings = bounce.contact.small;
  const contacts = new RoomContacts(settings, 0);
  const shade = gap => contacts.shade([0, 0, 0], [0, 0, gap, 0, 0, gap]);
  assert.equal(shade(0), 1 - settings.darkening);
  assert.ok(shade(0) < shade(settings.baseTolerance / 2));
  assert.equal(shade(settings.baseTolerance), 1);
});

test('one indexed object can bear at two elevations without treating its lid as a foot', () => {
  const contacts = new RoomContacts(bounce.contact.small, 0);
  const positions = [], normals = [], indices = [];
  for (const [x, y, sign] of [[0, 0, -1], [1, 0.4, -1], [1, 0.8, 1]]) {
    const i = positions.length / 3;
    positions.push(x, y, 0, x + 0.1, y, 0, x, y, 0.15);
    normals.push(0, sign, 0, 0, sign, 0, 0, sign, 0);
    indices.push(i, i + 1, i + 2);
  }
  contacts.record(4, { positions, normals, indices }, 0, 0);
  const at = (x, y) => contacts.select(...Array(4).fill([x, y, 0]));
  assert.ok(at(0, 0));
  assert.ok(at(1, 0.4));
  assert.equal(at(1, 0), null);
  assert.equal(at(1, 0.8), null);
  contacts.owner = 4;
  assert.equal(at(1, 0.4), null);
});
