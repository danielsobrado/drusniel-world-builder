import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { MeshStandardNodeMaterial, Scene, Texture, TextureLoader, Vector3 } from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { resolveMeadowGrassConfig } from '../src/editor/stylized/meadow/meadowGrassConfig.js';
import { createMeadowBandTemplate, createMeadowTemplate } from '../src/editor/stylized/meadow/meadowGrassGeometry.js';
import { createCompactionOutput } from '../src/editor/stylized/meadow/meadowGrassCompaction.js';
import { MEADOW_FORMS } from '../src/editor/stylized/meadow/meadowBotany.js';
import { createMeadowGroundSample } from '../src/editor/stylized/meadow/MeadowGroundSample.js';
import { GrassTuning } from '../src/editor/stylized/GrassTuning.js';
import { MeadowGrassField } from '../src/editor/stylized/meadow/MeadowGrassField.js';
import { MeadowGrassBatches } from '../src/editor/stylized/meadow/MeadowGrassBatches.js';
import { MeadowInteractionMap } from '../src/editor/stylized/meadow/MeadowInteractionMap.js';
import { meadowBloom, seasonalPigment, setMeadowDay } from '../src/editor/stylized/meadow/meadowSeasons.js';
import { evaluateShaderNode as evaluate } from './helpers/evaluateShaderNode.js';

const config = load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
const { grass } = config;
const settings = resolveMeadowGrassConfig(grass.meadow);
const count = 112 ** 2;
const high = createMeadowBandTemplate(settings, 'high', { count, tileSize: 8, detail: 5, lodDetails: [3, 3, 2] });
function population(id, n) {
  const output = createCompactionOutput(n);
  output.count = n;
  for (let i = 0; i < n; i++) {
    output.data[i * 4] = settings.shapeTable[id] + 0.75;
    output.data[i * 4 + 1] = i;
  }
  return output;
}

test('standard habitats cover all forms and reserve marine and glacier tiles', () => {
  const kinds = new Set();
  for (let id = 0; id <= 12; id++) {
    const profile = settings.growth.byTileId[id];
    const active = id !== 0 && id !== 11;
    assert.equal(profile.density > 0, active);
    assert.equal(grass.tileIds.includes(id), active);
    if (active) kinds.add(profile.form.kind);
  }
  assert.deepEqual(kinds, new Set(Object.keys(MEADOW_FORMS)));
  assert.equal(settings.growth.table[254], 0);
});

test('each near section respects the tile budget and shares the original compaction buffers', () => {
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12]) {
    for (const n of [32, 5000, 9000, count]) {
      const tile = population(id, n);
      const section = high.selectSection(tile);
      assert.equal(section, high.selectSection(tile));
      assert.ok(section.index.count / 3 * n <= count * settings.geometry.maxTrianglesPerStem);
      for (const key of ['instanceData', 'instancePosition', 'instanceRotation']) {
        assert.equal(high.getAttribute(key), section.getAttribute(key));
      }
      const vertices = section.getAttribute('position').count;
      assert.ok(section.index.array.every(v => v < vertices));
      assert.equal(section.getAttribute('bladeProfile').count, vertices);
    }
  }
  assert.equal(high.selectSection(population(9, 32)).getAttribute('position').count, 7);
  assert.equal(high.selectSection(population(7, 32)).getAttribute('position').count, 19);
});

function triangles(template, target) {
  const uv = template.getAttribute('uv');
  const profile = template.getAttribute('bladeProfile');
  const vertex = i => [profile.getX(i), target ? profile.getY(i) : uv.getY(i)].join(':');
  const faces = [];
  for (let i = 0; i < template.index.count; i += 3) {
    const triangle = [0, 1, 2].map(j => vertex(template.index.getX(i + j)));
    if (new Set(triangle).size === 3) faces.push(triangle.join('|'));
  }
  return faces.sort();
}

test('adaptive ridges, leaves and pinnae collapse to the exact medium ribbon', () => {
  const medium = createMeadowTemplate({ detail: 3, count: 1, tileSize: 8 });
  for (const id of [1, 3, 4, 5, 6, 7, 8, 9, 12]) {
    for (const n of [32, 7500, 11000]) {
      assert.deepEqual(triangles(high.selectSection(population(id, n)), true), triangles(medium, false));
    }
  }
});

test('mixed pages keep different mesh types separate and retire empty draws on a form change', () => {
  const scene = new Scene();
  const material = new MeshStandardNodeMaterial();
  const batches = new MeadowGrassBatches({ scene, material, templates: { high }, name: 'sections' });
  const tile = id => {
    const output = population(id, 64);
    return { builtBand: 'high', buildId: 1, output, renderX: 0, renderZ: 0, section: high.selectSection(output) };
  };
  const a = tile(8), b = tile(9);
  const commit = () => {
    batches.begin();
    for (const stem of [a, b]) batches.add('high', stem);
    assert.equal(batches.commit().high, 128);
    assert.ok(batches.isPublished(a) && batches.isPublished(b));
  };
  commit();
  assert.equal(scene.children.filter(o => o.visible).length, 2);
  Object.assign(a, tile(9), { buildId: 2 });
  commit();
  assert.equal(scene.children.filter(o => o.visible).length, 1);
  batches.dispose();
  material.dispose();
  assert.equal(scene.children.length, 0);
});

test('bank plants keep grassland pigment, reject flooded soil, and shorten on steep slopes', () => {
  const page = { tiles: new Uint8Array(4).fill(4), heights: new Float32Array(9),
    surfaceMaskPixels: new Uint8Array(16) };
  const sample = createMeadowGroundSample({
    page, descriptor: { originCellX: 0, originCellZ: 0 }, tileSize: 2, chunkSize: 2,
    eligible: new Uint8Array(256).fill(1), growth: settings.growth, shapeTable: settings.shapeTable,
    worldSeed: 11, rocks: [], flatten: 0,
  }, { paths: { sample: () => ({ path: 0 }) } });
  function stems(water) {
    for (let i = 0; i < 16; i += 4) page.surfaceMaskPixels.set([0, 255, water, 255], i);
    const out = [];
    for (let i = 0; i < 64; i++) {
      const stem = {};
      if (sample(0.1 + i * 0.02, -0.5, i, stem)) out.push(stem);
    }
    return out;
  }
  const bank = stems(42);
  assert.ok(bank.some(stem => stem.shape === settings.shapeTable[4] + 1));
  assert.equal(stems(255).length, 0);
  assert.ok(stems(0).every(stem => stem.strength === 1));
  page.heights[1] = 2;
  assert.ok(stems(0).some(stem => stem.strength < 0.75));
});

test('bloom, drying and dormancy replay by game day, with a neutral zero-length calendar', () => {
  const cycle = day => setMeadowDay(new Vector3(), day, 96);
  assert.ok(cycle(0).x > 0.99 && cycle(42).y > 0.99 && cycle(71).z > 0.99);
  assert.ok(cycle(-5).distanceTo(cycle(91)) < 1e-10);
  assert.deepEqual(setMeadowDay(new Vector3(), 12, 0).toArray(), [0, 0, 0]);
  assert.equal(evaluate(meadowBloom(float(0), float(0.1), float(1))), 1);
  const tint = evaluate(seasonalPigment(vec3(1), vec3(0, 1, 0), float(1)));
  assert.ok(tint[0] > tint[1] && tint[1] > tint[2]);
});

test('trampling stays anchored through sub-texel movement and recovers after the body leaves', () => {
  const map = new MeadowInteractionMap({ resolution: 64, worldSize: 8, trailHalfLife: 2, getHeight: () => 0 });
  map.update({ x: 0, y: 0, z: 0 });
  for (let i = 1; i <= 120; i++) map.update({ x: i / 60, z: 0 }, { stamp: false });
  assert.equal(map.center.x, 2);
  assert.ok(map.press[32 * 64 + 16] > 15);
  assert.equal(map.press[32 * 64 + 32], 0);
  map.shiftOrigin(128, -128);
  assert.equal(map.center.x, -126);
  for (let i = 0; i < 200; i++) map.recover(0.1);
  assert.equal(map.peak, 0);
  map.dispose();
});

test('malformed botany and budgets fail at configuration time', () => {
  for (const form of [{ kind: 'grasss' }, { fold: 2 }, { segments: 3.2 }, { wind: -1 }, { recovery: 0 }, { seasons: 1 }]) {
    assert.throws(() => resolveMeadowGrassConfig({ growth: { byTileId: { 4: { form } } } }), /byTileId.4.form/);
  }
  assert.throws(() => resolveMeadowGrassConfig({ geometry: { maxTrianglesPerStem: 1 } }), /maxTrianglesPerStem/);
  assert.throws(() => resolveMeadowGrassConfig({ seasonDays: -1 }), /seasonDays/);
});

test('horizon cards retain the same roots while retiring dense stands out to 180 m', t => {
  t.mock.method(TextureLoader.prototype, 'load', () => new Texture());
  const field = new MeadowGrassField({ scene: new Scene(), terrainView: {}, config, settings, tuning: new GrassTuning(config) });
  t.after(() => field.dispose());
  const { selectBand, templates } = field.cards;
  assert.equal(selectBand(89 ** 2, 130 ** 2), 'cards');
  assert.equal(selectBand(90 ** 2, 130 ** 2), 'horizon');
  assert.equal(selectBand(180 ** 2, 200 ** 2), null);
  const { horizon, cards } = templates;
  assert.ok(horizon.instanceCount < cards.instanceCount);
  for (const key of ['instancePosition', 'instanceRotation']) {
    const sparse = horizon.attributes[key].array;
    assert.deepEqual(sparse, cards.attributes[key].array.subarray(0, sparse.length));
  }
});
