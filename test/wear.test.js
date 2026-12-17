import assert from 'node:assert/strict';
import test from 'node:test';
import { box } from '../src/editor/locations/gen/propKit.js';
import { worn } from '../src/editor/locations/gen/wear.js';
import { CarvedSkin } from '../src/editor/locations/generators/cavern/carved/CarvedSkin.js';
import { cliffHost, columnHost } from '../src/editor/locations/generators/cavern/carved/rockHosts.js';
import { RUIN_KINDS } from '../src/editor/world/settlements/ruins/ruinForms.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildSettlementMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';

const key = (array, at) => [0, 1, 2].map((axis) => Math.round(array[at * 3 + axis] * 1e4)).join();

/** Edges of a triangle soup that do not have exactly one neighbour running the other way. */
function openEdges({ array }) {
  const edges = new Map();
  for (let at = 0; at < array.length / 3; at += 3) {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const [from, to] = [key(array, at + a), key(array, at + b)], back = `${to}|${from}`;
      if (edges.get(back)) edges.set(back, edges.get(back) - 1);
      else edges.set(`${from}|${to}`, (edges.get(`${from}|${to}`) ?? 0) + 1);
    }
  }
  return [...edges.values()].reduce((sum, left) => sum + left, 0);
}

test('a worn block stays whole: its faces split and move alike along every edge they share', () => {
  const made = () => worn(box(1.4, 0.5, 2.1, { x: 3, y: 1, z: -2 }, 0.4), { seed: 5, amount: 0.1 }), { position, tint } = made().attributes;
  assert.ok(position.count > 36 * 4);
  assert.equal(openEdges(position), 0);
  assert.deepEqual(made().attributes.position.array, position.array, 'and wears the same every time');
  assert.ok(new Set(Array.from(tint.array, (tone) => tone.toFixed(2))).size > 8, 'unevenly coloured');
});

test('a worn face strays a few centimetres at most, meets itself round a column and is dirtier at its foot', () => {
  const flat = new CarvedSkin(cliffHost({ x: 0, y: 0, z: 0 }, 0), { wear: 3 });
  flat.plain([-4, 0], [4, 6], () => 1);
  const [{ geometry: { attributes: { position, tint } } }] = flat.parts(), low = [], high = [], depths = new Set();
  for (let at = 0; at < position.count; at += 1) {
    assert.ok(Math.abs(position.getZ(at)) <= 0.051);
    depths.add(position.getZ(at).toFixed(3));
    (position.getY(at) < 0.3 ? low : position.getY(at) > 2 ? high : []).push(tint.getX(at));
  }
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(depths.size > 20 && mean(low) < mean(high) * 0.9);

  const girth = Math.PI * 6, round = new CarvedSkin(columnHost({ x: 9, y: 0, z: 4 }, 0.3, () => 3), { wear: 3 });
  round.plain([-girth / 2, 0], [girth / 2, 3], () => 1, 12);
  const [{ geometry }] = round.parts(), { array } = geometry.attributes.position, rims = new Map();
  for (let at = 0; at < array.length / 3; at += 1) if (array[at * 3 + 1] === 0) rims.set(key(array, at), (rims.get(key(array, at)) ?? 0) + 1);
  assert.ok([...rims.values()].every((count) => count > 1), 'no seam where its ends meet');
});

test('no two stones of a ruin are alike: their size, their colour and their corners differ', () => {
  for (const kind of RUIN_KINDS) {
    const stone = buildSettlementMeshData(SETTLEMENT_STYLES[0], kind, 0).data.near.find(({ slot }) => slot === 'stone'), tones = new Set();
    const { array, itemSize } = stone.attributes.color;
    for (let at = 0; at < array.length; at += itemSize) tones.add(`${array[at]}`);
    assert.ok(tones.size > 100, `${kind}: ${tones.size} tones`);
  }
});
