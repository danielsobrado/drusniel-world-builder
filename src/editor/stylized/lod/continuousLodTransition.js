import { PerfCounters } from '../../performance/qa/PerfCounters.js';

/**
 * Continuous LOD transition state (LOD Phase 1, `continuousLodTransitions`).
 *
 * The legacy `advanceLodTransition` restarts a full fade on every retarget and snaps a
 * partial fade to its dominant band. This primitive keeps one fixed physical pair instead:
 *
 * - `from` (A) draws with the outgoing mask and fade `1 - coverage`; `target` (B) with the
 *   incoming mask and fade `coverage`. The orientation of each band never changes while
 *   the pair is active, so a reversal keeps every pixel's mask.
 * - `goal` is the endpoint the pair travels to (`from` or `target`); a reversal changes
 *   only `goal` and the time anchor, never `coverage` at the reversal timestamp.
 * - `desired` is the latest selected band. A third band never overlaps: the pair bridges
 *   to its nearest endpoint (a tie keeps the current goal), then starts a new pair toward
 *   the latest desired band. Intermediate intents are coalesced, never queued.
 * - Coverage advances by elapsed time over the layer's current duration, so a duration
 *   change applies prospectively. A repeated or backwards timestamp, or a non-finite
 *   one, advances nothing; a backwards clock re-anchors so time is never spent twice.
 *
 * `from`, `target`, `complete`, `startedAt` and `representations` keep their legacy
 * meaning for readers (diagnostics, object hierarchy): the active pair, its start time,
 * whether it has settled, and what to draw.
 */

const COUNTER_REVERSALS = 'lodTransitionReversals';
const COUNTER_BRIDGES = 'lodTransitionBridges';
const COUNTER_COALESCED = 'lodTransitionCoalesced';
const COUNTER_PAIRS = 'lodTransitionPairsStarted';

export const CONTINUOUS_LOD_COUNTERS = Object.freeze([
  COUNTER_REVERSALS, COUNTER_BRIDGES, COUNTER_COALESCED, COUNTER_PAIRS,
]);

function representation(band, fade, ditherDirection) {
  return Object.freeze({ band, fade, ditherDirection });
}

function settled(band, timestamp, startedAt = timestamp) {
  return {
    continuous: true,
    from: band,
    target: band,
    desired: band,
    goal: band,
    coverage: 1,
    startedAt,
    updatedAt: timestamp,
    complete: true,
    representations: Object.freeze([representation(band, 1, 1)]),
  };
}

function pair(from, target, desired, goal, coverage, startedAt, updatedAt) {
  return {
    continuous: true,
    from,
    target,
    desired,
    goal,
    coverage,
    startedAt,
    updatedAt,
    complete: false,
    representations: Object.freeze([
      representation(from, 1 - coverage, -1),
      representation(target, coverage, 1),
    ]),
  };
}

function startPair(from, target, timestamp) {
  PerfCounters.inc(COUNTER_PAIRS);
  return pair(from, target, target, target, 0, timestamp, timestamp);
}

/** Endpoint a third-band retarget bridges to: the nearest one, ties keep the goal. */
export function bridgeGoal(state) {
  if (state.coverage > 0.5) return state.target;
  if (state.coverage < 0.5) return state.from;
  return state.goal;
}

/** Adopt a legacy-shaped or settled state so the switch can flip at runtime. */
function adopt(state, timestamp) {
  if (state.continuous) return state;
  if (state.complete || state.from === state.target) return settled(state.target, timestamp, state.startedAt);
  const fade = state.representations?.[1]?.fade;
  const coverage = Number.isFinite(fade) ? Math.min(1, Math.max(0, fade)) : 0;
  return pair(state.from, state.target, state.target, state.target, coverage, state.startedAt, timestamp);
}

function elapsedSince(state, timestamp) {
  if (!Number.isFinite(timestamp) || !Number.isFinite(state.updatedAt)) return 0;
  return Math.max(0, timestamp - state.updatedAt);
}

/**
 * Advance `state` toward `desired` at `timestamp`. Returns `state` itself when nothing
 * changes, so settled entries keep their identity and create no plan or row churn.
 */
export function advanceContinuousLodTransition(state, desired, timestamp, durationMs) {
  const now = Number.isFinite(timestamp) ? timestamp : (state?.updatedAt ?? 0);
  if (!state) {
    if (desired === 'culled') return settled(desired, now);
    return startPair('culled', desired, now);
  }

  const current = adopt(state, now);
  if (current.complete) {
    if (current.target === desired) return current;
    return startPair(current.target, desired, now);
  }

  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? Math.max(1, durationMs) : 1;
  const step = elapsedSince(current, now) / safeDuration;
  const towardTarget = current.goal === current.target;
  const raw = current.coverage + (towardTarget ? step : -step);
  // Snap float residue (0.3 - 0.30000000000000004) so an endpoint is reached exactly.
  const coverage = raw >= 1 - 1e-9 ? 1 : raw <= 1e-9 ? 0 : raw;
  const anchor = Number.isFinite(timestamp) ? timestamp : current.updatedAt;

  const reached = towardTarget ? coverage >= 1 : coverage <= 0;
  if (reached) {
    const endpoint = current.goal;
    if (desired === endpoint) return settled(endpoint, anchor, current.startedAt);
    // The bridge (or the pair) finished; begin one pair toward the latest intent.
    return startPair(endpoint, desired, anchor);
  }

  let goal;
  if (desired === current.target || desired === current.from) {
    goal = desired;
  } else {
    goal = bridgeGoal({ ...current, coverage });
    if (current.desired !== desired) PerfCounters.inc(
      current.desired === current.target || current.desired === current.from ? COUNTER_BRIDGES : COUNTER_COALESCED,
    );
  }
  if (goal !== current.goal) PerfCounters.inc(COUNTER_REVERSALS);

  if (step === 0 && goal === current.goal && desired === current.desired && anchor === current.updatedAt) {
    return current;
  }
  return pair(current.from, current.target, desired, goal, coverage, current.startedAt, anchor);
}

/** Re-anchor an active pair without advancing it (renderer suspended, data unavailable). */
export function holdContinuousLodTransition(state, timestamp) {
  if (!state?.continuous || state.complete || !Number.isFinite(timestamp) || state.updatedAt === timestamp) return state;
  return { ...state, updatedAt: timestamp };
}
