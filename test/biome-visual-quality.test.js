import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { resolveWalkingView } from '../src/config/WalkingViewConfig.js';
import { resolveRenderEnhancements } from '../src/config/RenderEnhancements.js';
import { configureBiomeStyle, middleAirGain } from '../src/config/BiomeStyle.js';
import { growForestColonies } from '../src/editor/stylized/forest/ForestColonies.js';

const read = path => load(readFileSync(new URL('../' + path + '.yaml', import.meta.url), 'utf8'));
const flags = ['naturalTracks', 'regionalAir', 'shrubGroups', 'stillBanks', 'stillRim', 'forestColonies', 'branchSnow'];

test('biome defaults and comparison controls resolve from production YAML', () => {
  for (const on of [true, false]) {
    const query = on ? '' : '?walkingFocus=0&' + flags.map(key => key + '=0').join('&');
    const surface = read('editor.config').stylizedSurface;
    surface.enhancements = resolveRenderEnhancements(read('config/render-enhancements'), query);
    configureBiomeStyle(surface);
    for (const flag of flags) assert.equal(surface.enhancements[flag], on, flag);
    assert.equal(surface.path.naturalTrail.width, on ? 0.02 : 0.038);
    assert.equal(resolveWalkingView(read('config/walking-view'), query).softBackground.taps, on ? 12 : 20);
    assert.equal(middleAirGain(surface.sky.sunHaze.middle, { tropical: 1 }), on ? 0.12 : 0);
    surface.biomeStyle.colonies.attempts = 1.5;
    assert.throws(() => configureBiomeStyle(surface), /attempts/);
  }
});

const settings = read('editor.config').stylizedSurface.biomeStyle.colonies;

function grow(overrides = {}, limits = {}) {
  const plants = [{ stableId: 'a', x: -40, z: -24, tileId: 6, index: 5, prototypeIndex: 0, radius: 0.34 }];
  const options = {
    chunkX: -1, chunkZ: 0, chunkSize: 32, tileSize: 2, perChunk: 400,
    tileAt: () => 6, heightAt: () => 1, radiusForScale: scale => scale * 0.34,
    minScale: 0.9, maxScale: 1.42, candidateEvaluator: child => ({ scale: child.scale }), ...overrides,
  };
  const generator = growForestColonies(plants, options, [{ character: 'forest', motion: 'fern-frond' }],
    [[{ geometry: { index: { count: 300 } } }]], { ...settings, ...limits }, 73);
  let step = generator.next();
  while (!step.done) step = generator.next();
  return step.value;
}

test('negative world cells retain deterministic shoot identities, ranges and clearance', () => {
  const plants = grow();
  assert.ok(plants.length > 1);
  assert.deepEqual(plants, grow());
  for (const [i, plant] of plants.entries()) {
    if (!i) continue;
    assert.ok(plant.detailRange >= settings.fullMeters && plant.detailRange <= settings.fadeMeters);
    for (const other of plants.slice(0, i)) {
      assert.ok(Math.hypot(plant.x - other.x, plant.z - other.z) >= plant.radius + other.radius);
    }
  }
});

test('colony growth respects habitat vetoes, biome edges, cell and triangle limits', () => {
  assert.equal(grow({ candidateEvaluator: () => null }).length, 1);
  assert.equal(grow({ tileAt: () => 8 }).length, 1);
  assert.equal(grow({}, { triangles: 1 }).length, 1);
  assert.equal(grow({}, { maxPerCell: 1 }).length, 2);
});
