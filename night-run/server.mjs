/** The game server of the night run: one frozen commit, always on the same port, and never anyone else's. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const PORT = 5271, NOTE = 'tmp/pc-run/server.json', READY_TRIES = 90, READY_SECONDS = 2, ANSWER_MS = 5000;
export const url = `http://127.0.0.1:${PORT}/`;
const sleep = (seconds) => new Promise((resolve) => { setTimeout(resolve, seconds * 1000); });

/** Ends a program these scripts started, with what that program started. */
export function endProcess(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', `${pid}`, '/T', '/F']);
  else { try { process.kill(-pid, 'SIGTERM'); } catch { /* it has ended by itself */ } }
}
/** The commit being served, 'other' if something else answers, or null. */
async function served() {
  try { return (await (await fetch(`${url}__worldVisualSource`, { signal: AbortSignal.timeout(ANSWER_MS) })).json()).sourceSha ?? 'other'; }
  catch (error) { return error.cause?.code === 'ECONNREFUSED' ? null : 'other'; }
}
/** Ends a server that an earlier run left behind. False if the port belongs to something else. */
export async function freePort() {
  const sha = await served();
  if (!sha) return true;
  let note = null;
  try { note = JSON.parse(fs.readFileSync(NOTE, 'utf8')); } catch { /* none of ours ran */ }
  if (note?.sha !== sha) return false;
  endProcess(note.pid);
  await sleep(READY_SECONDS);
  return !(await served());
}

/** @param {string} sha @param {(args: string[]) => import('node:child_process').ChildProcess} start */
export function createServer(sha, start) {
  let child = null;
  const stop = () => { if (child && child.exitCode === null && !child.signalCode) endProcess(child.pid); };
  return {
    stop,
    async keep() {
      if (await served() === sha) return;
      stop();
      child = start(['scripts/serve-world-visual-snapshot.mjs', sha, `${PORT}`]);
      fs.writeFileSync(NOTE, JSON.stringify({ sha, pid: child.pid }));
      for (let tries = 0; tries < READY_TRIES; tries++) {
        await sleep(READY_SECONDS);
        if (await served() === sha) return;
      }
      throw new Error('the game did not start; see server.log');
    },
  };
}
