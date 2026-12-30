import test from 'node:test';
import assert from 'node:assert/strict';
import { SettlementSurfaceLibrary } from '../src/editor/world/settlements/surfaces/SettlementSurfaceLibrary.js';

test('same-name surface reacquisition does not revive an obsolete bake', async () => {
  const library = new SettlementSurfaceLibrary({ loader: {}, bakedSurfaces: 'runtime' });
  const jobs = [];
  let retired = 0;
  library.bakeSurface = (_name, _config, isCurrent) => new Promise(resolve => jobs.push({ isCurrent, resolve }));
  const first = library.acquireSet('cobble-cut');
  const same = library.acquireSet('cobble-cut');
  assert.equal(first, same);
  library.releaseSet('cobble-cut');
  assert.equal(jobs[0].isCurrent(), true);
  library.releaseSet('cobble-cut');
  assert.equal(jobs[0].isCurrent(), false);
  const second = library.acquireSet('cobble-cut');
  assert.equal(jobs[0].isCurrent(), false);
  assert.equal(jobs[1].isCurrent(), true);
  jobs[0].resolve({ dispose() { retired++; } });
  await first;
  assert.equal(retired, 1);
  library.dispose();
  assert.equal(jobs[1].isCurrent(), false);
  jobs[1].resolve({ dispose() { retired++; } });
  await second;
  assert.equal(retired, 2);
});
