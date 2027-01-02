/** Does something else use the graphics card? Asked while no test browser is open. */
import { spawnSync } from 'node:child_process';

const SAMPLES = 3, SAMPLE_SECONDS = 1, BUSY_PERCENT = 30, LOOK_AGAIN_SECONDS = 600,
  // The user's rule: look every 10 minutes and wait as long as it takes, but not past the end of the night.
  PATIENCE_SECONDS = Math.max(0, (Date.parse(process.env.NIGHT_RUN_STOP ?? '2027-01-02T04:15:00Z') - Date.now()) / 1000);
const sleep = (seconds) => new Promise((resolve) => { setTimeout(resolve, seconds * 1000); });

/** @returns {number | null} percent in use now, or null where the card's own tool cannot say */
function readCard() {
  const { status, stdout } = spawnSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'],
    { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  const values = status === 0 ? stdout.trim().split(/\r?\n/).map(Number).filter(Number.isFinite) : [];
  return values.length ? Math.max(...values) : null;
}

/** Waits for the card at most `patience` seconds in the whole night, so that a program left open costs some runs and not all. */
export function createGpuWatch({ say, read = readCard, wait = sleep, patience = PATIENCE_SECONDS } = {}) {
  let left = patience;
  async function busy() {
    const seen = [];
    for (let index = 0; index < SAMPLES; index++) {
      const value = read();
      if (value === null) return false;
      seen.push(value);
      await wait(SAMPLE_SECONDS);
    }
    return seen.sort((a, b) => a - b)[SAMPLES >> 1] >= BUSY_PERCENT;
  }
  return {
    busy,
    /** Whether a disturbed run is worth doing again. */
    get patient() { return left > 0; },
    /** @returns {Promise<boolean>} true if the card was still busy when patience ended */
    async untilFree() {
      let waited = false;
      while (await busy()) {
        if (left <= 0) return true;
        if (!waited) say('Something else is using the graphics card. Waiting for it to stop.');
        waited = true;
        await wait(LOOK_AGAIN_SECONDS);
        left -= LOOK_AGAIN_SECONDS;
      }
      if (waited) say('The graphics card is free again.');
      return false;
    },
  };
}
