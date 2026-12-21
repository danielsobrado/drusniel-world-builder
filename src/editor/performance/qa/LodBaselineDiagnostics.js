import { LOD_DIRECT_SUBMISSION_COUNTERS } from '../../../render/LodDirectSubmissionDiagnostics.js';
import { CONTINUOUS_LOD_COUNTERS } from '../../stylized/lod/continuousLodTransition.js';

const LAYERS = Object.freeze({ tree: 'treeView', rock: 'rockView', bush: 'bushView' });
const INTERVAL_MS = 100;
const MAX_SAMPLES = 1200;

export const LOD_BASELINE_COUNTERS = Object.freeze([
  'sceneryLodHandoffDeferred', 'sceneryLodHandoffDrawsReady',
  'sceneryLodHandoffTimeouts', 'sceneryLodHandoffAbandonedDraws',
  'stylizedInstancesDroppedByCapacity', 'sceneryPublicationCommits',
  'sceneryPublicationQueuedBytes', 'scenerySliceUploadedBytes',
  'scenerySliceGpuCopyBytes', 'initialInstanceSlicedBytes',
  'attributeBytesUploaded', 'stylizedInstanceRowsCompared', 'sceneryDitherQueuedBytes',
  'sceneryLodHandoffLeaseMs', 'sceneryLodHandoffLeases', 'sceneryDitherGpuCopyBytes',
  'sceneryLodHandoffReadyWaitMs',
  'treeManifestReadyLatencyTotalMs', 'treeManifestReadyCount',
  'auxiliaryPendingDrawsHidden', ...LOD_DIRECT_SUBMISSION_COUNTERS, ...CONTINUOUS_LOD_COUNTERS,
]);

function describe(state, now) {
  const bands = state.representations?.filter(rep => rep.band !== 'culled' && rep.fade > Number.EPSILON)
    .map(rep => rep.band) ?? [];
  const pending = Boolean(state.waitingForData);
  return { target: state.target, bands, pending, transitioning: !state.complete && !pending,
    overlap: bands.length > 1, ageMs: Number.isFinite(state.startedAt) ? Math.max(0, now - state.startedAt) : null,
    awaitingPublication: state.awaitingPublication === true };
}

/** Planner state, not proof of published draws or pixel coverage. */
export function lodCellDiagnostics(surface, key, now) {
  return Object.fromEntries(Object.entries(LAYERS).map(([layer, property]) => {
    const state = surface?.[property]?.chunkLodStates?.get(key);
    return [layer, state ? describe(state, now) : null];
  }));
}

export function sampleLodPlans(surface, now, previous = new Map(), next = new Map()) {
  const layers = {};
  for (const [layer, property] of Object.entries(LAYERS)) {
    const states = surface?.[property]?.chunkLodStates;
    let nextLayer = next.get(layer);
    if (!nextLayer) { nextLayer = new Map(); next.set(layer, nextLayer); }
    nextLayer.clear();
    if (!(states instanceof Map)) { layers[layer] = null; continue; }
    const previousLayer = previous.get(layer);
    const result = { chunks: states.size, transitioning: 0, overlapping: 0, pendingData: 0,
      maxPendingDataAgeMs: null, observedReversals: 0, targets: {},
      // Continuous pairs not yet carried by a committed publication (plan 1D).
      pendingPublication: 0, maxPendingPublicationAgeMs: null };
    for (const [key, state] of states) {
      const old = previousLayer?.get(key);
      if (old && !old.complete && !old.waitingForData && old.from !== old.target
        && state.target === old.from && state.target !== old.target) result.observedReversals++;
      // A continuous pair keeps from/target while reversing; only its goal turns.
      else if (old?.continuous && state.continuous && !state.complete && old.from === state.from
        && old.target === state.target && old.goal !== state.goal) result.observedReversals++;
      nextLayer.set(key, state);
      result.targets[state.target] = (result.targets[state.target] ?? 0) + 1;
      if (!state.complete && !state.waitingForData) result.transitioning++;
      let visibleBands = 0;
      for (const rep of state.representations ?? []) {
        if (rep.band !== 'culled' && rep.fade > Number.EPSILON) visibleBands++;
      }
      if (visibleBands > 1) result.overlapping++;
      if (state.awaitingPublication && !state.complete) {
        result.pendingPublication++;
        if (Number.isFinite(state.awaitingSince)) result.maxPendingPublicationAgeMs = Math.max(result.maxPendingPublicationAgeMs ?? 0, now - state.awaitingSince, 0);
      }
      if (state.waitingForData) {
        result.pendingData++;
        if (Number.isFinite(state.startedAt)) result.maxPendingDataAgeMs = Math.max(result.maxPendingDataAgeMs ?? 0, now - state.startedAt, 0);
      }
    }
    layers[layer] = result;
  }
  return { layers, next };
}

const finite = value => Number.isFinite(value) ? value : null;

/** Whole-renderer accounting at the end of a frame, not incremental LOD cost. */
export function lodRendererFrame(renderer) {
  const info = renderer?.info;
  return { draws: finite(info?.render?.drawCalls ?? info?.render?.calls),
    triangles: finite(info?.render?.triangles), bytes: finite(info?.memory?.total) };
}

export class LodBaselineDiagnostics {
  constructor() { this.reset(); }
  reset() {
    this.previous = new Map();
    this.scratch = new Map();
    this.samples = [];
    this.nextAt = -Infinity;
    this.dropped = 0;
  }
  sample(surface, now, frameIndex) {
    if (now < this.nextAt) return;
    this.nextAt = now + INTERVAL_MS;
    if (this.samples.length >= MAX_SAMPLES) { this.dropped++; return; }
    const start = performance.now();
    const { layers, next } = sampleLodPlans(surface, now, this.previous, this.scratch);
    this.scratch = this.previous;
    this.previous = next;
    const info = surface?.terrainView?.renderer?.info;
    const sample = { frameIndex, timestampMs: now, layers,
      rendererAccountedBytes: Number.isFinite(info?.memory?.total) ? info.memory.total : null,
      samplingCpuMs: performance.now() - start };
    this.samples.push(sample);
  }
  report(frames) {
    const counters = {};
    for (const key of LOD_BASELINE_COUNTERS) {
      let present = false, total = 0;
      for (const frame of frames) {
        const delta = frame.countersDelta?.[key];
        if (Number.isFinite(delta)) { present = true; total += delta; }
      }
      counters[key] = present ? total : null;
    }
    const sampleCpuByFrame = new Map(this.samples.map(sample => [sample.frameIndex, sample.samplingCpuMs]));
    const hitchCallbackFrames = frames.flatMap((frame, index) => {
      if (!frame.hitch || frame.dt <= 0) return [];
      // RAF dt ends at this callback, so the prior callback is the one that could have delayed it.
      const candidate = frames[index - 1];
      const preceding = candidate?.index === frame.index - 1 ? candidate : null;
      return [{ hitchFrame: frame.index, precedingFrame: preceding?.index ?? null,
        precedingPhases: preceding?.phases ?? null,
        precedingSamplerMs: preceding ? sampleCpuByFrame.get(preceding.index) ?? null : null }];
    });
    return { version: 3, sampleIntervalMs: INTERVAL_MS, droppedSamples: this.dropped,
      scope: 'planned exterior scenery chunks; not published geometry', counters,
      handoffMeanReadyWaitMs: counters.sceneryLodHandoffDrawsReady > 0 && counters.sceneryLodHandoffReadyWaitMs !== null
        ? counters.sceneryLodHandoffReadyWaitMs / counters.sceneryLodHandoffDrawsReady : null,
      hitchCallbackFrames,
      directSubmissionScope: counters.lodDirectDraws === null ? null
        : 'CPU-known direct instanced mesh draws across render passes; excludes indirect and compute impostor submissions; not incremental transition cost',
      unavailable: ['transitionExtraTriangles', 'transitionExtraDraws', 'transitionPinnedBytes',
        'fadeOnlyUploadBytes', 'gpuReadinessAgeMs', 'visibleMissingCoverage'],
      rendererFrames: frames.filter(frame => frame.dt > 0 && frame.counters).map(frame => ({
        frameIndex: frame.index, dtMs: frame.dt, ...frame.counters,
      })),
      samples: this.samples.slice() };
  }
}
