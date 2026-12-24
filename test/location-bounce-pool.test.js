import assert from 'node:assert/strict';
import test from 'node:test';
import { AirReach } from '../src/editor/locations/gen/AirReach.js';
import { BouncePool } from '../src/editor/locations/gen/BouncePool.js';
import { DensityGrid } from '../src/editor/locations/gen/DensityGrid.js';
import { bakeLighting, SHADE_SIZE } from '../src/editor/locations/gen/LightBake.js';
import { createBounceField, gatherBounceLight, gatherBounceLightSteps } from '../src/editor/locations/gen/IndirectBounce.js';
import { finishLocationSteps, runLocationSteps } from '../src/editor/locations/gen/LocationWorkSteps.js';
import { createRng } from '../src/editor/locations/gen/noise.js';

const COUNT = 9000;

/** A hall of pillars with points on nothing in particular: rays of every length, some blocked. */
function hall({ open = false } = {}) {
  const grid = new DensityGrid({ min: { x: -9, y: -6, z: -12 }, max: { x: 9, y: 6, z: 12 }, voxel: 0.5, open });
  const random = createRng(5);
  for (let k = 1; k < grid.nz - 1; k += 1) for (let j = 1; j < grid.ny - 1; j += 1) for (let i = 1; i < grid.nx - 1; i += 1) {
    grid.data[i + j * grid.sy + k * grid.sz] = i % 11 < 2 && k % 13 < 3 ? -1 : 1;
  }
  const positions = new Float32Array(COUNT * 3), normals = new Float32Array(COUNT * 3);
  for (let v = 0; v < COUNT; v += 1) {
    positions.set([random() * 16 - 8, random() * 10 - 5, random() * 22 - 11], v * 3);
    normals[v * 3 + v % 3] = v % 2 ? 1 : -1;
  }
  return { grid, positions, normals, lights: [{ x: 1, y: 1, z: 1, color: [2, 1, 0.7], range: 15 }, { direction: [0.6, 0.8, 0], range: 40, color: [1, 1, 1] }],
    absorption: { rock: [3, 3, 3], ice: [3, 3, 3] }, iceAt: () => 0 };
}

const near = (actual, expected) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 1e-5, `${index}: ${value} ${expected[index]}`));

test('a cell of air knows the distance to the nearest rock', () => {
  const { grid } = hall(), air = finishLocationSteps(AirReach.steps(grid)), at = (i, j, k) => grid.data[i + j * grid.sy + k * grid.sz] < 0;
  for (let k = 0; k < grid.nz; k += 5) for (let j = 0; j < grid.ny; j += 3) for (let i = 0; i < grid.nx; i += 2) {
    let nearest = Infinity;
    for (let c = 0; c < grid.nz; c += 1) for (let b = 0; b < grid.ny; b += 1) for (let a = 0; a < grid.nx; a += 1) {
      if (at(a, b, c)) nearest = Math.min(nearest, Math.max(Math.abs(a - i), Math.abs(b - j), Math.abs(c - k)));
    }
    assert.equal(air.cells[i + j * grid.sy + k * grid.sz], nearest);
  }
});

for (const open of [false, true]) {
  test(`striding through the air lights ${open ? 'an open' : 'a closed'} place as stepping does`, () => {
    const place = hall({ open }), air = finishLocationSteps(AirReach.steps(place.grid));
    const plain = bakeLighting(place), quick = bakeLighting({ ...place, air });
    near(quick.light, plain.light);
    const target = () => ({ positions: place.positions, normals: place.normals, light: plain.light.slice(), dir: plain.dir.slice(), shade: plain.shade, shadeSize: SHADE_SIZE });
    const [a, b] = [target(), target()];
    gatherBounceLight(createBounceField({ ...place, directLight: plain.light }), a);
    gatherBounceLight(createBounceField({ ...place, air, directLight: plain.light }), b);
    assert.notDeepEqual(a.light, plain.light);
    near(b.light, a.light);
  });
}

/** What `locationBounce.worker.js` does, without the thread. */
function workerDouble({ broken = false } = {}) {
  const handlers = new Map(), fields = new Map();
  return {
    terminated: false,
    addEventListener(kind, handler) { handlers.set(kind, handler); },
    postMessage(message) {
      const { id, field, input } = structuredClone(message);
      if (field) return void fields.set(id, { ...field, air: new AirReach(field.grid, field.air.cells) });
      queueMicrotask(() => {
        if (broken) return handlers.get('error')({ message: 'lost' });
        gatherBounceLight(fields.get(id), input);
        handlers.get('message')({ data: input });
      });
    },
    terminate() { this.terminated = true; },
  };
}

test('workers gather what the page would have, and without them the page does it', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const place = hall(), air = finishLocationSteps(AirReach.steps(place.grid)), direct = bakeLighting({ ...place, air });
  const field = createBounceField({ ...place, air, directLight: direct.light });
  const target = () => ({ positions: place.positions, normals: place.normals, light: direct.light.slice(), dir: direct.dir.slice(), shade: direct.shade, shadeSize: SHADE_SIZE });
  const expected = target();
  gatherBounceLight(field, expected);
  for (const options of [{}, { broken: true }]) {
    const workers = [], actual = target();
    const pool = new BouncePool({ size: 2, workerFactory: () => (workers.push(workerDouble(options)), workers.at(-1)) });
    await runLocationSteps(gatherBounceLightSteps(field, { ...actual, pool }), 1000);
    assert.deepEqual(actual.light, expected.light);
    assert.deepEqual(actual.dir, expected.dir);
    pool.dispose();
    assert.ok(workers.length === 2 && workers.every(({ terminated }) => terminated));
  }
});

test('a pool closed in the middle answers at once', async () => {
  const place = hall(), air = finishLocationSteps(AirReach.steps(place.grid)), direct = bakeLighting({ ...place, air });
  const field = createBounceField({ ...place, air, directLight: direct.light });
  const pool = new BouncePool({ size: 1, workerFactory: () => ({ addEventListener() {}, postMessage() {}, terminate() {} }) });
  const waiting = pool.gather(field, { ...place, light: direct.light, dir: direct.dir, shade: direct.shade, shadeSize: SHADE_SIZE });
  pool.dispose();
  assert.equal(await waiting, false);
});
