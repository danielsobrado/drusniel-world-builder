import assert from 'node:assert/strict';
import test from 'node:test';
import { collectTreeBases, sampleMicrohabitat } from '../src/editor/stylized/MicrohabitatField.js';
import { ForestHabitatField } from '../src/editor/stylized/forest/ForestHabitatField.js';

// editor.config.yaml map: chunkSize 32 tiles x tileSize 2 m.
const CHUNK_METERS = 64;
const MAX_TREE_SCALE = 2;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Trees per chunk, world space; chunk z runs along -z (StableScatterManifest). */
function treesFor(chunkX, chunkZ) {
  const random = mulberry((chunkX * 73856093) ^ (chunkZ * 19349663));
  return Array.from({ length: 40 }, () => ({
    x: (chunkX + random()) * CHUNK_METERS,
    z: -(chunkZ + random()) * CHUNK_METERS,
    scale: 0.6 + random() * (MAX_TREE_SCALE - 0.6),
  }));
}

const neighborhood = (chunkX, chunkZ) => [-1, 0, 1].flatMap((dz) => [-1, 0, 1].map((dx) => treesFor(chunkX + dx, chunkZ + dz)));

test('a border candidate gets the same tree-base cue from either chunk that evaluates it', () => {
  // A tree's root halo must not reach past the one-chunk neighbourhood a manifest reads.
  assert.ok(2.8 * MAX_TREE_SCALE < CHUNK_METERS / 4);
  const fromA = collectTreeBases(neighborhood(0, 0));
  const fromB = collectTreeBases(neighborhood(1, 0));
  const random = mulberry(5);
  let near = 0;
  for (let i = 0; i < 400; i += 1) {
    // Within a halo of 8 m either side of the A|B border at x = 64.
    const x = CHUNK_METERS + (random() - 0.5) * 16;
    const z = -(0.1 + random() * 0.8) * CHUNK_METERS;
    const a = sampleMicrohabitat(x, z, { treeBases: fromA });
    const b = sampleMicrohabitat(x, z, { treeBases: fromB });
    assert.equal(a.treeBase, b.treeBase, `tree-base cue at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    near += a.treeBase > 0;
  }
  assert.ok(near > 20, 'the border band actually sits near trees');
});

test('forest habitat samples do not depend on the order chunks query the field', () => {
  const make = () => new ForestHabitatField({
    seed: 23,
    tileSize: 2,
    tileAt: () => 7,
    heightAt: (x, z) => 10 + Math.sin(x * 0.05) * 6 + Math.cos(z * 0.04) * 4,
  });
  const border = [];
  for (let z = -60; z <= -4; z += 3.7) for (let x = 56; x <= 72; x += 1.9) border.push([x, z]);
  const interiorA = [];
  for (let i = 0; i < 300; i += 1) interiorA.push([(i % 17) * 3.6, -(Math.floor(i / 17) % 17) * 3.6]);
  const interiorB = interiorA.map(([x, z]) => [x + CHUNK_METERS, z]);

  const first = make();
  for (const [x, z] of interiorA) first.sample(x, z);
  const forward = border.map(([x, z]) => first.sample(x, z));
  const second = make();
  for (const [x, z] of interiorB) second.sample(x, z);
  const backward = border.slice().reverse().map(([x, z]) => second.sample(x, z)).reverse();
  assert.deepEqual(backward, forward);
});
