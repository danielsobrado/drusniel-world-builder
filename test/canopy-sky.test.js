import assert from 'node:assert/strict';
import test from 'node:test';
import { canopySky } from '../src/editor/stylized/forest/CanopySky.js';

function reference(grid, n, extinction) {
  const rays = [[0, 1, 0], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]];
  const result = new Float32Array(grid.length);
  let at = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let sky = 0;
    for (const ray of rays) {
      let depth = 0;
      for (let step = 1; step < n * 2; step++) {
        const sx = Math.floor(x + 0.5 + ray[0] * step), sy = Math.floor(y + 0.5 + ray[1] * step), sz = Math.floor(z + 0.5 + ray[2] * step);
        if (sx < 0 || sx >= n || sy >= n || sz < 0 || sz >= n) break;
        depth += Math.min(1, grid[sx + n * (sy + n * sz)]);
      }
      sky += Math.exp(-depth * extinction);
    }
    result[at++] = sky / rays.length;
  }
  return result;
}

test('cached canopy rays match the original bake across sizes, changed densities and cache reuse', () => {
  for (const n of [4, 13, 16, 32, 16]) {
    for (const extinction of [0, 0.65, 4]) {
      const grid = Float32Array.from({ length: n ** 3 }, (_, i) => (i * 37 + extinction) % 117 / 100);
      const expected = reference(grid, n, extinction);
      assert.deepEqual(canopySky(grid, n, extinction), expected);
    }
  }
});
