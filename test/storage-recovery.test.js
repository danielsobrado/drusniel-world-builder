import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deleteFromBrowser, listBrowserDocuments, loadFromBrowser, saveToBrowser,
} from '../src/editor/storage.js';
import { installBrowserStorage } from './fixtures/browser-storage.js';

const KEY = 'world:recovery';
const document = (name) => ({ version: 6, name });

test('a denied IndexedDB getter still permits local browser saves', async t => {
  installBrowserStorage(t);
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get() { throw new Error('access denied'); } });
  await saveToBrowser(KEY, document('local'));
  assert.deepEqual(await loadFromBrowser(KEY), document('local'));
  assert.deepEqual(await listBrowserDocuments('world:'), [{ key: KEY, document: document('local') }]);
  await assert.rejects(deleteFromBrowser(KEY), /Unable to delete/);
  assert.deepEqual(await loadFromBrowser(KEY), document('local'));
});

test('a failed delete preserves the newest fallback save', async t => {
  const { faults } = installBrowserStorage(t);
  await saveToBrowser(KEY, document('old'));
  faults.write = true;
  await saveToBrowser(KEY, document('latest'));

  await assert.rejects(deleteFromBrowser(KEY), /Unable to delete/);
  faults.write = false;
  assert.deepEqual(await loadFromBrowser(KEY), document('latest'));
  await deleteFromBrowser(KEY);
  assert.equal(await loadFromBrowser(KEY), null);
});

test('a denied fallback cleanup leaves the current IndexedDB save loadable', async t => {
  const { faults } = installBrowserStorage(t);
  faults.open = true;
  await saveToBrowser(KEY, document('stale fallback'));
  faults.open = false;
  faults.cleanup = true;
  await saveToBrowser(KEY, document('current save'));

  await assert.rejects(deleteFromBrowser(KEY), /Unable to delete/);
  assert.deepEqual(await loadFromBrowser(KEY), document('current save'));

  faults.cleanup = false;
  await deleteFromBrowser(KEY);
  assert.equal(await loadFromBrowser(KEY), null);
});

test('browser writes capture their input before waiting for IndexedDB', async t => {
  const { faults } = installBrowserStorage(t);
  for (const failedWrite of [false, true]) {
    faults.write = failedWrite;
    const value = { world: { name: 'at save' } };
    const saving = saveToBrowser(KEY, value);
    value.world.name = 'later edit';
    await saving;
    assert.deepEqual(await loadFromBrowser(KEY), { world: { name: 'at save' } });
  }
});

test('a blocked database open uses the fallback and closes the delayed connection', async t => {
  installBrowserStorage(t);
  const request = new EventTarget();
  request.result = { close: t.mock.fn() };
  t.mock.method(indexedDB, 'open', () => request);
  const saving = saveToBrowser(KEY, document('blocked'));
  request.dispatchEvent(new Event('blocked'));
  await saving;
  request.dispatchEvent(new Event('success'));
  assert.equal(request.result.close.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(localStorage.getItem(KEY)).document, document('blocked'));
});

test('local saves keep independent recovery tokens on ordinary HTTP origins', async t => {
  const { local, faults } = installBrowserStorage(t);
  faults.open = true;
  const httpCrypto = { getRandomValues: crypto.getRandomValues.bind(crypto) };
  t.mock.getter(globalThis, 'crypto', () => httpCrypto);
  await saveToBrowser(KEY, document('first'));
  const first = JSON.parse(local.get(KEY)).fallbackId;
  await saveToBrowser(KEY, document('second'));
  const second = JSON.parse(local.get(KEY)).fallbackId;
  assert.ok(first && second && first !== second);
  assert.deepEqual(await loadFromBrowser(KEY), document('second'));
});

for (const failure of ['open', 'write']) {
  test(`latest fallback save survives IndexedDB ${failure} recovery`, async (t) => {
    const { faults } = installBrowserStorage(t);
    await saveToBrowser(KEY, document('old'));
    faults[failure] = true;
    await saveToBrowser(KEY, document('latest'));
    faults[failure] = false;

    assert.deepEqual(await loadFromBrowser(KEY), document('latest'));
    assert.deepEqual(await listBrowserDocuments('world:'), [
      { key: KEY, document: document('latest') },
    ]);
    await deleteFromBrowser(KEY);
    assert.equal(await loadFromBrowser(KEY), null);
  });
}

test('successful IndexedDB save supersedes its fallback even when cleanup fails', async (t) => {
  const { faults } = installBrowserStorage(t);
  faults.open = true;
  await saveToBrowser(KEY, document('fallback'));
  faults.open = false;
  faults.cleanup = true;
  await saveToBrowser(KEY, document('recovered'));

  assert.deepEqual(await loadFromBrowser(KEY), document('recovered'));
  assert.deepEqual(await listBrowserDocuments('world:'), [
    { key: KEY, document: document('recovered') },
  ]);
  faults.write = true;
  await saveToBrowser(KEY, document('second outage'));
  faults.write = false;
  assert.deepEqual(await loadFromBrowser(KEY), document('second outage'));
});

test('existing unwrapped saves retain IndexedDB precedence over legacy localStorage', async (t) => {
  const { primary, local, faults } = installBrowserStorage(t);
  primary.set(KEY, document('primary'));
  local.set(KEY, JSON.stringify(document('legacy')));
  assert.deepEqual(await loadFromBrowser(KEY), document('primary'));
  assert.deepEqual(await listBrowserDocuments('world:'), [
    { key: KEY, document: document('primary') },
  ]);
  faults.open = true;
  await saveToBrowser(KEY, document('new fallback'));
  faults.open = false;
  assert.deepEqual(await loadFromBrowser(KEY), document('new fallback'));
});

test('unreadable or malformed localStorage does not hide a valid IndexedDB save', async (t) => {
  const { local, faults } = installBrowserStorage(t);
  faults.localRead = true;
  await saveToBrowser(KEY, document('primary'));
  assert.deepEqual(await loadFromBrowser(KEY), document('primary'));
  faults.localRead = false;
  local.set(KEY, '{broken');
  assert.deepEqual(await loadFromBrowser(KEY), document('primary'));
});

test('a fallback written during an IndexedDB save is not removed by its cleanup', async (t) => {
  const { faults, local } = installBrowserStorage(t);
  const primarySave = saveToBrowser(KEY, document('in flight'));
  // The IDB transaction is pending; another save uses the unavailable backend.
  faults.open = true;
  await saveToBrowser(KEY, document('concurrent fallback'));
  faults.open = false;
  await primarySave;
  assert.ok(local.has(KEY));
  assert.deepEqual(await loadFromBrowser(KEY), document('concurrent fallback'));
});

test('binary assets round-trip through IndexedDB and reject a lossy fallback', async (t) => {
  const { faults, local } = installBrowserStorage(t);
  const asset = { name: 'model.glb', blob: new Blob(['glTF'], { type: 'model/gltf-binary' }) };
  await saveToBrowser(KEY, asset);
  assert.equal(await (await loadFromBrowser(KEY)).blob.text(), 'glTF');
  faults.write = true;
  await assert.rejects(saveToBrowser(KEY, asset), (error) => {
    assert.match(error.cause?.message ?? error.message, /requires IndexedDB/);
    return true;
  });
  assert.equal(local.has(KEY), false);
  faults.write = false;
  assert.equal(await (await loadFromBrowser(KEY)).blob.text(), 'glTF');
});

test('non-JSON fallback failure preserves the previous local save', async (t) => {
  const { faults } = installBrowserStorage(t);
  faults.open = true;
  await saveToBrowser(KEY, document('safe'));
  await assert.rejects(saveToBrowser(KEY, { bytes: new Uint8Array([1, 2, 3]) }));
  assert.deepEqual(await loadFromBrowser(KEY), document('safe'));
});
