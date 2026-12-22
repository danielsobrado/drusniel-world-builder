import assert from 'node:assert/strict';
import test from 'node:test';
import { MinimapRaster } from '../src/editor/map/MinimapRaster.js';
import { shadeMinimapPixel } from '../src/editor/map/minimapRelief.js';
import { hexToRgbBytes } from '../src/editor/tileCatalog.js';
import { MinimapPanel } from '../src/editor/ui/panels/MinimapPanel.js';

test('sliced minimap matches exact raster, reuses samples and queries only local objects', () => {
  let heightCalls = 0, tileCalls = 0, queries = 0, revision = 0;
  const height = (x, z) => Math.sin(x * .2) * 10 + z * .3;
  const tile = { color: '#77aa33', terrainClass: 'land' };
  const raster = new MinimapRaster({ size: 32,
    heightField: { getCellHeight: (x, z) => { heightCalls++; return height(x, z); } },
    tileMap: { tileSize: 2, get: () => { tileCalls++; return 4; }, getTileDefinition: () => tile },
    objectMap: { get revision() { return revision; }, queryBounds: bounds => { queries++; assert.ok(bounds.maxX < 100); return []; },
      list: () => assert.fail('global objects scan') }, getObjectDefinition: () => undefined });
  const context = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
  const build = center => {
    const job = raster.build(center, 41, context);
    let turns = 0;
    for (;;) {
      const before = heightCalls + tileCalls, step = job.next();
      assert.ok(heightCalls + tileCalls - before <= 256);
      if (step.done) return step.value;
      assert.ok(++turns < 100);
    }
  };
  const result = build({ x: 0, z: 0 });
  const cell = p => -20 + Math.floor(p * 41 / 32), f = (x, z) => Math.fround(height(x, z));
  const z = r => cell(31 - r); // north-up: the top row is the highest cell z
  for (let row = 0; row < 32; row++) for (let column = 0; column < 32; column++) {
    const rgb = shadeMinimapPixel(hexToRgbBytes(tile.color), { water: false, height: f(cell(column), z(row)),
      neighbours: { left: f(cell(column - 1), z(row)), right: f(cell(column + 1), z(row)),
        up: f(cell(column), z(row - 1)), down: f(cell(column), z(row + 1)) }, spacing: 41 / 32 * 2 });
    assert.deepEqual([...result.image.data.subarray((row * 32 + column) * 4, (row * 32 + column) * 4 + 4)], [...rgb, 255]);
  }
  const before = heightCalls + tileCalls;
  build({ x: 0, z: 0 }); assert.equal(heightCalls + tileCalls, before);
  revision++; build({ x: 1, z: 0 });
  assert.ok(heightCalls + tileCalls - before < before / 2, 'an unaligned shift reuses identical cells without shifting pixels');
  assert.equal(queries, 3); raster.dispose();
});

test('recentering during a redraw keeps the old bitmap coordinates until each replacement publishes', () => {
  const published = [], minimap = Object.assign(Object.create(MinimapPanel.prototype), {
    center: { x: 0, z: 0 }, cells: 256, budget: {},
    canvas: { getContext: () => ({}) }, renderBurgs() {},
    raster: { revision: () => 'world-1', *build(center, cells) { yield; yield; return { center, cells }; },
      publish: result => published.push(result.center) },
  });
  minimap.update(); minimap.advance();
  minimap.recenter({ x: 40, z: -20 });
  assert.equal(minimap.publishedWindow, undefined);
  minimap.advance(); minimap.advance();
  assert.deepEqual(minimap.publishedWindow.center, { x: 0, z: 0 });
  assert.ok(minimap.request, 'the newer request survives publication of the older bitmap');
  minimap.advance(); minimap.advance(); minimap.advance();
  assert.deepEqual(minimap.publishedWindow.center, { x: 40, z: -20 });
  assert.equal(minimap.request, null);
  assert.deepEqual(published, [{ x: 0, z: 0 }, { x: 40, z: -20 }]);
});

test('changing the base terrain revision invalidates retained minimap samples', () => {
  let heightCalls = 0;
  const store = { generator: {}, revision: 0, baseTerrainRevision: 0 };
  const raster = new MinimapRaster({
    size: 8,
    heightField: { getCellHeight: () => { heightCalls++; return store.baseTerrainRevision * 20; } },
    tileMap: { get: () => 4, getTileDefinition: () => ({ color: '#77aa33', terrainClass: 'land' }) },
    objectMap: { revision: 0, queryBounds: () => [] },
    getObjectDefinition: () => undefined,
  });
  // This fixture isolates cache invalidation from the world sampling worker.
  raster.heightField.worldStore = store;
  const context = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
  const build = () => {
    const job = raster.build({ x: 0, z: 0 }, 8, context);
    let step;
    do { step = job.next(); } while (!step.done);
    return step.value;
  };
  build();
  const calls = heightCalls;
  build();
  assert.equal(heightCalls, calls);
  store.baseTerrainRevision++;
  build();
  assert.equal(heightCalls, calls * 2);
  raster.dispose();
});

test('an object placed from a definition added after the first draw appears on the minimap', () => {
  let byKey = new Map(), placed = [];
  const fills = [], context = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {},
    fillRect() { fills.push(this.fillStyle); },
  };
  const objectMap = { revision: 0, queryBounds: () => placed };
  const minimap = Object.assign(Object.create(MinimapPanel.prototype), {
    center: { x: 0, z: 0 }, cells: 32, budget: {}, canvas: { getContext: () => context }, renderBurgs() {},
    tileMap: { get: () => 4, getTileDefinition: () => ({ color: '#77aa33' }) },
    heightField: { getCellHeight: () => 0 }, objectMap, getObjectDefinition: (key) => byKey.get(key),
  });
  const draw = () => { minimap.update(); while (minimap.request) minimap.advance(); };
  draw();
  byKey = new Map([['baked', { color: '#123456', footprint: { width: 1, depth: 1 } }]]);
  placed = [{ definitionKey: 'baked', x: 0, z: 0 }];
  objectMap.revision++;
  draw();
  assert.deepEqual(fills, ['#123456']);
  minimap.dispose();
});
