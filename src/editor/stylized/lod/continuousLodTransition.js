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
 * Publication gating (plan 1D): with `gated`, a new pair holds at coverage 0 until the view
 * acknowledges that a publication carrying it committed (`acknowledgeContinuousLodPublication`,
 * called from `StagedViewRebuild`), so a budget wait spends no fade time. While it waits, B
 * draws at an invisible epsilon fade so its rows are written into that publication. While the
 * view still has a rebuild to commit (`publicationPending`) the wait has no limit: a rebuild
 * routinely waits seconds on manifests and first draws, and the screen keeps A until it commits.
 * `publicationTimeoutMs` counts only time without one, when the publication was lost; the pair
 * then gives up and fades anyway, which is counted, never ready.
 *
 * `from`, `target`, `complete`, `startedAt` and `representations` keep their legacy
 * meaning for readers (diagnostics, object hierarchy): the active pair, its start time,
 * whether it has settled, and what to draw.
 */

const COUNTER_REVERSALS = 'lodTransitionReversals';
const COUNTER_BRIDGES = 'lodTransitionBridges';
const COUNTER_COALESCED = 'lodTransitionCoalesced';
const COUNTER_PAIRS = 'lodTransitionPairsStarted';
const COUNTER_ACKNOWLEDGED = 'lodTransitionPublicationsAcknowledged';
const COUNTER_TIMEOUTS = 'lodTransitionPublicationTimeouts';
const COUNTER_CANCELLED = 'lodTransitionPublicationsCancelled';

export const CONTINUOUS_LOD_COUNTERS = Object.freeze([
  COUNTER_REVERSALS, COUNTER_BRIDGES, COUNTER_COALESCED, COUNTER_PAIRS,
  COUNTER_ACKNOWLEDGED, COUNTER_TIMEOUTS, COUNTER_CANCELLED,
]);

/** Fade that writes a band's rows into a publication without drawing a pixel. */
export const AWAITING_PUBLICATION_FADE = Number.EPSILON;
export const DEFAULT_PUBLICATION_TIMEOUT_MS = 2000;
const UNGATED = Object.freeze({ gated: false, publicationPending: false, publicationTimeoutMs: DEFAULT_PUBLICATION_TIMEOUT_MS });

let pairSequence = 0;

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

/** `previous` carries the pair's identity and publication wait into its next sample. */
function pair(previous, desired, goal, coverage, updatedAt, awaiting = previous.awaitingPublication) {
  const incoming = awaiting && coverage === 0 ? AWAITING_PUBLICATION_FADE : coverage;
  return {
    continuous: true,
    from: previous.from,
    target: previous.target,
    desired,
    goal,
    coverage,
    pairId: previous.pairId,
    awaitingPublication: awaiting,
    awaitingSince: previous.awaitingSince,
    unpublishedSince: previous.unpublishedSince,
    startedAt: previous.startedAt,
    updatedAt,
    complete: false,
    representations: Object.freeze([
      representation(previous.from, 1 - coverage, -1),
      representation(previous.target, incoming, 1),
    ]),
  };
}

function startPair(from, target, timestamp, gated) {
  PerfCounters.inc(COUNTER_PAIRS);
  pairSequence += 1;
  const identity = { from, target, pairId: pairSequence, awaitingPublication: gated,
    awaitingSince: gated ? timestamp : null, unpublishedSince: gated ? timestamp : null, startedAt: timestamp };
  return pair(identity, target, target, 0, timestamp, gated);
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
  pairSequence += 1;
  return pair({ from: state.from, target: state.target, pairId: pairSequence, awaitingPublication: false,
    awaitingSince: null, unpublishedSince: null, startedAt: state.startedAt }, state.target, state.target, coverage, timestamp);
}

function elapsedSince(state, timestamp) {
  if (!Number.isFinite(timestamp) || !Number.isFinite(state.updatedAt)) return 0;
  return Math.max(0, timestamp - state.updatedAt);
}

/** Whether a pair still waits for its first publication, after applying the timeout. */
function stillAwaiting(state, now, timeoutMs) {
  if (!state.awaitingPublication) return false;
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_PUBLICATION_TIMEOUT_MS;
  if (now - state.unpublishedSince < limit) return true;
  PerfCounters.inc(COUNTER_TIMEOUTS);
  return false;
}

/**
 * Advance `state` toward `desired` at `timestamp`. Returns `state` itself when nothing
 * changes, so settled entries keep their identity and create no plan or row churn.
 * `options.gated` holds each new pair until its publication is acknowledged.
 */
export function advanceContinuousLodTransition(state, desired, timestamp, durationMs, options = UNGATED) {
  const gated = options.gated === true;
  const now = Number.isFinite(timestamp) ? timestamp : (state?.updatedAt ?? 0);
  if (!state) {
    if (desired === 'culled') return settled(desired, now);
    return startPair('culled', desired, now, gated);
  }

  const current = adopt(state, now);
  if (current.complete) {
    if (current.target === desired) return current;
    return startPair(current.target, desired, now, gated);
  }

  const publicationPending = current.awaitingPublication && options.publicationPending === true;
  const awaiting = publicationPending || stillAwaiting(current, now, options.publicationTimeoutMs);
  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? Math.max(1, durationMs) : 1;
  // An unpublished pair spends no fade time: B is not on screen yet. A timed-out wait
  // starts fading from now rather than spending the whole wait at once.
  const step = current.awaitingPublication ? 0 : elapsedSince(current, now) / safeDuration;
  const towardTarget = current.goal === current.target;
  const raw = current.coverage + (towardTarget ? step : -step);
  // Snap float residue (0.3 - 0.30000000000000004) so an endpoint is reached exactly.
  const coverage = raw >= 1 - 1e-9 ? 1 : raw <= 1e-9 ? 0 : raw;
  const anchor = Number.isFinite(timestamp) ? timestamp : current.updatedAt;

  const reached = towardTarget ? coverage >= 1 : coverage <= 0;
  if (reached) {
    const endpoint = current.goal;
    if (awaiting) PerfCounters.inc(COUNTER_CANCELLED);
    if (desired === endpoint) return settled(endpoint, anchor, current.startedAt);
    // The bridge (or the pair) finished; begin one pair toward the latest intent.
    return startPair(endpoint, desired, anchor, gated);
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

  if (goal !== current.goal && coverage === 0 && goal === current.from) {
    // Turned back before B was ever drawn: nothing to fade back from.
    if (awaiting) PerfCounters.inc(COUNTER_CANCELLED);
    if (desired === current.from) return settled(current.from, anchor, current.startedAt);
    return startPair(current.from, desired, anchor, gated);
  }
  if (step === 0 && goal === current.goal && desired === current.desired && anchor === current.updatedAt
      && awaiting === current.awaitingPublication) {
    return current;
  }
  return pair(publicationPending ? { ...current, unpublishedSince: now } : current, desired, goal, coverage, anchor, awaiting);
}

/**
 * The view committed a publication that carried pair `pairId`: start its fade. A
 * superseded publication (another pair) or a settled state is left alone.
 */
export function acknowledgeContinuousLodPublication(state, pairId) {
  if (!state?.continuous || state.complete || !state.awaitingPublication || state.pairId !== pairId) return state;
  PerfCounters.inc(COUNTER_ACKNOWLEDGED);
  return pair(state, state.desired, state.goal, state.coverage, state.updatedAt, false);
}

/** Whether a state still draws a non-culled band, so holding it keeps a publication alive. */
export function drawsVisibleBand(state) {
  return state?.representations?.some(rep => rep.band !== 'culled' && rep.fade > 0) === true;
}

/** Re-anchor an active pair without advancing it (renderer suspended, data unavailable). */
export function holdContinuousLodTransition(state, timestamp) {
  if (!state?.continuous || state.complete || !Number.isFinite(timestamp) || state.updatedAt === timestamp) return state;
  if (!state.awaitingPublication) return { ...state, updatedAt: timestamp };
  const held = timestamp - state.updatedAt;
  return { ...state, updatedAt: timestamp, awaitingSince: state.awaitingSince + held,
    unpublishedSince: state.unpublishedSince + held };
}
