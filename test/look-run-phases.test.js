import assert from 'node:assert/strict';
import test from 'node:test';
import { probeWaits } from '../scripts/lib/look-wait-probe.mjs';
import { createPhaseTimer, orderLookShots, summarizePhases } from '../scripts/lib/look-run-phases.mjs';

test('phases cover a shot without gaps, and a repeated phase adds up', () => {
  let clock = 100;
  const timer = createPhaseTimer(() => clock);
  timer.enter('camera cut'); clock += 5;
  timer.enter('camera settle'); clock += 40;
  timer.enter('camera cut'); clock += 2;
  assert.deepEqual(timer.finish(), { 'camera cut': 7, 'camera settle': 40 });
});

test('a run totals its phases and the time failed shots took', () => {
  const summary = summarizePhases([{ phases: { settle: 10, capture: 2 } }, { phases: { settle: 300 }, failure: 'stuck' }, {}]);
  assert.deepEqual(summary, { totalMs: 312, failedMs: 300, phases: { settle: 310, capture: 2 } });
});

test('shots keep world and weather order and visit each pose once per group', () => {
  const shot = (pose, weather, hour) => ({ pose, weather, hour });
  const worlds = { a: 'procedural', b: 'procedural', town: 'ilondar' };
  const shots = [shot('town', 'off', 12), shot('a', 'off', 12), shot('b', 'off', 12), shot('a', 'rain', 12), shot('a', 'off', 22), shot('b', 'off', 22)];
  assert.deepEqual(orderLookShots(shots, ({ pose }) => worlds[pose]).map(s => `${s.pose}-${s.weather}-${s.hour}`),
    ['a-off-12', 'a-off-22', 'b-off-12', 'b-off-22', 'a-rain-12', 'town-off-12']);
});

test('the wait probe measures a shot against itself without its waits, and against its own noise', async () => {
  const calls = [];
  const probe = await probeWaits({ reference: 'a.png', withoutWait: 'a-no-wait.png', now: () => 0,
    replay: async seconds => calls.push(`replay ${seconds}`), wait: async () => calls.push('wait'),
    capture: async suffix => { calls.push(suffix); return `a-${suffix}.png`; },
    compare: async (reference, actual) => ({ reference, actual }) });
  assert.deepEqual(calls, ['replay 1', 'wait', 'short-replay', 'replay 4', 'wait', 'repeat']);
  assert.deepEqual([probe.noWait.actual, probe.shortReplay.actual, probe.repeat.actual],
    ['a-no-wait.png', 'a-short-replay.png', 'a-repeat.png']);
  assert.ok([probe.noWait, probe.shortReplay, probe.repeat].every(entry => entry.reference === 'a.png'));
});
