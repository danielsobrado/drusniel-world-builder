import assert from 'node:assert/strict';
import test from 'node:test';
import { LoadingTracker } from '../src/editor/ui/LoadingTracker.js';
import { ENTRY_STATES, PlayerEntryTransition } from '../src/editor/player/PlayerEntryTransition.js';

const SETTINGS = { enabled: true, settleFrames: 3, hitchFrameMs: 50, lookSweepSteps: 4,
  framesPerHeading: 2, stabilizeMaxMs: 1000, timeoutMs: 5000 };
const READY = { ready: true, stages: { world: true, assets: true, gpu: true }, blockers: [], optional: [], errors: [],
  terrain: { resident: 9, loading: 0, capacity: 9, pendingCommits: 0 }, collision: true };
const notReady = (stage, blockers) => ({ ...READY, ready: false, stages: { ...READY.stages, [stage]: false }, blockers });

function rig({ readiness = () => READY, settings = SETTINGS } = {}) {
  let now = 0;
  let frame = null;
  const poses = [];
  const player = {
    harnessActive: false, groundOverride: null, entryBlocked: false, yaw: 1, pitch: 0.2,
    getStatus: () => ({ position: { x: 0, y: 10, z: 0 } }),
    resetInput() {},
    setPose(pose) { poses.push(pose); Object.assign(this, pose); },
  };
  const loading = new LoadingTracker({ clock: () => now });
  const warnings = [];
  let cancelled = 0;
  const entry = new PlayerEntryTransition({
    playerController: player, loading, settings, readReadiness: () => readiness(),
    onFrame: (fn) => { frame = fn; return () => { frame = null; }; },
    onCancel: () => { cancelled += 1; }, now: () => now, log: { warn: (message) => warnings.push(message) },
  });
  return {
    entry, player, loading, poses, warnings,
    get cancelled() { return cancelled; },
    step(frames = 1, ms = 16) { for (let i = 0; i < frames; i += 1) { now += ms; frame?.(); } },
  };
}

test('an already prepared destination enters without a curtain', () => {
  const r = rig();
  assert.equal(r.entry.begin(), false);
  assert.equal(r.entry.state, ENTRY_STATES.PLAYING);
  assert.equal(r.loading.getState().open, false);
  assert.equal(r.player.entryBlocked, false);
});

test('the player is held until every stage passes, then released after a look sweep and stable frames', () => {
  let readiness = notReady('world', ['terrain:loading']);
  const r = rig({ readiness: () => readiness });
  assert.equal(r.entry.begin(), true);
  assert.equal(r.player.entryBlocked, true);
  assert.equal(r.loading.getState().presentation, 'cinematic');
  assert.equal(r.loading.getState().instant, true, 'the curtain must not fade in over an unready world');
  r.step(5);
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_WORLD);
  readiness = notReady('gpu', ['gpu:draws']);
  r.step();
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_GPU);
  assert.equal(r.player.entryBlocked, true);
  readiness = READY;
  r.step(4 * SETTINGS.framesPerHeading);
  assert.deepEqual(r.poses.map((pose) => pose.yaw.toFixed(3)),
    [1, 1 + Math.PI / 2, 1 + Math.PI, 1 + 1.5 * Math.PI, 1].map((yaw) => yaw.toFixed(3)), 'four headings, then back');
  assert.equal(r.player.yaw, 1);
  assert.equal(r.player.pitch, 0.2);
  assert.equal(r.player.entryBlocked, true, 'stable frames still owed');
  r.step(SETTINGS.settleFrames + 1);
  assert.equal(r.entry.state, ENTRY_STATES.PLAYING);
  assert.equal(r.player.entryBlocked, false);
  assert.equal(r.loading.getState().open, false);
});

test('a new streaming wave during stabilising sends the entry back a stage', () => {
  let readiness = notReady('assets', ['scenery:tree']);
  const r = rig({ readiness: () => readiness });
  r.entry.begin();
  readiness = READY;
  r.step(3);
  assert.equal(r.entry.state, ENTRY_STATES.STABILIZING);
  readiness = notReady('assets', ['scenery:staged']);
  r.step();
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_ASSETS);
  assert.equal(r.player.entryBlocked, true);
});

test('hitches restart the settle count; a machine that never settles is released and flagged', () => {
  let readiness = notReady('world', ['collision']);
  const r = rig({ readiness: () => readiness });
  r.entry.begin();
  readiness = READY;
  r.step(1 + 4 * SETTINGS.framesPerHeading);
  r.step(2);
  r.step(1, 80);
  r.step(2);
  assert.equal(r.player.entryBlocked, true, 'an 80 ms frame restarts the count');
  r.step(20, 80);
  assert.equal(r.entry.state, ENTRY_STATES.PLAYING);
  assert.equal(r.entry.getState().unstable, true);
  assert.match(r.warnings.join('\n'), /did not settle/);
});

test('a timeout is a failure with retry, enter-anyway and cancel, never a silent ready', () => {
  const r = rig({ readiness: () => notReady('assets', ['scenery:variants']) });
  r.entry.begin();
  r.step();
  r.step(1, SETTINGS.timeoutMs + 1);
  assert.equal(r.entry.state, ENTRY_STATES.FAILED);
  assert.equal(r.player.entryBlocked, true);
  const state = r.loading.getState();
  assert.match(state.error, /scenery:variants/);
  assert.deepEqual(state.actions.map((action) => action.id), ['retry', 'enter', 'cancel']);
  state.actions[0].run();
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_WORLD);
  assert.equal(r.loading.getState().error, null);
  r.step(1, SETTINGS.timeoutMs + 1);
  r.loading.getState().actions.find((action) => action.id === 'enter').run();
  assert.equal(r.player.entryBlocked, false);
  assert.match(r.warnings.join('\n'), /unprepared world; still missing scenery:variants/);
});

test('cancel returns control to the caller; a superseding entry replaces the pending one', () => {
  const r = rig({ readiness: () => notReady('world', ['terrain:loading']) });
  r.entry.begin('enter');
  r.entry.begin('teleport');
  assert.equal(r.entry.getState().reason, 'teleport');
  assert.equal(r.loading.getState().theme.subtitle, 'Travelling');
  r.loading.getState().actions.find((action) => action.id === 'cancel').run();
  assert.equal(r.cancelled, 1);
  assert.equal(r.player.entryBlocked, false);
  assert.equal(r.loading.getState().open, false);
});

test('harness runs and locations own their own readiness', () => {
  const r = rig({ readiness: () => notReady('world', ['terrain:loading']) });
  r.player.harnessActive = true;
  assert.equal(r.entry.begin(), false);
  r.player.harnessActive = false;
  r.entry.begin();
  r.player.groundOverride = {};
  r.step();
  assert.equal(r.player.entryBlocked, false);
  assert.equal(r.entry.state, ENTRY_STATES.PLAYING);
});

test('an invalid spawn fails without offering to wait', () => {
  const r = rig({ readiness: () => notReady('world', ['terrain:loading']) });
  r.player.getStatus = () => ({ position: { x: Number.NaN, y: 0, z: 0 } });
  r.entry.begin();
  r.step();
  assert.equal(r.entry.state, ENTRY_STATES.FAILED);
  assert.deepEqual(r.loading.getState().actions.map((action) => action.id), ['cancel']);
});

test('entry timeout does not start counting while cutBlocked is held by CameraCutCoordinator', () => {
  const r = rig({ readiness: () => notReady('gpu', ['gpu:draws']) });
  r.player.cutBlocked = true;
  r.entry.begin('teleport');
  r.step();
  r.step(1, SETTINGS.timeoutMs + 5000);
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_GPU, 'cut time must not expire entry timeout');
  r.player.cutBlocked = false;
  r.step(1, SETTINGS.timeoutMs - 100);
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_GPU);
  r.step(1, 200);
  assert.equal(r.entry.state, ENTRY_STATES.FAILED);
});

test('invalid spawn cannot bypass the gate even when all scenery is ready', () => {
  const r = rig();
  r.player.getStatus = () => ({ position: { x: Infinity, y: 0, z: 0 } });
  assert.equal(r.entry.begin(), true);
  r.step();
  assert.equal(r.entry.state, ENTRY_STATES.FAILED);
  assert.equal(r.player.entryBlocked, true);
  assert.deepEqual(r.loading.getState().actions.map(action => action.id), ['cancel']);
});

test('scenery errors prevent the warm-entry shortcut', () => {
  const r = rig({ readiness: () => ({ ...READY, errors: ['tree preparation failed'] }) });
  assert.equal(r.entry.begin(), true);
  r.step(2);
  assert.equal(r.entry.state, ENTRY_STATES.FAILED);
  assert.equal(r.player.entryBlocked, true);
});

test('superseded loading actions cannot cancel a newer entry', () => {
  const r = rig({ readiness: () => notReady('world', ['terrain:loading']) });
  r.entry.begin();
  const oldCancel = r.loading.getState().actions[0].run;
  r.entry.begin('teleport');
  oldCancel();
  assert.equal(r.entry.active, true);
  assert.equal(r.cancelled, 0);
});

test('entering anyway during a failed look sweep restores the original heading', () => {
  let readiness = notReady('world', ['terrain:loading']);
  const r = rig({ readiness: () => readiness });
  r.entry.begin();
  readiness = READY;
  r.step(4);
  assert.notEqual(r.player.yaw, 1);
  readiness = { ...READY, errors: ['draw preparation failed'] };
  r.step();
  r.loading.getState().actions.find(action => action.id === 'enter').run();
  assert.equal(r.player.yaw, 1);
  assert.equal(r.player.pitch, 0.2);
  assert.equal(r.player.entryBlocked, false);
});

test('a teleport superseding a look sweep preserves the new camera heading', () => {
  let readiness = notReady('world', ['terrain:loading']);
  const r = rig({ readiness: () => readiness });
  r.entry.begin();
  readiness = READY;
  r.step(4);
  r.player.setPose({ yaw: 2.5, pitch: 0.4 });
  readiness = notReady('gpu', ['gpu:draws']);
  r.entry.begin('teleport');
  assert.equal(r.player.yaw, 2.5);
  assert.equal(r.player.pitch, 0.4);
});

test('a look sweep does not begin before camera cut hands over the destination', () => {
  let readiness = notReady('world', ['terrain:loading']);
  const r = rig({ readiness: () => readiness });
  r.player.cutBlocked = true;
  r.entry.begin('teleport');
  readiness = READY;
  r.step(20);
  assert.equal(r.poses.length, 0);
  assert.equal(r.player.entryBlocked, true);
  r.player.cutBlocked = false;
  r.step();
  assert.equal(r.poses.length, 1);
});

test('a slow machine that keeps compiling is not timed out; a stall and the overall cap still are', () => {
  let work = 400;
  const r = rig({ readiness: () => ({ ...notReady('gpu', ['gpu:draws']), work }),
    settings: { ...SETTINGS, maxWaitMs: 10 * SETTINGS.timeoutMs } });
  r.entry.begin();
  for (let i = 0; i < 25; i += 1) { work -= 10; r.step(1, SETTINGS.timeoutMs / 5); }
  assert.equal(r.entry.state, ENTRY_STATES.PREPARING_GPU, 'five timeouts of steady progress must not fail');
  r.step(1, SETTINGS.timeoutMs + 1);
  assert.equal(r.entry.state, ENTRY_STATES.FAILED, 'a whole timeout without progress is a stall');
  assert.match(r.loading.getState().error, /gpu:draws/);

  // Work that rises and falls forever never finishes: maxWaitMs ends it.
  let tick = 0;
  const cap = rig({ readiness: () => ({ ...notReady('gpu', ['gpu:draws']), work: 100 - (tick % 2) * 50 + (tick > 1 ? -tick : 0) }),
    settings: { ...SETTINGS, maxWaitMs: 2 * SETTINGS.timeoutMs } });
  cap.entry.begin();
  for (let i = 0; i < 12 && cap.entry.state !== ENTRY_STATES.FAILED; i += 1) { tick += 1; cap.step(1, SETTINGS.timeoutMs / 4); }
  assert.equal(cap.entry.state, ENTRY_STATES.FAILED);
});

test('the entry bar never moves backwards within a step when work rises again', () => {
  let work = 100;
  const r = rig({ readiness: () => ({ ...notReady('gpu', ['gpu:draws']), work }) });
  r.entry.begin();
  const seen = [];
  for (const next of [100, 80, 60, 90, 70, 40, 55, 20]) {
    work = next;
    r.step();
    const units = r.loading.getState().steps.find((step) => step.id === ENTRY_STATES.PREPARING_GPU)?.units;
    seen.push(units ? units.done / units.total : 0);
  }
  for (let i = 1; i < seen.length; i += 1) assert.ok(seen[i] >= seen[i - 1], `bar went back: ${seen.join(', ')}`);
  assert.ok(seen.at(-1) > seen[0]);
});
