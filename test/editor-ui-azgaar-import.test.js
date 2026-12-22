import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { createAzgaarBiomeDefinitions } from '../src/editor/AzgaarBiomeCatalog.js';
import { promptAzgaarImportOptions } from '../src/editor/import/promptAzgaarImportOptions.js';
import { TILE_CATALOG } from '../src/editor/tileCatalog.js';

register('./fixtures/css-loader.mjs', import.meta.url);
const { EditorUi } = await import('../src/editor/EditorUi.js');

test('the imported terrain palette keeps keyboard shortcuts while showing map labels', () => {
  const ui = Object.create(EditorUi.prototype);
  ui.baseTileCatalog = TILE_CATALOG;
  ui.palette = {};
  ui.biomeAssets = { setTiles() {} };
  const biomes = createAzgaarBiomeDefinitions({ name: ['Ocean'] }, [42]);
  ui.syncImportedBiomeTiles({ world: { baseTerrain: { biomes } } });
  assert.equal(ui.tileCatalog[0].label, 'Ocean');
  assert.equal(ui.tileCatalog[0].shortcut, '1');
  assert.equal(ui.tileCatalog.at(-1).id, 32);
  assert.equal(ui.tileCatalog.at(-1).shortcut, '');
});

test('accepting the suggested import width preserves sub-kilometre scale', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = { prompt: (_message, suggestion) => suggestion };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else delete globalThis.window;
  });
  const result = promptAzgaarImportOptions({
    atlasWidth: 16, atlasHeight: 8, physicalWidthMeters: 480, physicalHeightMeters: 240,
    standardBiomeCount: 13, customBiomeCount: 0, estimatedRawBytes: 5120,
  });
  assert.equal(result.physicalWidthMeters, 480);
});
