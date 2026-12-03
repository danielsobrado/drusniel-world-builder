import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFarTerrainNormal } from '../src/editor/world/FarTerrainNormal.js';

const reference = {
  writeNormal(job, ring, spoke, index) {
    const spokes = this.angularResolution;
    const offset = index * 3;
    const px = this.pendingPositions[offset], py = job.heights[index], pz = this.pendingPositions[offset + 2];
    const edge = (r, sp) => {
      const i = r * spokes + (sp + spokes) % spokes;
      return [this.pendingPositions[i * 3] - px, job.heights[i] - py, this.pendingPositions[i * 3 + 2] - pz];
    };
    const around = [
      edge(ring, spoke + 1), edge(Math.min(ring + 1, this.radialResolution - 1), spoke),
      edge(ring, spoke - 1), edge(Math.max(ring - 1, 0), spoke),
    ];
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < 4; i += 1) {
      const [ax, ay, az] = around[i], [bx, by, bz] = around[(i + 1) % 4];
      const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;
      const flip = fy < 0 ? -1 : 1;
      nx += fx * flip; ny += fy * flip; nz += fz * flip;
    }
    const length = Math.hypot(nx, ny, nz) || 1;
    this.pendingNormals[offset] = nx / length;
    this.pendingNormals[offset + 1] = ny / length;
    this.pendingNormals[offset + 2] = nz / length;
  }
};

test('far-terrain scratch normals match the original at every ring and seam', () => {
  const rings = 9, spokes = 32, size = rings * spokes;
  const positions = new Float32Array(size * 3), heights = new Float32Array(size);
  const expected = new Float32Array(size * 3), actual = new Float32Array(size * 3);
  const scratch = new Float64Array(12);
  for (let ring = 0; ring < rings; ring++) for (let spoke = 0; spoke < spokes; spoke++) {
    const index = ring * spokes + spoke, angle = spoke * Math.PI * 2 / spokes;
    positions[index * 3] = Math.cos(angle) * (ring + 1) ** 2;
    positions[index * 3 + 2] = Math.sin(angle) * (ring + 1) ** 2;
    heights[index] = Math.sin(index) * ring * 11;
  }
  const context = { ...reference, angularResolution: spokes, radialResolution: rings,
    pendingPositions: positions, pendingNormals: expected };
  for (let ring = 0; ring < rings; ring++) for (let spoke = 0; spoke < spokes; spoke++) {
    const index = ring * spokes + spoke;
    context.writeNormal({ heights }, ring, spoke, index);
    writeFarTerrainNormal(positions, heights, actual, rings, spokes, ring, spoke, index, scratch);
  }
  assert.deepEqual(actual, expected);
});
