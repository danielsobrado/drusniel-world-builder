/**
 * The page's own time in the tool's hands. `installFrameClock` runs in the page before anything else and replaces
 * requestAnimationFrame and performance.now: live, they behave as ever; held, no frame runs until `step` asks for one, at a
 * time the tool chooses. Whatever a game animates by its frame time then stands still, or moves the same way on every run.
 */
export function installFrameClock() {
  const real = { raf: window.requestAnimationFrame.bind(window), now: performance.now.bind(performance) };
  let held = false, time = 0, offset = 0, frameStarted = null, lastId = 0, waiting = new Map();
  const live = () => real.now() - offset;
  const run = (timestamp) => {
    const due = waiting;
    waiting = new Map();
    for (const callback of due.values()) {
      try { callback(timestamp); } catch (error) { reportError(error); }
    }
  };
  const pump = (timestamp) => { if (!held) run(timestamp - offset); real.raf(pump); };
  real.raf(pump);
  window.requestAnimationFrame = (callback) => { waiting.set(lastId += 1, callback); return lastId; };
  window.cancelAnimationFrame = (id) => { waiting.delete(id); };
  // Inside a moving frame time runs on, so that work with a time budget still stops when its budget is spent.
  performance.now = () => (held ? time + (frameStarted === null ? 0 : real.now() - frameStarted) : live());

  window.__frameClock = {
    hold() { if (!held) { time = live(); held = true; } },
    release() { if (held) { offset = real.now() - time; held = false; } },
    /** Runs one frame `milliseconds` after the last, and reads `read()` before the canvas is handed to the screen. */
    step(milliseconds, read = () => null) {
      if (!held) throw new Error('Hold the clock before stepping it.');
      return new Promise((resolve, reject) => {
        real.raf(() => {
          time += milliseconds;
          if (milliseconds > 0) frameStarted = real.now();
          try { run(time); resolve(read()); } catch (error) { reject(error); } finally { frameStarted = null; }
        });
      });
    },
  };
}
