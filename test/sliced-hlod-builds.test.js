import assert from 'node:assert/strict';
import test from 'node:test';
import { drainSteps, SlicedHlodBuilds } from '../src/editor/stylized/hlod/SlicedHlodBuilds.js';
import { canopyStandClusterSteps, buildCanopyStandCluster } from '../src/editor/stylized/hlod/CanopyStandHlodView.js';

function* counter(n) { for (let i = 0; i < n; i += 1) yield; return n; }

test('sliced HLOD builds advance only while the frame allows and resolve with the value', async () => {
  const builds = new SlicedHlodBuilds({ now: () => 0 });
  const done = builds.run('a', counter(5));
  let budget = 2;
  assert.equal(builds.advance(() => budget-- <= 0), false, 'frame ran out mid-build');
  assert.equal(builds.size, 1);
  for (let frame = 0; frame < 10 && builds.size; frame += 1) { budget = 2; builds.advance(() => budget-- <= 0); }
  assert.deepEqual(await done, { value: 5, cpuMs: 0 });
});

test('a sliced build still takes one step a call when the frame is already spent', async () => {
  const builds = new SlicedHlodBuilds({ now: () => 0 });
  const done = builds.run('a', counter(3));
  for (let call = 0; call < 3; call += 1) assert.equal(builds.advance(() => true), false);
  builds.advance(() => true);
  assert.equal((await done).value, 3);
});

test('a cancelled sliced build resolves null so its awaiting caller unwinds', async () => {
  const builds = new SlicedHlodBuilds();
  const pending = builds.run('a', counter(1e9));
  builds.cancel('a');
  assert.equal((await pending).value, null);
  assert.equal(builds.size, 0);
});

test('a second build under the same key settles the first instead of orphaning it', async () => {
  const builds = new SlicedHlodBuilds({ now: () => 0 });
  const first = builds.run('a', counter(1e9));
  const second = builds.run('a', counter(1));
  assert.equal((await first).value, null);
  builds.advance(() => false);
  assert.equal((await second).value, 1);
  assert.equal(builds.size, 0);
});

test('the canopy build yields after every terrain sample and still drains to the same stand', () => {
  const options = {
    rx: 1, rz: -1, clusterCells: 4, cellSizeMeters: 128, seaLevel: -1.5,
    sampleTileId: () => 7,
    biomeLooks: { canopy: { 7: '#2d5a27' } },
  };
  let samples = 0;
  let yields = 0;
  const steps = canopyStandClusterSteps({ ...options, sampleHeight: () => { samples += 1; return 42; } });
  let step = steps.next();
  while (!step.done) { yields += 1; step = steps.next(); }
  assert.ok(samples > 0);
  assert.equal(yields, samples, 'one yield per terrain sample');
  assert.deepEqual(step.value, buildCanopyStandCluster({ ...options, sampleHeight: () => 42 }));
  assert.deepEqual(drainSteps(canopyStandClusterSteps({ ...options, sampleHeight: () => 42 })), step.value);
});
