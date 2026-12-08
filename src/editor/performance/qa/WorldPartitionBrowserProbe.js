import { WorldPartitionFlight } from './WorldPartitionFlight.js';
import { PerfCounters } from './PerfCounters.js';
import { GpuVisualSampleWindow } from './GpuVisualSampleWindow.js';
import { trackedWorldResources } from './WorldVisualResources.js';

const COUNTERS = ['wpLateCellCount', 'wpVisibleHoleCount', 'wpEvictionReloadChurn', 'wpStaleResultRejected',
  'wpCancelledGenerations', 'renderPipelinesSyncGameplay', 'renderPipelinesCreatedCpuMs',
  'textureBytesUploaded', 'attributeBytesUploaded', 'streamedDrawPreparationMs', 'regionalTextureEvictions'];

export function summarizeFrameIntervals(values) {
  const sorted = values.filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const percentile = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : null;
  return { frames: sorted.length, p50Ms: percentile(.5), p95Ms: percentile(.95), p99Ms: percentile(.99),
    maxMs: sorted.at(-1) ?? null, over33Ms: sorted.filter(ms => ms > 33.33).length,
    over50Ms: sorted.filter(ms => ms > 50).length, over100Ms: sorted.filter(ms => ms > 100).length };
}

function position(editor) {
  const p = editor.viewModeController.mode === 'fly' ? editor.viewModeController.camera.position : editor.playerController.state;
  return editor.terrainView.floatingOrigin.toCanonical(p.x, p.z);
}

function sample(editor, elapsedMs) {
  const view = editor.terrainView;
  const partition = view.worldPartition;
  const enabled = partition?.config.enabled === true;
  const status = enabled ? partition.getStatus() : null;
  const memory = view.renderer.info?.memory;
  const terrain = view.getStreamingStatus();
  const focus = view.focusChunk;
  const published = Boolean(focus && view.slots.some(slot => slot.activeDescriptor?.chunkX === focus.chunkX
    && slot.activeDescriptor?.chunkZ === focus.chunkZ && slot.mesh?.visible && slot.page));
  return { elapsedMs, position: position(editor), focus: focus ? { ...focus } : null,
    published, collisionReady: editor.playerController.getStatus().collision.ready,
    inputBlocked: Boolean(editor.playerController.cutBlocked || editor.playerController.entryBlocked),
    entry: editor.playerEntry?.getState(),
    terrain: { resident: terrain.resident, loading: terrain.loading, pendingCommits: terrain.pendingCommits },
    cpu: { fixedMs: PerfCounters.get('frameFixedCpuMs'), deferredMs: PerfCounters.get('frameDeferredCpuMs'),
      maxDeferredUnitMs: PerfCounters.get('frameMaxDeferredUnitMs') },
    publicationUploadBytes: PerfCounters.get('framePublicationUploadBytes'),
    rendererBytes: Number.isFinite(memory?.total) ? memory.total : null,
    jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
    partition: status ? { trackedCells: status.trackedCells, budget: status.budget,
      scheduler: status.scheduler, resourceCache: status.resourceCache, metrics: status.metrics,
      teleportWaiters: partition.teleportWaiters.size } : null };
}

function snapshot(editor) {
  return { state: sample(editor, 0), resources: trackedWorldResources(editor),
    partitionMemory: editor.terrainView.worldPartition?.config.enabled
      ? editor.terrainView.worldPartition.getMemoryDiagnostics() : null };
}

export async function measureStreamingPhase(editor, gpuProfiler, action, { sampleMs, timeoutMs }) {
  const before = snapshot(editor);
  const counters = Object.fromEntries(COUNTERS.map(key => [key, PerfCounters.get(key)]));
  const gpu = new GpuVisualSampleWindow(gpuProfiler);
  const started = performance.now(), intervals = [], samples = [];
  let previous = null, nextSample = started, raf, timer;
  const tick = now => {
    if (previous !== null) intervals.push(now - previous);
    previous = now;
    gpu.observe();
    if (now >= nextSample) {
      samples.push(sample(editor, now - started));
      nextSample = now + sampleMs;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  let outcome, failure;
  try {
    outcome = await Promise.race([Promise.resolve().then(action), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Streaming QA phase timed out.')), timeoutMs);
    })]);
  } catch (error) {
    failure = String(error?.stack ?? error);
  } finally {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  }
  const elapsedMs = performance.now() - started;
  const counterDelta = Object.fromEntries(COUNTERS.map(key => [key, PerfCounters.get(key) - counters[key]]));
  return { elapsedMs, outcome, failure, frame: summarizeFrameIntervals(intervals), ...gpu.summary(),
    counterDelta, samples, before, after: snapshot(editor) };
}

/** Actual player input, not a sequence of synthetic position changes. */
export async function streamingPlayerMotion(editor, { durationMs, turnMs, reverseAtMs }) {
  const p = editor.playerController;
  const start = performance.now(), yaw = p.yaw, initial = position(editor);
  let last = initial, distance = 0;
  const chunks = new Set();
  p.setHarnessActive(true);
  try {
    while (performance.now() - start < durationMs) {
      const elapsed = performance.now() - start;
      const reversed = elapsed >= reverseAtMs;
      p.yaw = yaw + (elapsed < turnMs ? 2 * Math.PI * elapsed / turnMs : 2 * Math.PI)
        + (reversed ? Math.PI : 0);
      p.applyCameraState();
      p.setHarnessKeys(elapsed < turnMs ? [] : ['KeyW', 'ShiftLeft']);
      await new Promise(resolve => requestAnimationFrame(resolve));
      const next = position(editor);
      distance += Math.hypot(next.x - last.x, next.z - last.z);
      last = next;
      const focus = editor.terrainView.focusChunk;
      if (focus) chunks.add(`${focus.chunkX}:${focus.chunkZ}`);
    }
  } finally {
    p.setHarnessKeys([]);
    p.setHarnessActive(false);
  }
  return { start: initial, end: last, distance, chunks: [...chunks] };
}

export async function runPartitionQaPhase(kind, options) {
  const editor = window.__editor, qa = window.__worldVisualQa;
  if (!editor || !qa) throw new Error('Streaming QA requires the dev visual adapter.');
  const action = kind === 'cut' ? async () => {
    editor.playerController.setHarnessActive(false);
    const result = await editor.cameraCutCoordinator.cut(options.pose);
    if (result.cancelled) throw new Error('Camera cut cancelled.');
    return result;
  } : kind === 'entry' ? async () => {
    const started = performance.now();
    const timeline = [];
    let previous = null;
    while (performance.now() - started < options.timeoutMs - 1000) {
      const state = editor.playerEntry.getState();
      if (state.state !== previous) {
        timeline.push({ state: state.state, elapsedMs: performance.now() - started });
        previous = state.state;
      }
      if (state.state === 'FAILED') throw new Error(`Player entry failed: ${state.blockers.join(', ')}`);
      if (!editor.playerController.entryBlocked && !editor.playerController.cutBlocked
          && ['PLAYING', 'IDLE'].includes(state.state)) return { timeline, state };
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    throw new Error('Player entry release timed out.');
  } : kind === 'settle' ? () => qa.settle({ timeoutMs: options.timeoutMs - 1000 })
    : kind === 'motion' ? () => streamingPlayerMotion(editor, options.motion)
    : kind === 'flight' ? async () => {
      const flight = new WorldPartitionFlight(editor, options.pose, options.flight);
      qa.partitionFlight = flight;
      const timer = setTimeout(() => flight.stop(new Error('Flight route timed out.')), options.timeoutMs - 1000);
      try { return await flight.finished; }
      finally { clearTimeout(timer); if (qa.partitionFlight === flight) qa.partitionFlight = null; }
    } : null;
  if (!action) throw new Error(`Unknown streaming QA phase: ${kind}`);
  return measureStreamingPhase(editor, qa.gpuProfiler, action, options);
}
