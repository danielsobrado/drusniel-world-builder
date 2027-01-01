import assert from 'node:assert/strict';
import test from 'node:test';
import { boxCorners, cutBlock, STONE_FACES } from '../src/editor/craft/CutStone.js';
import { BridgeMeshBuilder } from '../src/editor/stylized/path/bridgeMeshBuilder.js';
import { GrownMesh } from '../src/editor/world/settlements/grown/GrownMesh.js';
import { withoutTongues } from '../src/editor/locations/gen/masonryDressingClip.js';
import { cutStone } from '../src/editor/locations/gen/cutStone.js';
import { coursedWall, hewnBeam, quadStone, stoneBlock } from '../src/editor/locations/gen/propKit.js';

const AT = { x: 3, y: 1, z: -2 };
const block = (seed, size = [0.7, 0.3, 0.38]) => stoneBlock(...size, AT, { yaw: 0.4, seed });
const edges = ({ attributes: { position } }) => {
  const seen = new Map(), key = (index) => [position.getX(index), position.getY(index), position.getZ(index)].map((value) => value.toFixed(4)).join();
  for (let index = 0; index < position.count; index += 3) {
    for (const [from, to] of [[0, 1], [1, 2], [2, 0]]) {
      const way = `${key(index + from)}|${key(index + to)}`;
      seen.set(way, (seen.get(way) ?? 0) + 1);
    }
  }
  return seen;
};

test('a stone is cut by its seed, costs no more than a block, stays closed and never leaves its place', () => {
  const shapes = new Set();
  for (let seed = 1; seed <= 60; seed += 1) {
    const plain = block(seed), cut = cutStone(block(seed), 'masonry');
    assert.deepEqual([...cut.attributes.position.array], [...cutStone(block(seed), 'masonry').attributes.position.array]);
    assert.equal(cut.attributes.position.count, plain.attributes.position.count);
    for (const way of edges(cut).keys()) assert.ok(edges(cut).has(way.split('|').reverse().join('|')), `seed ${seed}: an open edge`);
    plain.computeBoundingBox();
    cut.computeBoundingBox();
    assert.ok(plain.boundingBox.expandByScalar(0.002).containsBox(cut.boundingBox), `seed ${seed} leaves its place`);
    shapes.add(cut.attributes.position.array.slice(0, 9).join());
  }
  assert.equal(shapes.size, 60);
});

test('long stones wander along their edges, and only cut stone is cut', () => {
  const beam = () => hewnBeam(AT, { x: 6, y: 1, z: -2 }, 0.5, 0.2, { seed: 5 }), cut = cutStone(beam(), 'masonry');
  assert.ok(cut.attributes.position.count > beam().attributes.position.count);
  for (const way of edges(cut).keys()) assert.ok(edges(cut).has(way.split('|').reverse().join('|')), 'an open edge');
  for (const material of ['iron', 'timber', 'glow']) { const plain = beam(); assert.equal(cutStone(plain, material) === plain, true); }
  const exact = stoneBlock(1, 1, 1, AT, { irregular: 0 });
  assert.equal(cutStone(exact, 'masonry') === exact, true);
});

test('a stone of a laid wall faces outwards and is cut like any other', () => {
  const geometry = quadStone([[-0.5, -0.2], [0.5, -0.22], [0.52, 0.2], [-0.5, 0.18]], 0.4, AT), cut = cutStone(geometry, 'masonry');
  for (const { attributes: { position } } of [geometry, cut]) {
    let volume = 0;
    for (let index = 0; index < position.count; index += 3) {
      const [a, b, c] = [0, 1, 2].map((step) => [position.getX(index + step) - AT.x, position.getY(index + step) - AT.y, position.getZ(index + step) - AT.z]);
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    assert.ok(volume > 0.1 && volume < 0.17, `${volume}`);
  }
});

/** The volume an indexed mesh encloses; negative when its faces look inwards. */
function enclosed(positions, indices) {
  const at = (index) => positions.slice(index * 3, index * 3 + 3);
  let volume = 0;
  for (let index = 0; index < indices.length; index += 3) {
    const [a, b, c] = [at(indices[index]), at(indices[index + 1]), at(indices[index + 2])];
    volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return volume / 6;
}

test('Bridge and grown stones face outwards and lose only a little of their block', () => {
  const bridge = { startX: 3, startZ: 2, dirX: 0.6, dirZ: 0.8, perpX: -0.8, perpZ: 0.6 };
  const laid = (cut) => {
    const builder = new BridgeMeshBuilder();
    builder.addBeamSegment(bridge, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, [1, 1, 1], cut);
    return enclosed(builder.positions, builder.groups[0]);
  };
  const grown = (kind) => {
    const mesh = new GrownMesh({ seed: 3, fine: true });
    mesh[kind]([2, 1, 0], [0.5, 0.4, 0.9], 0.7, [1, 1, 1]);
    return enclosed(mesh.slot.positions, mesh.slot.indices);
  };
  for (const [stone, block] of [[laid(true), laid(false)], [grown('stone'), grown('box')]]) {
    assert.ok(stone > block * 0.7 && stone < block, `${stone} of ${block}`);
  }
});

test('the broad faces of a stone are shaded flat, looking outwards', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const { points, normals } = cutBlock(boxCorners(-0.4, 0.4, -0.15, 0.15, -0.2, 0.2), seed);
    for (const face of STONE_FACES.slice(0, 6)) {
      const [first, ...others] = face.map((point) => normals[point]);
      for (const other of others) assert.deepEqual(other, first);
      assert.ok(face.every((point) => points[point].reduce((sum, value, axis) => sum + value * first[axis], 0) > 0.1), `seed ${seed}`);
    }
  }
});

test('a wall stone keeps its notches but not the slivers in the joints of a dressed opening', () => {
  const ring = [[-1, -0.5], [1, -0.5], [1, 0], [1.2, 0], [1.2, 0.006], [1, 0.006], [1, 0.5], [-1, 0.5]];
  assert.deepEqual(withoutTongues(ring), [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]]);
  const notched = [[-1, -0.5], [1, -0.5], [1, 0], [0.5, 0], [0.5, 0.5], [-1, 0.5]];
  assert.deepEqual(withoutTongues(notched), notched);
});

test('the base stones of a wall lean with it but stand upright against each other', () => {
  const [stone] = coursedWall({ x: 0, y: 0, z: 0 }, { x: 0.5, y: 0, z: 0 }, 0.4, 0.4, { irregular: 0 }), { position } = stone.attributes;
  const reach = (axis, high) => Math.max(...Array.from({ length: position.count }, (_, i) => i)
    .filter((i) => (position.getY(i) > 0.2) === high).map((i) => position.getComponent(i, axis)));
  assert.ok(Math.abs(reach(0, true) - reach(0, false)) < 1e-6 && reach(2, true) < reach(2, false) - 0.02);
});
