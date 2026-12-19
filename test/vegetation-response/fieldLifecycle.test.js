import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrainClear } from '../../src/editor/stylized/forest/sunPermission.js';
import yaml from 'js-yaml';
import { GroundContactField } from '../../src/editor/stylized/groundContact/GroundContactField.js';
import { WscSunPermission } from '../../src/editor/stylized/groundContact/wscSunPermission.js';
import { createTerrainUpperBound } from '../../src/editor/stylized/groundContact/wscTerrainUpperBound.js';
import { registerSunCasterSource } from '../../src/editor/stylized/forest/sunCasterFeed.js';
import { foliageLight } from '../../src/editor/stylized/forest/foliageLight.js';
import { configureVegetationResponse, setVegetationResponseOverride } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { WSC_CANOPY_BYTES } from '../../src/editor/stylized/worldSurfaceContext/WscCanopyCompanion.js';

const config = yaml.load(readFileSync('editor.config.yaml', 'utf8')).stylizedSurface;
const enable = id => configureVegetationResponse({ enabled: true, features: { [id]: true } });
const origin = { x: 0, z: 0 };

function flatTerrain() {
  const slots = [-1, 0].flatMap(chunkX => [-1, 0].map(chunkZ => ({
    descriptor: { chunkX, chunkZ, originCellX: chunkX * 64, originCellZ: chunkZ * 64, key: [chunkX, chunkZ].join(':') },
    page: { heights: new Float32Array(65 * 65), tiles: new Uint8Array(64 * 64).fill(6) }, pageRevision: 1,
  })));
  return { slots, worldStore: { chunkSize: 64, tileSize: 2 }, stylizedSurface: { skyView: { dayCount: 0 } } };
}

test('season changes invalidate palette reuse, reserve companion bytes and publish only completed generations', t => {
  const terrainView = flatTerrain();
  configureVegetationResponse();
  const control = new GroundContactField({ terrainView, config });
  const controlBytes = control.uploadBytes;
  control.dispose();
  enable('V01');
  const field = new GroundContactField({ terrainView, config: { ...config, biomeLooks: { canopy: { 6: '#699c3e' } } } });
  t.after(() => { field.dispose(); configureVegetationResponse(); });
  assert.equal(field.sunPermission, null);
  const bytes = [];
  field.update(origin, origin, { canPublish: n => { bytes.push(n); return true; } });
  assert.deepEqual(bytes, [controlBytes + WSC_CANOPY_BYTES]);
  const colour = () => field.canopy.texture.image.data.slice(0, 3);
  const spring = colour();
  assert.ok(spring[1] > spring[0]);
  const version = field.canopy.texture.version;
  terrainView.stylizedSurface.skyView.dayCount = 0.9;
  field.update(origin, origin);
  assert.equal(field.canopy.texture.version, version);
  terrainView.stylizedSurface.skyView.dayCount = config.grass.meadow.seasonDays * 0.44;
  field.update(origin, origin, { canPublish: () => false });
  assert.deepEqual(colour(), spring);
  field.update(origin, origin);
  assert.ok(colour()[0] > spring[0] && colour()[2] < spring[2]);
  terrainView.stylizedSurface.skyView.dayCount = 0;
  field.update(origin, origin);
  assert.deepEqual(colour(), spring);
});

test('sun permission expires on replacement feed, night, margin change and unpublished work', t => {
  enable('V02');
  const sun = foliageLight.sunDirection.value;
  const previous = sun.clone();
  const texture = { image: { data: new Uint8Array(64) } };
  const permission = new WscSunPermission({ texture, terrainView: flatTerrain(), resolution: 4 });
  const window = { generation: 1, step: 1, originX: 0, originZ: -4, heights: new Float64Array(16) };
  const update = (deadline = Infinity) => permission.update(window, deadline);
  const source = ready => ({ id: 'same', revision: () => 1, casters: () => ({ ready, boxes: [] }) });
  let release = registerSunCasterSource(source(true));
  t.after(() => { release(); sun.copy(previous); configureVegetationResponse(); });
  sun.set(0, 1, 0);
  update();
  assert.equal(permission.stats.certified, 16);
  setVegetationResponseOverride({ gaps: { blockerMarginMetres: 3 } });
  update(0);
  assert.equal(permission.stats.certified, 0);
  assert.equal(texture.image.data[3], 0);
  update();
  assert.equal(texture.image.data[3], 255);
  release = registerSunCasterSource(source(false));
  update();
  assert.equal(texture.image.data[3], 0);
  assert.equal(permission.stats.reason, 'casters not ready');
  release = registerSunCasterSource(source(true));
  update();
  assert.equal(texture.image.data[3], 255);
  sun.set(0, -1, 0);
  update();
  assert.equal(texture.image.data[3], 0);
  assert.equal(permission.stats.certified, 0);
});

test('terrain bounds track in-place edits, replaced buffers and unloaded cells', () => {
  const view = flatTerrain();
  const first = createTerrainUpperBound(view);
  assert.equal(first.max, 0);
  const slot = view.slots.at(-1);
  slot.page.heights[0] = 24;
  slot.pageRevision++;
  const edited = createTerrainUpperBound(view, first);
  assert.equal(edited.max, 24);
  assert.equal(edited.upper(0.5, -0.5, 0.2), 24);
  assert.equal(createTerrainUpperBound(view, edited), edited);
  slot.page.heights = new Float32Array(65 * 65).fill(13);
  const replaced = createTerrainUpperBound(view, edited);
  assert.notEqual(replaced.revision, edited.revision);
  assert.equal(replaced.max, 13);
  slot.loading = true;
  assert.ok(Number.isNaN(createTerrainUpperBound(view, replaced).upper(0.5, -0.5, 0.2)));
});

test('terrain permission covers the whole ray segment, including the first metres and late ridges', () => {
  const seesSun = (x, height) => terrainClear([0, 0, 0], [1, 1, 0], {
    terrainUpper: (centre, z, radius) => Math.abs(centre - x) <= radius ? height : 0,
    maxTerrain: height, stepMetres: 4,
  });
  assert.equal(seesSun(1, 1.5), false);
  assert.equal(seesSun(6.5, 7), false);
  assert.equal(seesSun(7, 3), true);
  assert.equal(seesSun(0, 0), true);
  assert.equal(seesSun(1, Number.NaN), false);
});

test('missing vertices invalidate the terrain proof, gentle continuous slopes remain eligible', () => {
  const view = flatTerrain();
  const slot = view.slots.at(-1);
  slot.page.heights = Float32Array.from(slot.page.heights, (_, i) => (i % 65) * 0.1);
  const bounds = createTerrainUpperBound(view);
  const ray = { terrainUpper: bounds.upper, maxTerrain: bounds.max, stepMetres: 4, clearStart: bounds.clearStart };
  assert.equal(terrainClear([10, 0.5, -12], [1, 1, 0], ray), true);
  assert.equal(terrainClear([10, 0, -12], [1, 1, 0], ray), false);
  slot.page.heights[0] = Number.NaN;
  slot.pageRevision++;
  const invalid = createTerrainUpperBound(view, bounds);
  assert.ok(Number.isNaN(invalid.max));
  slot.page.heights = new Float32Array(20);
  assert.ok(Number.isNaN(createTerrainUpperBound(view, invalid).max));
});
