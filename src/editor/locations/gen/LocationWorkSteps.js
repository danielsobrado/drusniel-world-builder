const yieldTask = () => new Promise(resolve => setTimeout(resolve, 0));

export function finishLocationSteps(iterator) {
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

/** Work done for each millisecond a pause took, and the longest slice that may give. */
const WORK_PER_PAUSE = 2;
const LONGEST_SLICE_MS = 200;

/**
 * Keep one iterator and its global data alive across task boundaries.
 *
 * `sliceMs` is the shortest slice. A pause lets the game draw a frame of the world behind
 * the loading screen, which on a slow machine takes many times that: fixed 4 ms slices left
 * a city's lighting a tenth of the time, and a player waiting for minutes. So a slice grows
 * with the pause before it. A step that yields a promise is given what it resolves to.
 */
export async function runLocationSteps(iterator, sliceMs, {
  signal, clock = () => performance.now(), pause = yieldTask, onYield = () => {},
} = {}) {
  let completed = false;
  try {
    let started = clock();
    let budget = sliceMs;
    let answer;
    for (;;) {
      signal?.throwIfAborted();
      const step = iterator.next(answer);
      answer = undefined;
      if (step.done) {
        completed = true;
        return step.value;
      }
      if (typeof step.value?.then === 'function') {
        answer = await step.value;
        started = clock();
        continue;
      }
      if (clock() - started >= budget) {
        onYield();
        const paused = clock();
        await pause();
        started = clock();
        budget = Math.max(sliceMs, Math.min(LONGEST_SLICE_MS, (started - paused) * WORK_PER_PAUSE));
      }
    }
  } finally {
    if (!completed) iterator.return?.();
  }
}
