// P11 stability, pressure and budgets (10-performance, "Stability", "Incremental budgets
// and failure order"): history reprojection rules for existing temporal consumers,
// complementary LOD handoff, the pressure ladder with its recovery rule, and the GPU
// allowance arithmetic.

/** Previous render position of a static point across an origin rebase. */
export function previousRenderPosition(current, currentOrigin, previousOrigin) {
  return current.map((c, i) => c + currentOrigin[i] - previousOrigin[i]);
}

/** Reasons that zero the history for a pixel; an empty list keeps it. */
export function historyRejections(s) {
  const reasons = [];
  for (const key of ['worldChanged', 'deviceChanged', 'projectionChanged', 'resolutionChanged', 'cameraCut',
    'invalidOrigin', 'untrackedReplacement', 'materialGeneration', 'roomSwitch', 'staleMotion']) {
    if (s[key]) reasons.push(key);
  }
  if (!(s.clipW > 0)) reasons.push('w');
  if (s.uv && (s.uv[0] < 0 || s.uv[0] > 1 || s.uv[1] < 0 || s.uv[1] > 1)) reasons.push('uv');
  if (s.zPred !== undefined && Math.abs(s.zPred - s.zHistory) > Math.max(0.02, 0.01 * s.zPred)) reasons.push('depth');
  if (s.normalDot !== undefined && s.normalDot < 0.85) reasons.push('normal');
  if (s.alphaChange !== undefined && s.alphaChange > 0.15) reasons.push('alpha');
  if (s.missing) reasons.push('missing');
  return reasons;
}

export const REACTIVE = Object.freeze({ spark: 1, disocclusion: 1, provisionalSwap: 1, movingLeaves: 0.75, water: 0.5, stable: 0 });

/** History weight .90·exp(-motion/24)·(1 - reactive) with the strongest active response. */
export function historyWeight(motionPixels, reactiveKinds = ['stable']) {
  const reactive = Math.max(...reactiveKinds.map(k => REACTIVE[k] ?? 0));
  return 0.9 * Math.exp(-motionPixels / 24) * (1 - reactive);
}

/** Clamp history to the current 3×3 component range, after re-exposure. */
export function resolveHistory(current, history, neighbourhood, weight, exposureRatio = 1) {
  const lo = [0, 1, 2].map(c => Math.min(...neighbourhood.map(p => p[c])));
  const hi = [0, 1, 2].map(c => Math.max(...neighbourhood.map(p => p[c])));
  const clamped = history.map((h, c) => Math.min(hi[c], Math.max(lo[c], h * exposureRatio)));
  return current.map((v, c) => v + (clamped[c] - v) * weight);
}

/** Complementary stochastic handoff: the source survives u ≥ fade, the replacement u < fade. */
export function lodHandoff(u, fade, replacementAvailable = true) {
  if (!replacementAvailable) return { source: true, replacement: false };
  return { source: u >= fade, replacement: u < fade };
}

export const PRESSURE_LADDER = Object.freeze([
  'evictUnpinnedPages', 'cancelInvisibleStaged', 'dropLiveCube', 'dropMicrodetail',
  'dropReliefHighTier', 'reduceFogSamples', 'halveCosmeticCapacity', 'verifiedOldPath',
]);

export class PressureLadder {
  constructor({ memoryLimit, recoveryFrames = 120, recoveryFraction = 0.75 } = {}) {
    Object.assign(this, { memoryLimit, recoveryFrames, recoveryFraction });
    this.step = 0;
    this.calmFrames = 0;
    this.frozen = false;
  }

  /** Feed one frame; returns the active steps. A frozen (fixed-tier A/B) ladder reports forced loss instead. */
  frame(memoryBytes, schedulerHeadroom = true, applicable = () => true) {
    if (memoryBytes > this.memoryLimit) {
      this.calmFrames = 0;
      if (this.frozen) return { steps: this.active(applicable), forcedLoss: true };
      if (this.step < PRESSURE_LADDER.length) this.step += 1;
      while (this.step < PRESSURE_LADDER.length && !applicable(PRESSURE_LADDER[this.step - 1])) this.step += 1;
    } else if (memoryBytes < this.recoveryFraction * this.memoryLimit && schedulerHeadroom) {
      this.calmFrames += 1;
      if (this.calmFrames >= this.recoveryFrames && this.step > 0) {
        this.step -= 1;
        this.calmFrames = 0;
      }
    } else {
      this.calmFrames = 0;
    }
    return { steps: this.active(applicable), forcedLoss: false };
  }

  active(applicable) {
    return PRESSURE_LADDER.slice(0, this.step).filter(applicable);
  }
}

export const CATEGORY_CEILINGS_MS = Object.freeze({
  samplingAndResponse: 0.5, conditions: 0.3, spatialLightingAndPlants: 0.7, atmosphere: 0.6, relief: 0.5, reflections: 0.6, vfx: 0.3,
});

/** Allowed GPU increase: max(0, min(3.50, 1000/hz - controlP95)). */
export function allowedGpuIncreaseMs(controlP95Ms, hz = 60) {
  const total = Object.values(CATEGORY_CEILINGS_MS).reduce((a, b) => a + b, 0);
  return Math.max(0, Math.min(total, 1000 / hz - controlP95Ms));
}
