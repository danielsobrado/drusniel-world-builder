const MAX_RETAINED_ENTRIES = 16;
const MAX_SCRIPTS_PER_ENTRY = 3;

function round(value, digits = 3) {
  if (!Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function summarizeScripts(scripts) {
  if (!Array.isArray(scripts) || scripts.length === 0) return [];
  return [...scripts]
    .filter(script => script && Number.isFinite(script.duration))
    .sort((left, right) => right.duration - left.duration)
    .slice(0, MAX_SCRIPTS_PER_ENTRY)
    .map(script => ({
      invoker: script.invoker ?? null,
      invokerType: script.invokerType ?? null,
      sourceURL: script.sourceURL ?? null,
      durationMs: round(script.duration),
    }));
}

export function isLongAnimationFrameSupported(Observer = globalThis.PerformanceObserver) {
  return typeof Observer === 'function'
    && Array.isArray(Observer.supportedEntryTypes)
    && Observer.supportedEntryTypes.includes('long-animation-frame');
}

/**
 * Optional Long Animation Frames (LoAF) observer for PerfQaHarness.
 * Feature-detected and silent on runtimes without LoAF support.
 */
export class LongAnimationFrameObserver {
  constructor(options = {}) {
    const hasCustomCtor = 'PerformanceObserverCtor' in options || 'Observer' in options;
    const Observer = hasCustomCtor
      ? (options.PerformanceObserverCtor ?? options.Observer)
      : globalThis.PerformanceObserver;
    this.Observer = Observer;
    this.supported = isLongAnimationFrameSupported(Observer);
    this.observer = null;
    this.active = false;
    this.reset();
  }

  reset() {
    this.count = 0;
    this.maxDurationMs = 0;
    this.totalDurationMs = 0;
    this.totalBlockingDurationMs = 0;
    this.entries = [];
  }

  start() {
    if (!this.supported || this.active) return false;
    this.active = true;
    try {
      this.observer = new this.Observer((list) => {
        if (!this.active) return;
        for (const entry of list.getEntries()) {
          this.recordEntry(entry);
        }
      });
      this.observer.observe({ type: 'long-animation-frame', buffered: false });
      return true;
    } catch {
      this.active = false;
      this.observer = null;
      return false;
    }
  }

  recordEntry(entry) {
    const duration = Number.isFinite(entry?.duration) ? Math.max(0, entry.duration) : 0;
    const blocking = Number.isFinite(entry?.blockingDuration) ? Math.max(0, entry.blockingDuration) : 0;
    this.count += 1;
    this.totalDurationMs += duration;
    this.totalBlockingDurationMs += blocking;
    if (duration > this.maxDurationMs) this.maxDurationMs = duration;

    const record = {
      startTime: round(entry?.startTime, 2),
      durationMs: round(duration),
      blockingDurationMs: round(blocking),
      renderStart: round(entry?.renderStart, 2),
      styleAndLayoutStart: round(entry?.styleAndLayoutStart, 2),
      scripts: summarizeScripts(entry?.scripts),
    };
    if (this.entries.length < MAX_RETAINED_ENTRIES) {
      this.entries.push(record);
    } else {
      let minIndex = 0;
      for (let i = 1; i < this.entries.length; i += 1) {
        if ((this.entries[i].durationMs ?? 0) < (this.entries[minIndex].durationMs ?? 0)) {
          minIndex = i;
        }
      }
      if ((record.durationMs ?? 0) > (this.entries[minIndex].durationMs ?? 0)) {
        this.entries[minIndex] = record;
      }
    }
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    try {
      const pending = this.observer?.takeRecords?.() ?? [];
      for (const entry of pending) this.recordEntry(entry);
    } catch {
      // Ignore observer teardown issues in synthetic environments.
    }
    this.observer?.disconnect?.();
    this.observer = null;
  }

  report() {
    return Object.freeze({
      supported: this.supported,
      count: this.count,
      maxDurationMs: round(this.maxDurationMs),
      totalDurationMs: round(this.totalDurationMs),
      totalBlockingDurationMs: round(this.totalBlockingDurationMs),
      entries: Object.freeze(this.entries.slice()),
    });
  }

  summarize() {
    return this.report();
  }

  dispose() {
    this.stop();
  }
}
