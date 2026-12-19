import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readLastSession, readStartupPreferences, resolveStartupLaunch, startupWorldForUrl,
  writeLastSession, writeStartupPreferences,
} from '../src/editor/startup/StartupPreferences.js';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

const MENU = { defaultWorld: 'menu', skipMenu: false, quality: '' };

test('any URL parameter leaves the boot to the URL; ?menu brings the menu back', () => {
  assert.equal(resolveStartupLaunch({ search: '', preferences: MENU, lastSession: null }), 'menu');
  for (const search of ['?qa=chunk-cross', '?settings=session', '?qaVisual=1', '?qaRecovery=1']) {
    assert.equal(resolveStartupLaunch({ search, preferences: MENU, lastSession: null }), null, search);
  }
  const skip = { defaultWorld: 'ilondar', skipMenu: true, quality: '' };
  assert.deepEqual(resolveStartupLaunch({ search: '', preferences: skip, lastSession: null }), { kind: 'ilondar' });
  assert.equal(resolveStartupLaunch({ search: '?menu', preferences: skip, lastSession: null }), 'menu');
  assert.equal(resolveStartupLaunch({ search: '', preferences: MENU, lastSession: null, automated: true }), null,
    'QA runners open the bare URL');
});

test('skipping to Continue without a previous session falls back to the menu', () => {
  const preferences = { defaultWorld: 'continue', skipMenu: true, quality: '' };
  assert.equal(resolveStartupLaunch({ search: '', preferences, lastSession: null }), 'menu');
  assert.deepEqual(resolveStartupLaunch({ search: '', preferences, lastSession: { world: 'demo' } }), { kind: 'continue' });
});

test('preferences and sessions survive bad storage and reject unknown values', () => {
  const storage = memoryStorage({ 'drusniel.startup.v1': '{not json', 'drusniel.lastSession.v1': '{"world":"atlantis"}' });
  assert.deepEqual(readStartupPreferences(storage), MENU);
  assert.equal(readLastSession(storage), null);
  writeStartupPreferences({ quality: 'ultra', defaultWorld: 'nowhere', skipMenu: true }, storage);
  assert.deepEqual(readStartupPreferences(storage), { defaultWorld: 'menu', skipMenu: true, quality: 'ultra' });
  writeLastSession({ world: 'ilondar', pose: { x: 1, z: 2, yaw: 0.5, pitch: 0, mode: 'player' } }, storage);
  writeLastSession({ savedWorld: 'ilondar' }, storage);
  assert.deepEqual(readLastSession(storage), { world: 'ilondar', savedWorld: 'ilondar',
    pose: { x: 1, z: 2, yaw: 0.5, pitch: 0, mode: 'player' } });
  writeLastSession({ pose: { x: Number.NaN, z: 0, yaw: 0, pitch: 0, mode: 'player' } }, storage);
  assert.equal(readLastSession(storage).pose, null, 'a corrupt pose is dropped, the world kept');
});

test('the tracked world follows the boot URL, and QA pages are not tracked', () => {
  assert.equal(startupWorldForUrl(''), 'demo');
  assert.equal(startupWorldForUrl(`?settings=${encodeURIComponent('/settings/ilondar-authored-natural-world.json')}`), 'ilondar');
  assert.equal(startupWorldForUrl('?settings=session'), null);
  assert.equal(startupWorldForUrl('?qa=chunk-cross'), null);
});

test('pre-rename Astalor preferences and sessions migrate to Ilondar', () => {
  const storage = memoryStorage({
    'drusniel.startup.v1': JSON.stringify({ defaultWorld: 'astalor', skipMenu: true, quality: 'high' }),
    'drusniel.lastSession.v1': JSON.stringify({
      world: 'astalor', savedWorld: 'astalor',
      pose: { x: 3, z: 4, yaw: 1, pitch: 0, mode: 'edit' },
    }),
  });
  assert.deepEqual(readStartupPreferences(storage), { defaultWorld: 'ilondar', skipMenu: true, quality: 'high' });
  assert.deepEqual(readLastSession(storage), { world: 'ilondar', savedWorld: 'ilondar',
    pose: { x: 3, z: 4, yaw: 1, pitch: 0, mode: 'edit' } });
  assert.equal(
    startupWorldForUrl(`?settings=${encodeURIComponent('/settings/astalor-authored-natural-world.json')}`),
    'ilondar',
  );
  // The returning player's path: Continue still launches off the old session.
  const continuing = memoryStorage({
    'drusniel.startup.v1': JSON.stringify({ defaultWorld: 'continue', skipMenu: true, quality: '' }),
    'drusniel.lastSession.v1': JSON.stringify({ world: 'astalor', savedWorld: 'astalor', pose: null }),
  });
  assert.deepEqual(resolveStartupLaunch({
    search: '',
    preferences: readStartupPreferences(continuing),
    lastSession: readLastSession(continuing),
  }), { kind: 'continue' });
  // And the next write persists the new id over the stored old one.
  writeStartupPreferences({}, storage);
  assert.equal(JSON.parse(storage.getItem('drusniel.startup.v1')).defaultWorld, 'ilondar');
});
