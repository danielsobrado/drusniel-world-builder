import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { NpcSystem } from '../src/editor/actors/NpcSystem.js';
import { unseenPeople } from './helpers/people.js';

const terrainView = { getCanonicalHeight: () => 0, floatingOrigin: { toRender: (x, z) => ({ x, z }) } };
/** People of 1.7 m who stay where they are put for a long while. */
function people(places, canStand) {
  const npcs = new NpcSystem({ scene: new THREE.Scene(), terrainView, made: unseenPeople(), canStand });
  places.forEach(([x, z], seed) => { npcs.spawn({ id: `${seed}`, x, z, seed, wander: 0 }, {}); });
  const all = [...npcs.entries.values()];
  for (const entry of all) entry.wait = 1000;
  return { npcs, all, apart: () => Math.min(...all.flatMap((one, index) => all.slice(index + 1).map((other) => Math.hypot(one.x - other.x, one.z - other.z)))) };
}
const pass = (npcs, seconds) => { for (let time = 0; time < seconds; time += 0.05) npcs.update(0.05, null); };

test('a crowd put at one place stands apart, comes to rest, and stays on ground it can stand on', () => {
  const { npcs, all, apart } = people([[0, 0], [0, 0], [0.2, 0], [0, 0.3], [0.1, 0.1]], (x) => x >= -0.05);
  pass(npcs, 10);
  assert.ok(apart() > 0.65, `${apart()} m`);
  const rested = all.map(({ x, z }) => [x, z]);
  pass(npcs, 1);
  assert.deepEqual(all.map(({ x, z }) => [x, z]), rested);
  assert.ok(all.every(({ x }) => x >= -0.05));
});

test('two who meet head on pass each other', () => {
  const { npcs, all: [east, west], apart } = people([[-5, 0], [5, 0]]);
  east.target = { x: 5, z: 0 }; west.target = { x: -5, z: 0 };
  let nearest = Infinity;
  for (let time = 0; time < 14; time += 0.05) { npcs.update(0.05, null); nearest = Math.min(nearest, apart()); }
  assert.ok(east.x > 3 && west.x < -3, `${east.x} and ${west.x}`);
  assert.ok(nearest > 0.5, `${nearest} m`);
});
