import { PerfCounters } from './PerfCounters.js';

export function materialBindingTelemetryRequested() {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('materialBindingTelemetry') === '1';
}

/** Time only the reader; disabled instrumentation returns the original function. */
export function instrumentMaterialBinding(category, read, enabled = materialBindingTelemetryRequested(), now = () => performance.now()) {
  if (!enabled) return read;
  const calls = `materialBinding.${category}.calls`;
  const cpuMs = `materialBinding.${category}.cpuMs`;
  return function (...args) {
    const started = now();
    try {
      return read.apply(this, args);
    } finally {
      const elapsed = now() - started;
      PerfCounters.inc(calls);
      if (Number.isFinite(elapsed) && elapsed >= 0) PerfCounters.inc(cpuMs, elapsed);
    }
  };
}
