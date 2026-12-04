import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createSceneSettingsDocument,
  SCENE_SETTINGS_SESSION_KEY,
} from '../src/editor/settings/SceneSettings.js';
import {
  activateSceneSettings,
  SceneSettingsRuntime,
  SCENE_SETTINGS_RELOAD_WORLD_KEY,
  SCENE_SETTINGS_RELOAD_WORLD_SESSION_KEY,
  SCENE_SETTINGS_SOURCE_URL_SESSION_KEY,
} from '../src/editor/settings/SceneSettingsRuntimeBase.js';

function settingsDocument() {
  return createSceneSettingsDocument({ name: 'Test look' });
}

test('quality graph changes hand off the semantic world and source URL intact', async () => {
  const world = { version: 6, terrain: { biomeDefinitions: [{ id: 32 }] }, roadsideDetails: { version: 1, suppressed: ['lantern-v1:aa:1:L'] },
    constructions: { entries: [{ id: 'authored' }] } };
  const runtime = new SceneSettingsRuntime({ controller: { toDocument: () => world },
    biomeAssetPalette: { toDocument: () => settingsDocument().biomeAssets }, godRays: {},
    config: { stylizedSurface: { postProcessing: {}, regionalPlacement: {} } } });
  runtime.sourceUrl = 'https://example.test/maps/world.json';
  let handoff; runtime.activate = async (document, options) => { handoff = { document, options }; };
  await runtime.setRenderEnhancements({ shadowCascades: 2, waterReflections: { enabled: true, planar: true } });
  assert.equal(handoff.document.environment.enhancements.shadowCascades, 2);
  assert.equal(handoff.document.environment.enhancements.waterReflections.planar, true);
  assert.equal(handoff.options.worldDocument, world);
  assert.equal(handoff.options.sourceUrl, runtime.sourceUrl);
});

test('a map import that needs a renderer reload preserves inventory when the map supplies none', async () => {
  const document = settingsDocument();
  const inventory = { currency: { gold: 42 } };
  const runtime = new SceneSettingsRuntime({
    controller: { inventoryStore: { toDocument: () => inventory } },
    biomeAssetPalette: { toDocument: () => document.biomeAssets },
    config: { stylizedSurface: { postProcessing: {}, regionalPlacement: {} } },
  });
  const settings = structuredClone(document);
  settings.environment.enhancements = { shadowCascades: 2 };
  let staged;
  runtime.activate = async (_settings, { worldDocument }) => { staged = worldDocument; };

  const map = { version: 6, visualConfig: { sceneSettings: settings } };
  await runtime.loadEmbeddedMap(map);
  assert.deepEqual(staged.playerState?.inventory, inventory);

  const imported = { currency: { gold: 7 } };
  await runtime.loadEmbeddedMap({ ...map, playerState: { inventory: imported } });
  assert.deepEqual(staged.playerState?.inventory, imported);
});

test('failed session staging removes the temporary world document', async () => {
  const saved = [];
  const deleted = [];
  const session = {
    getItem() { return null; },
    setItem() { throw new Error('quota exceeded'); },
    removeItem() {},
  };
  const locationValue = {
    href: 'https://example.test/editor',
    assign() {},
  };

  await assert.rejects(
    activateSceneSettings(settingsDocument(), {
      locationValue,
      session,
      worldDocument: { version: 6, visualConfig: {} },
      saveBrowserDocument: async (key) => saved.push(key),
      deleteBrowserDocument: async (key) => deleted.push(key),
    }),
    /Unable to stage these settings for reload: quota exceeded/,
  );

  assert.equal(saved.length, 1);
  assert.ok(saved[0].startsWith(`${SCENE_SETTINGS_RELOAD_WORLD_KEY}:`));
  assert.deepEqual(deleted, saved);
});

test('failed partial session staging removes keys written by the attempt', async () => {
  const removed = [];
  let writes = 0;
  const session = {
    getItem() { return null; },
    setItem() {
      writes += 1;
      if (writes === 2) throw new Error('quota exceeded');
    },
    removeItem(key) { removed.push(key); },
  };
  const locationValue = {
    href: 'https://example.test/editor',
    assign() {},
  };

  await assert.rejects(
    activateSceneSettings(settingsDocument(), { locationValue, session }),
    /Unable to stage these settings for reload: quota exceeded/,
  );

  assert.deepEqual(removed, [SCENE_SETTINGS_SESSION_KEY]);
});

test('navigation failure cleans staged session handoff state', async () => {
  const previous = [
    [SCENE_SETTINGS_SESSION_KEY, 'previous settings'],
    [SCENE_SETTINGS_RELOAD_WORLD_SESSION_KEY, 'previous world'],
    [SCENE_SETTINGS_SOURCE_URL_SESSION_KEY, 'https://example.test/previous.json'],
  ];
  const values = new Map(previous);
  const session = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
  const locationValue = {
    href: 'https://example.test/editor',
    assign() { throw new Error('navigation blocked'); },
  };

  await assert.rejects(
    activateSceneSettings(settingsDocument(), { locationValue, session }),
    /Unable to reload with the staged scene settings/,
  );

  assert.deepEqual(values, new Map(previous));
});

test('restored scene-settings world is deleted after successful handoff', async () => {
  const deleted = [];
  const removedSessionKeys = [];
  const loaded = [];
  const document = settingsDocument();
  const worldDocument = { version: 6, visualConfig: {} };
  const runtime = new SceneSettingsRuntime({
    controller: {
      loadDocument: (world, options) => loaded.push({ world, options }),
    },
    biomeAssetPalette: {
      toDocument: () => document.biomeAssets,
      replaceDocument() {},
    },
    godRays: { setSettings() {}, getSettings: () => ({}) },
    config: {
      stylizedSurface: {
        postProcessing: {},
        regionalPlacement: {},
      },
    },
    boot: {
      document,
      sourceUrl: 'https://example.test/look.json',
      pendingWorldKey: SCENE_SETTINGS_RELOAD_WORLD_KEY,
    },
    loadBrowserDocument: async () => worldDocument,
    deleteBrowserDocument: async (key) => deleted.push(key),
    session: { removeItem: (key) => removedSessionKeys.push(key) },
    afterMapLoad: () => { throw new Error('optional UI refresh failed'); },
  });

  const originalError = console.error;
  console.error = () => {};
  try {
    await runtime.applyInitialRuntime();
  } finally {
    console.error = originalError;
  }

  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].world, worldDocument);
  assert.equal(loaded[0].options.loadReason, 'SAVE_RESTORED');
  assert.deepEqual(deleted, [SCENE_SETTINGS_RELOAD_WORLD_KEY]);
  assert.deepEqual(removedSessionKeys, [SCENE_SETTINGS_RELOAD_WORLD_SESSION_KEY]);
  assert.equal(runtime.pendingWorldKey, null);
});

test('scene settings runtime retains the reload callback', () => {
  const document = settingsDocument();
  const callback = () => {};
  const runtime = new SceneSettingsRuntime({
    controller: {},
    biomeAssetPalette: { toDocument: () => document.biomeAssets },
    godRays: { getSettings: () => ({}) },
    config: {
      stylizedSurface: {
        postProcessing: {},
        regionalPlacement: {},
      },
    },
    onSceneReload: callback,
  });

  assert.equal(runtime.onSceneReload, callback);
});
