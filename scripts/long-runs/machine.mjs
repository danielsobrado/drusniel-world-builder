/** What the PC does during a run: is the graphics card free, and how fast does the processor run. */
import { spawn, spawnSync } from 'node:child_process';

const SAMPLES = 3, SAMPLE_MS = 1000, BUSY_PERCENT = 30, LOOK_AGAIN_MS = 60_000, PATIENCE_MS = 3_600_000, SPEED_SECONDS = 5;
export const sleep = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

/** Ends a program these scripts started, with what that program started. */
export function endProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', `${child.pid}`, '/T', '/F']);
  else child.kill();
}

/** Percent of the card in use now, or 0 where its own tool cannot say. */
function readCard() {
  const { status, stdout } = spawnSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  return status === 0 ? Math.max(0, ...stdout.trim().split(/\r?\n/).map(Number).filter(Number.isFinite)) : 0;
}

/** Does something else use the graphics card? Asked while no test browser is open. */
export async function cardBusy() {
  const seen = [];
  for (let index = 0; index < SAMPLES; index++) { seen.push(readCard()); await sleep(SAMPLE_MS); }
  return seen.sort((a, b) => a - b)[SAMPLES >> 1] >= BUSY_PERCENT;
}

/** Waits an hour at most for the card. */
export async function waitForCard(say) {
  for (let waited = 0; await cardBusy(); waited += LOOK_AGAIN_MS) {
    if (waited >= PATIENCE_MS) throw new Error('something else has used the graphics card for an hour');
    if (!waited) say('Something else is using the graphics card. Waiting for it to stop.');
    await sleep(LOOK_AGAIN_MS);
  }
}

/** Reads the processor's speed every few seconds, in percent of its rated one. Windows only. @returns {() => number} ends it and gives the mean */
export function watchProcessor() {
  if (process.platform !== 'win32') return () => NaN;
  const script = `while ($true) { (Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'").PercentProcessorPerformance; Start-Sleep ${SPEED_SECONDS} }`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  let text = '';
  child.stdout.on('data', (data) => { text += data; });
  child.on('error', () => {});
  return () => {
    endProcess(child);
    const values = text.trim().split(/\s+/).map(Number).filter((value) => value > 0);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : NaN;
  };
}
