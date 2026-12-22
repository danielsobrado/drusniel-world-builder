/** The replay a look capture uses, and the short one it is measured against. */
export const REPLAY_SECONDS = 4;
export const SHORT_REPLAY_SECONDS = 1;

/**
 * Whether a shot needs its fixed waits, from the scene that is already settled: the same view without
 * the wait, after a short replay, and once more exactly as captured. The last is the shot's own noise;
 * a wait whose image differs no more than that changes nothing.
 */
export async function probeWaits({ reference, withoutWait, capture, replay, wait, compare, now = Date.now }) {
  const noWait = await compare(reference, withoutWait);
  const again = async (seconds, suffix) => {
    const started = now();
    await replay(seconds);
    const replayMs = now() - started;
    await wait();
    return { replayMs, ...await compare(reference, await capture(suffix)) };
  };
  return { noWait, shortReplay: await again(SHORT_REPLAY_SECONDS, 'short-replay'), repeat: await again(REPLAY_SECONDS, 'repeat') };
}
