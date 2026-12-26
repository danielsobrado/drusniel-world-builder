import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three/webgpu';
import { savedSurfaceAnchor } from '../src/editor/locations/LocationRuntime.js';
import { SurfaceBackgroundLoad } from '../src/editor/locations/SurfaceBackgroundLoad.js';

const KEY = 'drusniel_instanced_locations';
const storage = (value) => ({ getItem: (key) => (key === KEY ? value : null) });
const anchor = { x: 34366, z: -43897, yaw: 0.5, pitch: 0 };

test('start-up finds the way out of a session saved inside, and nothing otherwise', () => {
  const saved = storage(JSON.stringify({ active: { siteId: 'settlement-325', anchor } }));
  assert.deepEqual(savedSurfaceAnchor(saved), { x: 34366, z: -43897 });
  assert.equal(savedSurfaceAnchor(saved, '?location=cave'), null, 'an asked-for place has no saved way out');
  assert.equal(savedSurfaceAnchor(storage(JSON.stringify({ active: null }))), null);
  assert.equal(savedSurfaceAnchor(storage('{broken')), null);
  assert.equal(savedSurfaceAnchor(null), null);
});

function fixture({ isReady = () => false, step, cost = 1 } = {}) {
  let clock = 0;
  const seen = [], camera = new PerspectiveCamera(), renderer = { toneMapping: 4, toneMappingExposure: 0.7 };
  camera.position.set(1, 2, 3);
  const load = new SurfaceBackgroundLoad({
    renderer, isReady, clock: () => clock, groundHeight: () => 20,
    floatingOrigin: { toRender: (x, z) => ({ x: x - 34304, z: z + 43776 }) },
    step: step ?? (({ camera: lent }) => {
      seen.push({ at: lent.position.toArray(), tone: renderer.toneMapping });
      clock += cost;
    }),
  });
  return { load, camera, renderer, seen, at: (now) => { clock = now; load.update(now, camera, { toneMapping: 0, exposure: 1 }, now); } };
}

test('a slice sees the way out and gives camera and renderer back', () => {
  const { load, camera, renderer, seen, at } = fixture();
  at(5000);
  assert.equal(seen.length, 0, 'nothing runs unless a session resumed inside');
  load.begin(anchor, 0);
  at(500);
  assert.equal(seen.length, 0, 'the place settles first');
  at(1500);
  assert.deepEqual(seen, [{ at: [62, 21.7, -121], tone: 0 }]);
  assert.deepEqual(camera.position.toArray(), [1, 2, 3]);
  assert.deepEqual(renderer, { toneMapping: 4, toneMappingExposure: 0.7 });
});

test('a long slice is followed by a rest', () => {
  const { load, seen, at } = fixture({ cost: 20 });
  load.begin(anchor, 0);
  at(2000);
  at(2050);
  assert.equal(seen.length, 1);
  at(2101);
  assert.equal(seen.length, 2);
});

test('it ends once the surface stays ready, and on a failure', (t) => {
  const ready = fixture({ isReady: () => true });
  ready.load.begin(anchor, 0);
  for (let now = 2000; now < 3000; now += 16) ready.at(now);
  assert.equal(ready.load.active, false);
  const warn = t.mock.method(console, 'warn', () => {});
  const failing = fixture({ step: () => { throw new Error('no ground'); } });
  failing.load.begin(anchor, 0);
  failing.at(2000);
  assert.equal(failing.load.active, false);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(failing.camera.position.toArray(), [1, 2, 3]);
});
