import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { replaceReportFile, writeVegetationReport } from '../scripts/lib/vegetation-lab-report-write.mjs';

const failure = code => Object.assign(new Error(code), { code });

test('temporary sharing violations are retried with bounded backoff', async () => {
  let attempts = 0;
  const delays = [];
  await replaceReportFile('from', 'to', {
    move: async (from, to) => {
      assert.equal(from, 'from');
      assert.equal(to, 'to');
      if (++attempts <= 2) throw failure('EPERM');
    },
    wait: async ms => { delays.push(ms); },
  });
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [25, 50]);
});

test('persistent locks fail without deleting the old report; non-lock failures are not retried', async () => {
  let attempts = 0;
  await assert.rejects(replaceReportFile('from', 'to', {
    move: async () => { attempts++; throw failure('EBUSY'); },
    wait: async () => {},
  }), { code: 'EBUSY' });
  assert.equal(attempts, 7);
  await assert.rejects(replaceReportFile('from', 'to', {
    move: async () => { throw failure('ENOSPC'); },
    wait: async () => { assert.fail('Unexpected retry'); },
  }), { code: 'ENOSPC' });
});

test('successful report replacement preserves JSON and leaves no temporary files', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'vegetation-report-'));
  try {
    const file = path.join(directory, 'report.json');
    await writeVegetationReport(file, { status: 'running' });
    await writeVegetationReport(file, { status: 'captured', captures: [1, 2] });
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { status: 'captured', captures: [1, 2] });
    assert.deepEqual(await readdir(directory), ['report.json']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
