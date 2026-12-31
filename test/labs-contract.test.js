import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LabError } from '../src/labs/LabError.js';
import { advanceGroundSampling, createGroundSampling, groundSampler } from '../src/labs/groundGrid.js';
import { castles } from '../src/labs/castles.js';
import { houses } from '../src/labs/houses.js';
import { stones } from '../src/labs/stones.js';
import { SETTLEMENT_STONES, stoneSeed } from '../src/editor/world/settlements/SettlementStones.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

/** Each generator with something it can make, and something it has to refuse. */
const HOUSE = { archetype: 'house', variant: 'cottage', width: 8, depth: 7, height: 5, seed: 7 };
const GENERATORS = [
  { generator: houses, good: [HOUSE], bad: [undefined, { ...HOUSE, archetype: 'tower' }, { ...HOUSE, variant: 'igloo' }] },
  { generator: castles, good: [{ archetype: 'tower', width: 6, depth: 2, height: 9, seed: 7 }, { archetype: 'gatehouse', width: 10, depth: 3, height: 7, seed: 7, openDoorId: 'door-1' }], bad: [undefined, HOUSE, { archetype: 'igloo' }] },
  { generator: stones, good: [{ archetype: 'boulder', seed: 7 }, { archetype: 'shard', seed: 4294967295 }], bad: [undefined, { archetype: 'cheese', seed: 1 }, { archetype: 'boulder', seed: 'x' }] },
];

/** Masks that only some levels need (contract.d.ts, `LabPart`). */
const MASKS = new Set(['houseRelief']);

const LAB_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](?:@drusniel\/|procedural-texture-lab)/;
/** Files whose only purpose is to be a lab's worker. */
const WORKER_ENTRIES = new Set(['src/editor/people/made/npcBody.worker.js']);

test('only src/labs/ and the worker entries import a lab', () => {
  const files = globSync('src/**/*.{js,mjs,ts,tsx,jsx}', { cwd: root }).map((file) => file.replaceAll('\\', '/'));
  const outside = files.filter((file) => !file.startsWith('src/labs/') && !WORKER_ENTRIES.has(file) && LAB_IMPORT.test(read(file)));
  assert.deepEqual(outside, [], 'go through an adapter in src/labs/');
  for (const file of WORKER_ENTRIES) assert.match(read(file), LAB_IMPORT, `${file} is no longer an exception`);
  assert.ok(!files.some((file) => /^src\/labs\/index\./.test(file)), 'a barrel would pull every lab into whatever imports one');
});

for (const { generator, good, bad } of GENERATORS) {
  test(`${generator.id}: the same input gives the same mesh, measured as the contract says`, () => {
    assert.ok(generator.generatorVersion);
    assert.deepEqual(Object.keys(generator.tiers), ['near', 'middle', 'far']);
    for (const input of good) {
      const make = () => generator.generate(generator.normalize(structuredClone(input)), { levels: ['near', 'middle', 'far'] });
      const meshes = make();
      assert.deepEqual(make(), meshes);
      assert.deepEqual(meshes.length, new Set(Object.values(generator.tiers)).size);
      const layoutOf = ({ slot, attributes }) => `${slot} ${Object.entries(attributes).filter(([name]) => !MASKS.has(name)).map(([name, { itemSize }]) => `${name}:${itemSize}`)}`;
      const layouts = new Set(meshes[0].parts.map(layoutOf));
      for (const { parts, bounds, triangles, bytes } of meshes) {
        assert.ok(parts.length > 0 && parts.every((part) => layouts.has(layoutOf(part))), 'one layout at every level');
        let corners = 0;
        const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
        for (const { attributes, index } of parts) {
          const vertices = attributes.position.array.length / 3;
          for (const { array, itemSize } of Object.values(attributes)) assert.equal(array.length / itemSize, vertices);
          assert.ok(index === null || index.every((vertex) => vertex < vertices));
          corners += index?.length ?? vertices;
          attributes.position.array.forEach((value, at) => { min[at % 3] = Math.min(min[at % 3], value); max[at % 3] = Math.max(max[at % 3], value); });
        }
        assert.equal(triangles, corners / 3);
        assert.deepEqual(bounds, { min, max });
        assert.ok(bytes > 0);
      }
    }
  });

  test(`${generator.id}: bad input is a LabError`, () => {
    for (const input of bad) {
      assert.throws(() => generator.normalize(input), (error) => error instanceof LabError && error.code === 'invalid_recipe' && error.lab === generator.id);
    }
  });
}

/** The 23 stones of the towns as they are drawn today, to a tenth of a millimetre of their unit size. */
const TOWN_STONES = {
  guardStone: ['bccd81bb121e', '241659ec6537', '0a35014edef8'],
  quarryBlock: ['8d55ea7e6c20', '6663fd4d231a', '06456a65224c'],
  boulder: ['4e91b000398c', 'eaea5dcc02ab', 'acb810a8e24b', 'ab912a9a6db6'],
  fieldstone: ['4e9bb208ad1b', '3cf3d2768066', '9a80dc09ba48'],
  outcrop: ['80db7386c42d', '46b7e04095a9', 'a07ee6c9b283', 'c714a084f409'],
  crag: ['ec80c79ee109', '4cc5b3024c0d', '3790d31fe616'],
  spur: ['96f469f5299f', '3aaa3973bc8c', 'f14efa88d1c1'],
};

test('a new version of the stone library changes no stone of the towns unnoticed', () => {
  const fingerprint = (archetype, seed) => {
    const [{ parts: [{ attributes, index }] }] = stones.generate(stones.normalize({ archetype, seed }));
    const hash = createHash('sha256');
    for (const { array } of Object.values(attributes)) hash.update(Int32Array.from(array, (value) => Math.round(value * 1e4)));
    return hash.update(Uint32Array.from(index)).digest('hex').slice(0, 12);
  };
  assert.deepEqual(Object.fromEntries(Object.entries(SETTLEMENT_STONES).map(([kind, { archetype, variants }]) =>
    [kind, Array.from({ length: variants }, (_, variant) => fingerprint(archetype, stoneSeed(kind, variant)))])), TOWN_STONES);
});

test('ground is sampled a little at a time and read back between its samples', () => {
  const hill = (x, z) => (x > 9.5 ? null : { height: x * 0.5 - z, normal: [0, 1, 0] });
  const sampling = createGroundSampling({ minX: 0, maxX: 10, minZ: -4, maxZ: 4 }, 1);
  assert.equal(sampling.grid.heights.length, 11 * 9);
  let time = 0, calls = 1;
  while (!advanceGroundSampling(sampling, hill, { now: () => (time += 0.25) })) calls += 1;
  assert.ok(calls > 20, 'it stops when the share of the frame is spent');
  const at = groundSampler(structuredClone(sampling.grid)), { height, normal } = at(3.25, 1.5);
  assert.ok(Math.abs(height - (3.25 * 0.5 - 1.5)) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-6 && normal[0] < 0 && normal[2] > 0);
  assert.ok(Math.abs(at(9, 4).height - 0.5) < 1e-6, 'its last row and column are part of it');
  assert.equal(at(9.8, 0), null, 'no ground');
  assert.equal(at(-0.1, 0), null, 'outside');
  assert.throws(() => createGroundSampling({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, 0), RangeError);
});
