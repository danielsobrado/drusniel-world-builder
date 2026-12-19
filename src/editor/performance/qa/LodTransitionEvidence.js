/**
 * Phase 0B evidence from one perf QA report: what LOD transitions add to submissions and
 * GPU time, the bytes they keep bound, and cold terrain submission timing. Pure; reads the
 * profiler frames' counter deltas and the sampled GPU frames.
 */
export const LOD_TRANSITION_EVIDENCE_VERSION = 1;
const MIN_GPU_SAMPLES = 5;

const finite = value => Number.isFinite(value) ? value : null;
const round = (value, digits = 3) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

export function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return { count: 0, mean: null, p50: null, p95: null, max: null };
  const at = q => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  return { count: sorted.length, mean: round(sorted.reduce((a, b) => a + b, 0) / sorted.length),
    p50: round(at(0.5)), p95: round(at(0.95)), max: round(sorted.at(-1)) };
}

const delta = (frame, key) => finite(frame?.countersDelta?.[key]) ?? 0;

/** Least squares of y on x; null without spread in x. */
export function linearFit(points) {
  const n = points.length;
  if (n < 2) return null;
  let sx = 0, sy = 0;
  for (const [x, y] of points) { sx += x; sy += y; }
  const mx = sx / n, my = sy / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of points) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r: syy === 0 ? null : sxy / Math.sqrt(sxx * syy), n };
}

/** Pairs each GPU sample with the profiler frame that has its timestamp. */
export function joinGpuSamples(frames, gpuSamples) {
  const byTimestamp = new Map(frames.map(frame => [frame.timestamp, frame]));
  return (gpuSamples ?? []).flatMap(sample => {
    const frame = byTimestamp.get(sample.timestamp);
    return frame && Number.isFinite(sample.totalMs) ? [{ frame, gpuMs: sample.totalMs }] : [];
  });
}

/**
 * GPU time with and without transition extras in the frame. An observational estimate:
 * transitions coincide with camera motion and streaming, so read it next to the route.
 */
export function incrementalGpuCost(frames, gpuSamples) {
  const joined = joinGpuSamples(frames, gpuSamples);
  const extra = joined.filter(({ frame }) => delta(frame, 'lodTransitionExtraTriangles') > 0);
  const steady = joined.filter(({ frame }) => delta(frame, 'lodTransitionExtraTriangles') === 0);
  const fit = linearFit(joined.map(({ frame, gpuMs }) => [delta(frame, 'lodTransitionExtraTriangles') / 1e6, gpuMs]));
  const enough = extra.length >= MIN_GPU_SAMPLES && steady.length >= MIN_GPU_SAMPLES;
  const transitioning = distribution(extra.map(item => item.gpuMs));
  const quiet = distribution(steady.map(item => item.gpuMs));
  return { samples: joined.length, transitioningSamples: extra.length, steadySamples: steady.length,
    transitioningGpuMs: transitioning, steadyGpuMs: quiet,
    medianDeltaGpuMs: enough ? round(transitioning.p50 - quiet.p50) : null,
    msPerMillionExtraTriangles: enough && fit ? round(fit.slope) : null,
    fitCorrelation: enough && fit ? round(fit.r) : null,
    reason: enough ? null : `needs ${MIN_GPU_SAMPLES} GPU samples with and without transition extras`,
    scope: 'sampled WebGPU render passes against direct-submission transition extras; observational' };
}

export function transitionSubmissions(frames) {
  const measured = frames.filter(frame => frame.dt > 0 && frame.countersDelta);
  const series = key => measured.map(frame => delta(frame, key));
  const active = measured.filter(frame => delta(frame, 'lodTransitionExtraTriangles') > 0).length;
  return { frames: measured.length, framesWithExtras: active,
    extraTriangles: distribution(series('lodTransitionExtraTriangles')),
    extraDraws: distribution(series('lodTransitionExtraDraws')),
    outgoingTriangles: distribution(series('lodTransitionOutgoingTriangles')),
    zeroFadeTriangles: distribution(series('lodDirectZeroFadeTriangles')),
    directTriangles: distribution(series('lodDirectTriangles')),
    pinnedBytes: distribution(series('lodTransitionPinnedBytes')),
    scope: 'direct instanced draws across passes; rows fading out or at zero fade; indirect draws unmeasured' };
}

export function coldTerrainSubmission(frames) {
  let cold = 0, coldMs = 0, warm = 0, warmMs = 0, worstFrame = null;
  for (const frame of frames) {
    const frameCold = delta(frame, 'terrainColdSubmissionCpuMs');
    cold += delta(frame, 'terrainColdSubmissions');
    coldMs += frameCold;
    warm += delta(frame, 'terrainWarmSubmissions');
    warmMs += delta(frame, 'terrainWarmSubmissionCpuMs');
    if (frameCold > 0 && (!worstFrame || frameCold > worstFrame.coldCpuMs)) {
      worstFrame = { frameIndex: frame.index, dtMs: round(frame.dt), coldCpuMs: round(frameCold),
        coldSubmissions: delta(frame, 'terrainColdSubmissions') };
    }
  }
  return { coldSubmissions: cold, coldCpuMs: round(coldMs),
    meanColdCpuMs: cold ? round(coldMs / cold) : null, meanWarmCpuMs: warm ? round(warmMs / warm) : null,
    worstFrame, scope: 'CPU time of terrain-slot submissions in the measured window; first draw of a slot geometry is cold' };
}

export function buildLodTransitionEvidence(frames, gpuSamples = []) {
  return { version: LOD_TRANSITION_EVIDENCE_VERSION,
    submissions: transitionSubmissions(frames),
    incrementalGpu: incrementalGpuCost(frames, gpuSamples),
    coldTerrain: coldTerrainSubmission(frames) };
}
