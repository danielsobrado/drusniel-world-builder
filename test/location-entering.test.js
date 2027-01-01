import assert from 'node:assert/strict';
import test from 'node:test';
import { LocationRuntime } from '../src/editor/locations/LocationRuntime.js';
import { LocationScene } from '../src/editor/locations/LocationScene.js';

function fixture(t, prepare) {
  const before = { document: globalThis.document, requestAnimationFrame: globalThis.requestAnimationFrame };
  globalThis.document = { body: { dataset: {} } };
  globalThis.requestAnimationFrame = callback => { queueMicrotask(callback); return 1; };
  t.after(() => { for (const [key, value] of Object.entries(before)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  t.mock.method(LocationScene, 'prepare', prepare);
  const calls = [];
  const player = { state: {}, resetInput() {}, placeAt() { calls.push('place'); } };
  const runtime = new LocationRuntime({
    renderer: {}, generators: {}, playerController: player, prompt: { show() {} }, walkMode: 'walk',
    catalog: { site: (id) => ({ id, title: id, theme: {}, lighting: { exposure: 1 } }), policy: { phases: [] } },
    loading: { begin: () => ({ start() {}, finish() {}, fail() {} }) },
    viewModeController: { mode: 'walk', readFocusWorld: () => ({ x: 0, z: 0 }), camera: {} },
    floatingOrigin: { toCanonical: (x, z) => ({ x, z }) },
    abandonWorldEntry: () => calls.push('abandon'),
  });
  return { runtime, player, calls };
}
const scene = () => ({ site: { id: 'hold' }, nav: {}, spawns: { entry: { y: 0 } }, dispose() {} });

test('the world is not drawn while a place is prepared, and is again if that fails', async t => {
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let during = null;
  const { runtime, calls } = fixture(t, async () => { during = runtime.covered; throw new Error('no rock'); });
  const entering = runtime.enter('hold');
  for (let turn = 0; turn < 50; turn += 1) await new Promise(setImmediate);
  t.mock.timers.tick(60000);
  assert.equal(await entering, false);
  assert.equal(during, true);
  assert.equal(runtime.covered, false);
  assert.deepEqual(calls, [], 'a pending way into the world still stands');
});

test('the world is not drawn from the walker who was only placed to step into a place from the editor', async t => {
  let drawn = null;
  const { runtime } = fixture(t, async () => scene());
  const views = runtime.viewModeController;
  Object.assign(views, { mode: 'edit', setMode(mode) { views.mode = mode; drawn = !runtime.covered; } });
  assert.equal(await runtime.enter('hold'), true);
  assert.equal(drawn, false);
  assert.equal(runtime.covered, false);
});

test('stepping into a place ends a pending way into the world, whose frames have stopped', async t => {
  const { runtime, player, calls } = fixture(t, async () => scene());
  assert.equal(await runtime.enter('hold'), true);
  assert.ok(player.groundOverride);
  assert.equal(runtime.covered, false);
  assert.deepEqual(calls.slice(0, 2), ['abandon', 'place']);
});

test('the way out keeps its key from the walker, but not from an open bag or a pause', async t => {
  const { runtime, player } = fixture(t, async () => scene());
  Object.assign(runtime.catalog.policy, { interactCode: 'KeyE' });
  await runtime.enter('hold');
  const left = t.mock.method(runtime, 'useExit', async () => {});
  runtime.nearExit = { id: 'gate' };
  const press = (code = 'KeyE', repeat = false) => runtime.handleKey({ code, repeat, target: null });
  assert.deepEqual([press('KeyW'), press('KeyE', true)], [false, true]);
  player.uiBlocked = true;
  assert.equal(press(), false);
  player.uiBlocked = false;
  runtime.viewModeController.paused = true;
  assert.equal(press(), false);
  runtime.viewModeController.paused = false;
  assert.equal(left.mock.callCount(), 0);
  assert.equal(press(), true);
  assert.equal(left.mock.callCount(), 1);
});
