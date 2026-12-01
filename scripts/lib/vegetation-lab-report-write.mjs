import { randomUUID } from 'node:crypto';
import { writeFile, rename, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RETRY_DELAYS_MS = Object.freeze([25, 50, 100, 200, 400, 800]);

export async function replaceReportFile(from, to, { move = rename, wait = delay } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      await move(from, to);
      return;
    } catch (error) {
      if (!RETRYABLE.has(error.code) || attempt >= RETRY_DELAYS_MS.length) throw error;
      await wait(RETRY_DELAYS_MS[attempt]);
    }
  }
}

export async function writeVegetationReport(file, report) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    await replaceReportFile(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
