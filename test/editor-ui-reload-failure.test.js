import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { installBrowserStorage } from './fixtures/browser-storage.js';
import { createSceneSettingsDocument } from '../src/editor/settings/SceneSettings.js';
import { LoadingTracker } from '../src/editor/ui/LoadingTracker.js';

// CSS has no behavior in these controller tests; keep the real UI methods.
register('./fixtures/css-loader.mjs', import.meta.url);
const { EditorUi } = await import('../src/editor/EditorUi.js');
const { SceneLoading } = await import('../src/editor/ui/panels/SceneLoading.js');
const { SceneSettingsPanel } = await import('../src/editor/ui/panels/SceneSettingsPanel.js');

function createUi() {
  const ui = Object.create(EditorUi.prototype);
  ui.sceneLoading = new SceneLoading();
  ui.sceneLoading.attachTracker(new LoadingTracker());
  ui.notices = [];
  ui.showToast = (message, isError) => ui.notices.push({ message, isError });
  ui.sceneSettings = new SceneSettingsPanel({
    root: { querySelector: () => ({ value: 'browser:look' }) },
    sceneLoading: ui.sceneLoading,
    notify: ui.showToast,
    confirmReload: () => true,
  });
  ui.actions = ui.sceneSettings.actions;
  return ui;
}

test('browser look activation failures reach the UI and release the reload overlay', async (t) => {
  const { primary } = installBrowserStorage(t);
  primary.set('look', createSceneSettingsDocument({ name: 'Saved look' }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = createUi();
  ui.sceneSettings.runtime = {
    activate: async () => { throw new Error('session storage full'); },
  };
  await ui.handleAction('load-scene-settings');
  assert.deepEqual(ui.notices, [{ message: 'session storage full', isError: true }]);
  assert.equal(ui.sceneLoading.tracker.session.error, 'session storage full');
  t.mock.timers.tick(2600);
  assert.equal(ui.sceneLoading.tracker.session, null);
});

test('browser look action waits for activation instead of returning early', async (t) => {
  const { primary } = installBrowserStorage(t);
  primary.set('look', createSceneSettingsDocument({ name: 'Saved look' }));
  const ui = createUi();
  let complete;
  let activated;
  const started = new Promise((resolve) => { activated = resolve; });
  ui.sceneSettings.runtime = {
    activate() {
      activated();
      return new Promise((resolve) => { complete = resolve; });
    },
  };
  let done = false;
  const action = ui.handleAction('load-scene-settings').then(() => { done = true; });
  await started;
  await Promise.resolve();
  assert.equal(done, false);
  complete();
  await action;
  assert.equal(done, true);
  assert.equal(ui.sceneLoading.tracker.session.error, null);
});

test('failed nested reload releases its notice during a map loading flow', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = createUi();
  await assert.rejects(ui.sceneLoading.run({ title: 'Map', steps: ['apply'] }, async () => {
    ui.sceneLoading.showReload('Reloading for the world look');
    throw new Error('world handoff failed');
  }), /world handoff failed/);
  assert.equal(ui.sceneLoading.tracker.session.error, 'world handoff failed');
  t.mock.timers.tick(2600);
  assert.equal(ui.sceneLoading.tracker.session, null);
});

test('an old reload failure timer cannot close a newer loading session', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = createUi();
  ui.sceneLoading.showReload('Reload');
  ui.sceneLoading.failReload(new Error('reload failed'));
  const next = ui.sceneLoading.tracker.begin({ title: 'Next map' });
  t.mock.timers.tick(2600);
  assert.equal(ui.sceneLoading.tracker.session, next);
});
