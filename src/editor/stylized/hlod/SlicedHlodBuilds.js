// HLOD cluster builders sample far, non-resident terrain on the main thread; a
// first sample in a fresh block costs milliseconds, so one cluster used to block
// a frame for ~100 ms. Builders are generators that yield after each sample and
// are stepped here from a view's budgeted advance().

/** Run a build generator to completion (tests, and callers without a frame budget). */
export function drainSteps(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export class SlicedHlodBuilds {
  constructor({ now = () => performance.now() } = {}) {
    this.now = now;
    this.jobs = new Map();
  }

  get size() { return this.jobs.size; }

  /** Resolves `{ value, cpuMs }` once advance() has stepped `steps` to completion. */
  run(key, steps) {
    this.cancel(key); // a replaced job would otherwise never settle and leak its caller's build slot
    return new Promise((resolve, reject) => {
      this.jobs.set(key, { steps, resolve, reject, cpuMs: 0 });
    });
  }

  /** Resolves a dropped build with no value, so its awaiting caller unwinds. */
  cancel(key) {
    const job = this.jobs.get(key);
    if (!job) return;
    this.jobs.delete(key);
    job.resolve({ value: null, cpuMs: job.cpuMs });
  }

  cancelAll() {
    for (const key of [...this.jobs.keys()]) this.cancel(key);
  }

  /**
   * Steps builds until `shouldYield()`; false when the frame ran out first. One step
   * (one terrain sample) always runs, so builds still progress on a saturated frame.
   */
  advance(shouldYield) {
    let stepped = false;
    for (const [key, job] of this.jobs) {
      const started = this.now();
      try {
        while (!stepped || !shouldYield()) {
          stepped = true;
          const step = job.steps.next();
          if (!step.done) continue;
          this.jobs.delete(key);
          job.cpuMs += this.now() - started;
          job.resolve({ value: step.value, cpuMs: job.cpuMs });
          break;
        }
      } catch (error) {
        this.jobs.delete(key);
        job.reject(error);
        continue;
      }
      if (this.jobs.get(key) === job) job.cpuMs += this.now() - started;
      if (shouldYield()) return false;
    }
    return true;
  }
}
