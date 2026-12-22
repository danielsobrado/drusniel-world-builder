import assert from 'node:assert/strict';
import test from 'node:test';
import { MinimapRaster } from '../src/editor/map/MinimapRaster.js';

const context = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) };

function fixture(size = 32) {
  let shades = 0;
  const store = { generator: {}, revision: 0, baseTerrainRevision: 0 };
  const tiles = [{ color: '#236eab', terrainClass: 'water' }, { color: '#77aa33', terrainClass: 'land' },
    { color: '#a97242', terrainClass: 'land' }];
  const deps = {
    size,
    heightField: { getCellHeight: (x, z) => Math.sin(x * 0.21) * 29 + Math.cos(z * 0.37) * 18
      + store.baseTerrainRevision * 11 + store.revision * 2 },
    tileMap: { tileSize: 2, get: (x, z) => Math.abs(x * 3 + z * 7 + store.revision) % tiles.length,
      getTileDefinition: id => { shades++; return tiles[id]; } },
    objectMap: { revision: 0, queryBounds: () => [] },
    getObjectDefinition: () => undefined,
  };
  const raster = new MinimapRaster(deps);
  // Terrain is deterministic; this fixture does not need a sampling worker.
  deps.heightField.worldStore = store;
  const build = (center, cells) => {
    const job = raster.build(center, cells, context);
    let step;
    do { step = job.next(); } while (!step.done);
    return step.value;
  };
  return { raster, store, deps, build, get shades() { return shades; } };
}

function compareFresh(f, center, cells) {
  const fresh = fixture(f.deps.size);
  fresh.store.revision = f.store.revision;
  fresh.store.baseTerrainRevision = f.store.baseTerrainRevision;
  fresh.deps.tileMap.tileSize = f.deps.tileMap.tileSize;
  const expected = fresh.build(center, cells);
  const actual = f.build(center, cells);
  assert.deepEqual(actual.image.data, expected.image.data);
  fresh.raster.dispose();
}

test('aligned recentering reuses the exact shaded overlap including north-up relief borders', () => {
  const f = fixture();
  f.build({ x: -3, z: 6 }, 48);
  let before = f.shades;
  compareFresh(f, { x: 3, z: -3 }, 48);
  assert.equal(f.shades - before, 32 * 32 - 28 * 26);
  before = f.shades;
  compareFresh(f, { x: -3, z: 6 }, 48);
  assert.equal(f.shades - before, 32 * 32 - 28 * 26);
  before = f.shades;
  compareFresh(f, { x: -3, z: 6 }, 48);
  assert.equal(f.shades - before, 0);
  f.raster.dispose();
});

test('unaligned shifts, zoom, large teleports and terrain revisions fall back to complete shading', () => {
  const f = fixture();
  f.build({ x: 0, z: 0 }, 48);
  for (const [center, cells] of [[{ x: 1, z: 0 }, 48], [{ x: 1, z: 0 }, 64], [{ x: 129, z: -127 }, 64]]) {
    const before = f.shades;
    compareFresh(f, center, cells);
    assert.equal(f.shades - before, 32 * 32);
  }
  for (const key of ['revision', 'baseTerrainRevision']) {
    f.store[key]++;
    const before = f.shades;
    compareFresh(f, { x: 129, z: -127 }, 64);
    assert.equal(f.shades - before, 32 * 32);
  }
  f.raster.dispose();
});

test('a cancelled redraw does not replace the completed overlap cache', () => {
  const f = fixture();
  f.build({ x: 0, z: 0 }, 48);
  const original = f.raster.previousRaster;
  const job = f.raster.build({ x: 3, z: 3 }, 48, context);
  job.next();
  job.return();
  assert.equal(f.raster.previousRaster, original);
  const before = f.shades;
  compareFresh(f, { x: -3, z: 3 }, 48);
  assert.equal(f.shades - before, 32 * 32 - 30 * 30);
  f.raster.dispose();
});
