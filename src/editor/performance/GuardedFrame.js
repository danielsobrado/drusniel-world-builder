// A throw in one subsystem's update used to end the frame before the draw, and
// three.js keeps scheduling frames, so the same error fired every frame and the
// picture froze. The guard still draws and closes the frame's budgets, and
// reports each distinct error once instead of at the display's refresh rate.

/** Log each distinct error once; a bounded set, so a varying message cannot grow it forever. */
export function createFrameErrorReporter(log = (...args) => console.error(...args), limit = 50) {
  const seen = new Set();
  return (error) => {
    // Message and throw site only: the frames below it differ with whoever called the frame.
    const key = error?.stack ? error.stack.split('\n', 2).join('\n') : String(error);
    if (seen.has(key) || seen.size >= limit) return;
    seen.add(key);
    log('World frame failed; it was still drawn.', error);
  };
}

/**
 * Run one frame as `frame(timestamp, state)`. The frame sets `state.worldFrame` once
 * it is a world frame, and `state.rendered` / `state.finished` just before it draws
 * and closes it, so recovery never repeats a step that already ran (or threw itself).
 * `recovery.state` is reused, so a healthy frame allocates nothing.
 */
export function runGuardedFrame(frame, timestamp, recovery) {
  const state = recovery.state ??= { worldFrame: false, rendered: false, finished: false };
  state.worldFrame = false; state.rendered = false; state.finished = false;
  try {
    frame(timestamp, state);
  } catch (error) {
    recovery.report(error);
    if (!state.worldFrame) return state;
    if (!state.rendered) recover(state, 'rendered', recovery.render, recovery.report);
    if (!state.finished) recover(state, 'finished', recovery.finish, recovery.report);
  }
  return state;
}

function recover(state, done, step, report) {
  state[done] = true;
  try { step(); } catch (error) { report(error); }
}
