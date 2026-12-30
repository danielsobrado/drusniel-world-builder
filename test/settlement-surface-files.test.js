import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { Texture } from 'three';
import sharp from 'sharp';

import { SETTLEMENT_SURFACE_SETS, surfaceSetFiles } from '../src/editor/world/settlements/surfaces/SettlementDressing.js';
import { SettlementSurfaceBaker } from '../src/editor/world/settlements/surfaces/SettlementSurfaceBaker.js';
import {
  SURFACE_ENCODING, SURFACE_FILES_DIRECTORY, SURFACE_MANIFEST, bakedSets, lockedCommit, sha256, surfaceSetBakeRecipe, surfaceSetKey,
} from '../scripts/lib/settlement-surface-key.mjs';
import { halved, pictureRows } from '../scripts/lib/settlement-surface-pixels.mjs';

const AGAIN = 'run npm run bake:settlement-surfaces';
const MOST_BYTES = 6e6;
/** Until the first bake there is nothing to compare: docs/queue, "Town surfaces as files". */
const waiting = existsSync(SURFACE_MANIFEST) ? false : 'the surfaces are not baked yet';
const manifest = waiting ? {} : JSON.parse(readFileSync(SURFACE_MANIFEST, 'utf8'));
const fileOf = (name, map) => `${SURFACE_FILES_DIRECTORY}/${surfaceSetFiles(name)[map]}`;

test('the files are made from the recipe that the game bakes', async () => {
  for (const [name, set] of bakedSets()) {
    let asked = null;
    const baker = { async bake(recipe, { size }) { asked = { recipe, size }; return { color: new Texture(), normal: new Texture(), arm: new Texture() }; } };
    await new SettlementSurfaceBaker({ backend: {} }, { baker }).bake(name, set);
    assert.deepEqual(surfaceSetBakeRecipe(set), asked.recipe, name);
    assert.equal(set.size, asked.size, name);
    assert.equal(asked.recipe.tileMetres, set.tileMetres, `${name} is laid at the size it is baked for`);
  }
});

test('a key changes with the look, the size and the library, and with nothing else', () => {
  const set = SETTLEMENT_SURFACE_SETS['roof-shingle'], library = 'a'.repeat(40), key = surfaceSetKey(set, library);
  assert.equal(surfaceSetKey({ ...set, repeat: 9 }, library), key, 'the repeat belongs to the material');
  assert.notEqual(surfaceSetKey({ ...set, weather: { ...set.weather, exposure: set.weather.exposure + 0.1 } }, library), key);
  assert.notEqual(surfaceSetKey({ ...set, shape: { unitVariation: 0.5 } }, library), key);
  assert.notEqual(surfaceSetKey({ ...set, size: 512 }, library), key);
  assert.notEqual(surfaceSetKey(set, 'b'.repeat(40)), key);
  assert.equal(new Set(bakedSets().map(([, entry]) => surfaceSetKey(entry, library))).size, bakedSets().length);
  assert.match(lockedCommit('procedural-texture-lab'), /^[0-9a-f]{40}$/u);
  assert.throws(() => lockedCommit('nothing', { packages: {} }), /names no commit/);
});

test('the row a target has at v = 0 is the last of its picture, and halving keeps to the tile', () => {
  const size = 4, rgba = Uint8Array.from({ length: size * size * 4 }, (_, at) => (at % 4 === 3 ? 7 : Math.floor(at / 4 / size) * 60 + at % 4));
  const rows = pictureRows(rgba, size);
  assert.deepEqual([...rows.subarray(0, 3)], [180, 181, 182]);
  assert.deepEqual([...rows.subarray(-3)], [0, 1, 2]);
  assert.deepEqual([...halved(rows, size).subarray(0, 3)], [150, 151, 152]);
});

test('every baked set has its files, and none is stale', { skip: waiting }, () => {
  assert.deepEqual(Object.keys(manifest), bakedSets().map(([name]) => name), AGAIN);
  let bytes = 0;
  for (const [name, set] of bakedSets()) {
    assert.equal(manifest[name].key, surfaceSetKey(set), `${name} has changed: ${AGAIN}`);
    for (const map of Object.keys(SURFACE_ENCODING)) {
      assert.equal(sha256(readFileSync(fileOf(name, map))), manifest[name].files[map], `${name} ${map} is not the baked file: ${AGAIN}`);
      bytes += statSync(fileOf(name, map)).size;
    }
  }
  assert.ok(bytes < MOST_BYTES, `${bytes} bytes`);
});

test('the pictures have the sizes of the photographed sets, and a tinted one no hue', { skip: waiting }, async () => {
  for (const [name, set] of bakedSets()) for (const [map, { halved: small }] of Object.entries(SURFACE_ENCODING)) {
    const picture = sharp(fileOf(name, map)), { width, height, channels } = await picture.metadata(), side = small ? set.size / 2 : set.size;
    assert.deepEqual([width, height, channels], [side, side, 3], `${name} ${map}`);
    // `fade: 1` is what makes a set neutral (tintable in SettlementDressing).
    if (map !== 'color' || set.weather?.fade !== 1) continue;
    const means = (await picture.stats()).channels.map(({ mean }) => mean);
    assert.ok(Math.max(...means) - Math.min(...means) < 3, `${name} has a hue of its own: ${means}`);
  }
});
