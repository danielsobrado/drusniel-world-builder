import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { planRoom, lightsOf, withoutOverlaps } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { bindWorktops, worktopHeights } from '../src/editor/world/settlements/view/interior/Worktops.js';
import { joinedCounter } from '../src/editor/world/settlements/view/interior/JoinedCounter.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { RoomContacts } from '../src/editor/world/settlements/view/interior/RoomContacts.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const recipe = { ...load('interior-construction'), ...load('qa/marlne-joinery') };
const shell = { x0: -3, x1: 3, back: -3, inner: 3, doorLeft: -0.5, doorRight: 0.5 };
const shop = { kind: 'shop', x: 8, z: -16 };

test('worktop settings move the entire set and emitter without changing the solid or control', () => {
  const original = planRoom(shop, shell);
  const control = original.pieces.find(p => p.type === 'counter');
  for (const counter of [1.05, 0.96]) {
    const { pieces, lights } = planRoom(shop, shell, 2.7, { ...worktopHeights(recipe), counter });
    assert.deepEqual(pieces.find(p => p.type === 'counter').solid, control.solid);
    const candle = pieces.find(p => p.type === 'candle');
    assert.equal(candle.y, counter);
    assert.equal(pieces.find(p => p.type === 'tableware').y, counter);
    assert.ok(lights.some(({ at }) => at[0] === candle.x && at[1] === counter + 0.3 && at[2] === candle.z));
  }
  assert.deepEqual(planRoom(shop, shell), original);
});

test('rejecting the supporting counter also rejects the candle, its light and the wares', () => {
  const plan = planRoom(shop, shell, 2.7, worktopHeights(recipe));
  const counter = plan.pieces.find(p => p.type === 'counter');
  const obstacle = { type: 'crate', solid: counter.solid.slice() };
  const pieces = withoutOverlaps([obstacle, ...plan.pieces], () => true);
  const lights = lightsOf(shell, pieces, 2.7);
  assert.ok(!pieces.some(p => ['candle', 'counter', 'tableware'].includes(p.type)));
  assert.ok(!lights.some(l => l.radius === 0.8));
});

test('worktop binding respects existing sets and is independent of emission order', () => {
  const top = { type: 'table', x: 0, z: 0, solid: [-1, 1, -1, 1, 0.8], set: 'a' };
  const item = { type: 'candle', x: 0, z: 0, set: 'a' };
  const other = { ...item, set: 'b' };
  bindWorktops([item, other, top], { table: 0.73 });
  assert.equal(item.y, 0.73);
  assert.equal(other.y, undefined);
});

test('both counter orientations sample contacts across a board joint in room space', () => {
  const { counter } = recipe.frame;
  const settings = load('qa/interior-bounce').bounce.contact.small;
  for (const crosswise of [false, true]) {
    const b = new InteriorBuilder();
    b.enter({ x: 0, z: 0, yaw: 0 });
    const solid = crosswise ? [1, 3, 4, 4.5, 1.05] : [1, 1.5, 4, 6, 1.05];
    const off = counter.widths[0] * 0.5;
    const [x, z] = crosswise ? [2, 4 + off] : [1.5 - off, 5];
    const contacts = b.contacts = new RoomContacts(settings, 0);
    contacts.bases.push({ owner: 2, x0: x, x1: x, z0: z, z1: z, y: counter.height, points: [x, z] });
    const sides = new Set();
    const shade = contacts.shade.bind(contacts);
    contacts.shade = (point, near) => {
      const transfer = shade(point, near);
      if (transfer < 1) sides.add(Math.sign(crosswise ? point[2] - z : point[0] - x));
      return transfer;
    };
    joinedCounter(b, { solid, crosswise }, 0, recipe, 31);
    assert.deepEqual(sides, new Set([-1, 1]));
    assert.ok(contacts.remaining >= 0);
  }
});
