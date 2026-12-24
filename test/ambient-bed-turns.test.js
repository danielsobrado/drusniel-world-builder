import test from 'node:test';
import assert from 'node:assert/strict';

import { BedSet, TURN_SECONDS } from '../src/editor/audio/ambient_beds.js';

/** A bank whose loops are ready at once, noting what starts, stops and is dropped. */
function fakeBank() {
  const log = { started: [], stopped: [], forgotten: [] };
  return {
    log,
    loop(path) {
      log.started.push(path);
      return { source: { stop() { log.stopped.push(path); } }, gain: { gain: { value: 0 }, disconnect() {} } };
    },
    forget(path) { log.forgotten.push(path); },
  };
}
const run = (beds, weights, seconds, each = () => {}) => {
  for (let t = 0; t < seconds; t += 0.1) { beds.update(weights, {}, 0.1); each(); }
};

test('the recordings of a bed take turns without a gap or a jump in level', () => {
  const bank = fakeBank();
  const beds = new BedSet(bank, { sea: ['a', 'b', 'c'] }, { sea: 0.5 });
  run(beds, { sea: 1 }, 10);
  assert.equal(bank.log.started.length, 1);
  let low = Infinity, high = 0;
  run(beds, { sea: 1 }, TURN_SECONDS[1] * 5, () => {
    const total = beds.get('sea').gain.gain.value + [...beds.leaving].reduce((sum, { voice }) => sum + voice.gain.gain.value, 0);
    low = Math.min(low, total); high = Math.max(high, total);
  });
  assert.ok(low > 0.45 && high < 0.55, `level between ${low} and ${high}`);
  assert.deepEqual([...new Set(bank.log.started)].sort(), ['a', 'b', 'c']);
  bank.log.started.forEach((path, i, all) => assert.notEqual(path, all[i - 1], 'never the same one twice running'));
  assert.ok(bank.log.stopped.length >= bank.log.started.length - 2, 'those that left are stopped');
  assert.deepEqual(bank.log.forgotten, bank.log.stopped, 'and their decoded audio let go');
});

test('a bed unheard for a while is let go, and one recording just loops', () => {
  const bank = fakeBank();
  const beds = new BedSet(bank, { sea: ['a', 'b'], steps: 'one' }, { sea: 0.5, steps: 0.5 });
  run(beds, { sea: 1, steps: 1 }, 5);
  run(beds, {}, 30);
  assert.equal(beds.has('sea'), false);
  assert.equal(beds.has('steps'), true);
  run(beds, { steps: 1 }, 600);
  assert.equal(bank.log.started.filter((path) => path === 'one').length, 1);
});
