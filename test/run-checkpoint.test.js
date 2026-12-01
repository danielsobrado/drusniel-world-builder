import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openRunCheckpoint } from '../scripts/lib/run-checkpoint.mjs';

test('a resumed run keeps units of the same key and drops others', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'run-checkpoint-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'checkpoint.json');
  openRunCheckpoint(file, { sha: 'a' }).put('still:x.png', { path: 'stills/x.png' });

  const resumed = openRunCheckpoint(file, { sha: 'a' }, { resume: true });
  assert.equal(resumed.resumed, 1);
  assert.deepEqual(resumed.get('still:x.png'), { path: 'stills/x.png' });

  assert.equal(openRunCheckpoint(file, { sha: 'a' }).resumed, 0, 'without --resume a run starts over');
  openRunCheckpoint(file, { sha: 'a' }).put('u', 1);
  const other = openRunCheckpoint(file, { sha: 'b' }, { resume: true });
  assert.equal(other.stale, true);
  assert.equal(other.get('u'), null);
});
