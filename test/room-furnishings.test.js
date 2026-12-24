import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import * as THREE from 'three';
import { interiorPropPack } from '../src/editor/world/settlements/view/interior/RoomProps.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { drawPiece, ROOM_PIECE_TYPES } from '../src/editor/world/settlements/view/interior/RoomFurnitureMesh.js';
import { floorFootprint, planRoom } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { authoredProps } from '../src/editor/world/settlements/authoredProps.generated.js';

/** A unit cube from y 0 to 1, as the furnishings pack stores a piece. */
function cube(size = [1, 1, 1]) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const base = positions.length / 3;
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0];
      p[axis] = sign * 0.5; p[u] = a * 0.5; p[v] = b * 0.5;
      positions.push(p[0] * size[0], (p[1] + 0.5) * size[1], p[2] * size[2]);
      const n = [0, 0, 0]; n[axis] = sign;
      normals.push(...n);
      uvs.push((a + 1) / 2, (b + 1) / 2);
    }
    if (sign > 0) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices), size, shelves: [], slot: 'furnishings' };
}

/** An upright 16-sided drum in the box `size`, as a round piece of the pack. */
function drum(size) {
  const prop = cube(size);
  const positions = [], indices = [];
  for (let side = 0; side < 16; side += 1) {
    const angle = side / 16 * Math.PI * 2;
    const [x, z] = [Math.cos(angle) * size[0] / 2, Math.sin(angle) * size[2] / 2];
    positions.push(x, 0, z, x, size[1], z);
    const next = (side + 1) % 16;
    indices.push(side * 2, next * 2, next * 2 + 1, side * 2, next * 2 + 1, side * 2 + 1);
  }
  const count = positions.length / 3;
  return { ...prop, positions: new Float32Array(positions), normals: new Float32Array(count * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)),
    uvs: new Float32Array(count * 2), indices: new Uint16Array(indices) };
}

const KEYS = ['bed', 'chest-01', 'chest-02', 'table-old', 'table-long', 'bench', 'church-bench', 'bar', 'cauldron', 'candles',
  'lantern', 'wall-candle', 'carpet', 'cushions', 'closet', 'drawer', 'cabinet', 'bookcase-tall', 'bookcase-low',
  'library-shelf', 'book-01', 'book-02', 'book-03', 'book-open', 'scroll', 'vessel-01', 'vessel-02', 'vessel-03',
  'vessel-04', 'brazier', 'torch-stand', 'mirror', 'mug', 'plate', 'chalice', 'bottle', 'bottles', 'potion-01', 'potion-02',
  'coin-pile', 'book-stack'];
const pack = () => ({ props: new Map(KEYS.map((key) => [key, cube(key === 'bed' ? [1.9, 1.05, 3.2] : [1, 1, 1])])) });

function room() {
  const builder = new InteriorBuilder();
  builder.enter({ x: 0, z: 0, yaw: 0 }, [{ at: [0, 1, 0], color: [1, 0.5, 0.2], strength: 1, radius: 1 }]);
  return builder;
}

const batch = (builder, key) => builder.arrays().find(({ materialKey }) => materialKey === key);

test('a furnishing stands in for its share of a piece, the same on every visit', () => {
  let taken = 0;
  const spots = 60;
  for (let index = 0; index < spots; index += 1) {
    const piece = { type: 'bed', x: index * 0.37, z: 1 };
    const once = room(), again = room();
    drawPiece(once, piece, 0, 2.6, pack());
    drawPiece(again, piece, 0, 2.6, pack());
    const furnished = batch(once, 'furnishings');
    assert.deepEqual(furnished?.positions, batch(again, 'furnishings')?.positions);
    if (!furnished) continue;
    taken += 1;
    // Fitted to the plan's bed: 1 m wide, 2 m long, from x to x + 1.
    const xs = [];
    for (let at = 0; at < furnished.positions.length; at += 3) xs.push(furnished.positions[at]);
    assert.ok(Math.abs(Math.min(...xs) - piece.x) < 0.03 && Math.abs(Math.max(...xs) - piece.x - 1.02) < 0.03);
  }
  const share = authoredProps.interior.standIns.bed.share;
  assert.ok(taken > spots * (share - 0.25) && taken < spots * (share + 0.25), `${taken} of ${spots} beds furnished`);
});

test('a carpet is laid only in the homes the wealth rule allows', () => {
  for (const [wealth, expect] of [['poor', false], ['common', false], ['noble', true]]) {
    let laid = 0;
    for (let index = 0; index < 30; index += 1) {
      const builder = room();
      drawPiece(builder, { type: 'rug', x: index * 0.41, z: 2, width: 2, depth: 1.4, fur: false, wealth }, 0, 2.6, pack());
      if (batch(builder, 'furnishings')) laid += 1;
    }
    assert.equal(laid > 0, expect, `${wealth}: ${laid} carpets`);
  }
});

test('a perfectly flat piece still has a height to be scaled by', () => {
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
  sheet.name = 'carpet';
  const { props } = interiorPropPack(new THREE.Group().add(sheet));
  assert.ok(props.get('carpet').size.every((metres) => metres > 0));
});

test('the pieces only furnishings draw have a plain fallback', () => {
  for (const type of ['wardrobe', 'bookcase', 'writing', 'book', 'wares', 'brazier', 'torch']) assert.ok(ROOM_PIECE_TYPES.includes(type), type);
  const builder = room();
  const solid = [0, 0.45, 1, 2, 2.1];
  drawPiece(builder, { type: 'bookcase', x: 0.22, z: 1.5, width: 1, depth: 0.45, height: 2.1, facing: [1, 0], solid }, 0, 2.6, null);
  drawPiece(builder, { type: 'brazier', x: 2, z: 1 }, 0, 2.6, null);
  const arrays = builder.arrays();
  assert.ok(arrays.find(({ materialKey }) => materialKey === 'wood').positions.length > 0);
  assert.ok(!arrays.some(({ materialKey }) => materialKey === 'furnishings'));
});

const shell = { x0: 0, x1: 6, back: 0, inner: 6.5, doorLeft: 2.5, doorRight: 3.5 };
const plans = (kind, wealthTier) => Array.from({ length: 40 }, (_, index) =>
  planRoom({ kind, x: index * 13.7, z: index * 5.3, grammar: { wealthTier } }, shell, 3));

test('homes gain wardrobes, and the wealthy a study in place of a banner', () => {
  const noble = plans('house', 'noble');
  assert.ok(noble.some(({ pieces }) => pieces.some(({ type }) => type === 'wardrobe')));
  const studies = noble.filter(({ pieces }) => pieces.some(({ type }) => type === 'bookcase'));
  assert.ok(studies.length > 0);
  for (const { pieces } of studies) {
    assert.ok(!pieces.some(({ type }) => type === 'banner'), 'the bookcase took the banner\'s wall');
    assert.ok(pieces.some(({ type }) => type === 'writing'));
  }
  assert.ok(!plans('house', 'poor').some(({ pieces }) => pieces.some(({ type }) => type === 'bookcase')));
});

test('added pieces never stand in each other or the room\'s own', () => {
  for (const kind of ['house', 'tavern', 'shop', 'chapel', 'smithy']) {
    for (const { pieces } of plans(kind, 'prosperous')) {
      const solids = pieces.filter(({ solid }) => solid).map(({ solid }) => solid);
      solids.forEach((a, i) => solids.slice(i + 1).forEach((b) => {
        const overlap = Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.02 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 0.02;
        assert.ok(!overlap, `${kind}: ${a} overlaps ${b}`);
      }));
    }
  }
});

test('chapels hold the Book and braziers, smithies a torch, and both burn', () => {
  const chapel = planRoom({ kind: 'chapel', x: 3, z: 4 }, shell, 3.4);
  assert.ok(chapel.pieces.some(({ type }) => type === 'book'));
  assert.equal(chapel.pieces.filter(({ type }) => type === 'brazier').length, 2);
  assert.ok(chapel.lights.filter(({ color }) => color && color[2] < 0.3).length >= 2, 'the braziers light the chapel');
  const torches = plans('smithy', 'common').filter(({ pieces }) => pieces.some(({ type }) => type === 'torch'));
  assert.ok(torches.length > 0);
});

test('MegaKit clutter: a place laid at tables, goods on a shop counter, a cup on the altar', () => {
  let laid = 0;
  for (let index = 0; index < 40; index += 1) {
    const builder = room();
    drawPiece(builder, { type: 'tableware', x: index * 0.53, z: 0.4, y: 0.78 }, 0, 2.6, pack());
    const furnished = batch(builder, 'furnishings');
    if (!furnished) continue;
    laid += 1;
    // Laid on the table's top, never through it.
    for (let at = 1; at < furnished.positions.length; at += 3) assert.ok(furnished.positions[at] >= 0.78 - 1e-4);
  }
  assert.ok(laid > 12 && laid < 36, `${laid} of 40 tables laid from the pack`);
  const goods = new Set(authoredProps.interior.pieces.shopWares);
  assert.ok(goods.has('potion-01') && !goods.has('coin-pile') && !authoredProps.interior.pieces.wares.includes('potion-01'),
    'potions are a shop\'s, not a tavern bar\'s, and no heap of coin lies on a counter');
  const altar = room(), bare = room();
  drawPiece(altar, { type: 'book', x: 0, z: 0, y: 1 }, 0, 2.6, pack());
  const withoutCup = { props: new Map([...pack().props].filter(([key]) => key !== 'chalice')) };
  drawPiece(bare, { type: 'book', x: 0, z: 0, y: 1 }, 0, 2.6, withoutCup);
  assert.ok(batch(altar, 'furnishings').positions.length > batch(bare, 'furnishings').positions.length, 'the chalice beside the Book');
});

test('MegaKit floor pieces stand inside the plan\'s own solid or loose floor, for their share', () => {
  // Sizes as the pack bakes them (interior-furnishings.json).
  const sizes = { cask: [0.606, 0.78, 0.606], anvil: [0.545, 0.28, 0.202], stool: [0.371, 0.46, 0.371], bucket: [0.356, 0.24, 0.312] };
  // Casks, stools and buckets are round, turned by spot; the anvil is a box, turned end for end.
  const floorPack = () => ({ props: new Map(Object.entries(sizes).map(([key, size]) => [key, key === 'anvil' ? cube(size) : drum(size)])) });
  const pieceAt = {
    cask: (x) => ({ type: 'cask', x, z: 1, solid: [x - 0.3, x + 0.3, 0.7, 1.3, 0.8] }),
    anvil: (x) => ({ type: 'anvil', x, z: 1, solid: [x - 0.3, x + 0.3, 0.8, 1.2, 0.7] }),
    stool: (x) => ({ type: 'stool', x, z: 1 }),
    bucket: (x) => ({ type: 'bucket', x, z: 1 }),
  };
  for (const [type, at] of Object.entries(pieceAt)) {
    let taken = 0;
    const spots = 80;
    for (let index = 0; index < spots; index += 1) {
      const piece = at(index * 0.41);
      const builder = room();
      drawPiece(builder, piece, 0, 2.6, floorPack());
      const furnished = batch(builder, 'furnishings');
      if (!furnished) continue;
      taken += 1;
      const [x0, x1, z0, z1] = floorFootprint(piece);
      const height = piece.solid?.[4] ?? 0.5;
      for (let i = 0; i < furnished.positions.length; i += 3) {
        // The room's z is mirrored into the world's (InteriorBuilder.enter).
        const [x, y, z] = [furnished.positions[i], furnished.positions[i + 1], -furnished.positions[i + 2]];
        assert.ok(x >= x0 - 0.01 && x <= x1 + 0.01 && z >= z0 - 0.01 && z <= z1 + 0.01 && y <= height + 0.01,
          `${type} at ${piece.x} leaves its floor: ${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)}`);
      }
    }
    const share = authoredProps.interior.standIns[type].share;
    assert.ok(Math.abs(taken / spots - share) < 0.2, `${type} took ${taken} of ${spots}, its share is ${share}`);
  }
});

test('the generated settings are in step with config/authored-props.yaml', () => {
  execFileSync(process.execPath, ['scripts/sync-authored-props.mjs', '--check'], { stdio: 'pipe' });
});

test('the authored door stands open in its share of doorways, in its own graded slot', async () => {
  const { addDoorway, houseShell } = await import('../src/editor/world/settlements/view/SettlementInteriorGeometry.js');
  const { buildingDoor } = await import('../src/editor/world/settlements/SettlementBuildingCatalog.js');
  const doorPack = { props: new Map([['door', cube([1.55, 2, 0.12])]]) };
  let authored = 0;
  const count = 40;
  for (let index = 0; index < count; index += 1) {
    const building = { kind: 'house', variant: 0, door: buildingDoor('granite-slate', 'house', 0), x: index * 9.1, z: index * 3.7, yaw: 0, pad: 0 };
    const shell = houseShell(building);
    if (!shell) continue;
    const builder = new InteriorBuilder();
    addDoorway(builder, building, shell, false, doorPack);
    const keys = builder.arrays().map(({ materialKey }) => materialKey);
    if (keys.includes('exteriorFurnishings')) authored += 1;
    assert.ok(keys.includes('exteriorWood'), 'the frame stays the town\'s timber');
  }
  const { share } = authoredProps.interior.door;
  assert.ok(authored > count * (share - 0.3) && authored < count * (share + 0.3), `${authored} of ${count}`);
});
