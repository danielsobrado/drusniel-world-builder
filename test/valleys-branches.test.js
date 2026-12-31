import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { generateTree } from '@drusniel/procedural-valleys';
import { load } from 'js-yaml';
import { finishBranches } from '../scripts/lib/valleys-branches.mjs';
import { crown } from '../src/config/CrownFinish.generated.js';

const config = load(readFileSync(new URL('../config/valleys-trees.yaml', import.meta.url), 'utf8'));
const options = { ...config.branches, enabled: true };

function verifyRings(mesh) {
  const { indices, positions, normals, uvs } = mesh;
  assert.equal(normals.length, positions.length);
  assert.equal(uvs.length * 3, positions.length * 2);
  assert.ok([positions, normals, uvs].every(values => values.every(Number.isFinite)));
  assert.ok(indices.every(i => i < positions.length / 3));
  let i = 0, refined = 0;
  while (i < indices.length) {
    const start = indices[i], stride = indices[i + 1] - start;
    assert.ok(stride >= 4);
    let end = start;
    do {
      end += stride;
      i += 6 * (stride - 1);
    } while (indices[i] === end);
    if (stride !== options.sides + 1) continue;
    refined++;
    for (let at = start; at <= end; at += stride) {
      const seam = at + stride - 1;
      for (const arr of [positions, normals]) {
        assert.deepEqual(arr.slice(at * 3, at * 3 + 3), arr.slice(seam * 3, seam * 3 + 3));
      }
      assert.ok(uvs[seam * 2] > uvs[at * 2]);
    }
  }
  assert.ok(refined > 0);
}

for (const [species, { shape, trees }] of Object.entries(config.species)) {
  for (const { name, ...recipe } of trees) {
    test(name + ' keeps trunk, seams and triangle budget with both canopy recipes', () => {
      for (const profile of [shape, { ...shape, massing: crown.mass }]) {
        const [level] = generateTree({ species, shape: profile, ...recipe }, [config.level]).levels;
        const { wood, foliage } = level;
        const original = wood.positions.slice();
        assert.equal(finishBranches(level, { enabled: false }, config.maxTriangles), wood);
        const mesh = finishBranches(level, options, config.maxTriangles);
        assert.ok((mesh.indices.length + foliage.indices.length) / 3 <= config.maxTriangles);
        assert.deepEqual(wood.positions, original);
        const stride = wood.indices[1];
        let end = stride;
        while (wood.indices[6 * (stride - 1) * (end / stride)] === end) end += stride;
        const count = (end + stride) * 3;
        assert.deepEqual(mesh.positions.slice(0, count), original.slice(0, count));
        assert.deepEqual(mesh.normals.slice(0, count), wood.normals.slice(0, count));
        verifyRings(mesh);
      }
    });
  }
}

test('rejects an unknown wood layout before writing assets', () => {
  const wood = { indices: [0, 4, 2], positions: new Float32Array(24) };
  assert.throws(() => finishBranches({ wood }, options, config.maxTriangles), /topology/);
});
