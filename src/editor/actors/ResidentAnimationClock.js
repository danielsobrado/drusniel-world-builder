const FRAME_STRIDE = 4;
const MAX_PENDING_SECONDS = 0.1;

export function createResidentAnimationClock() {
  return { pending: 0, fadeRemaining: 0 };
}

export function canReduceResidentAnimation(record, lodLevel, range, farDistance) {
  return lodLevel === 3 && range >= farDistance && record.kind === 'villager'
    && !record.person && !record.route;
}

/** Apply all accumulated animation time before a clip transition. */
export function flushResidentAnimation(clock, update) {
  if (clock.pending <= 0) return false;
  update(clock.pending);
  clock.pending = 0;
  return true;
}

export function beginResidentAnimationFade(clock, duration, update) {
  flushResidentAnimation(clock, update);
  clock.fadeRemaining = duration;
}

/** Only cosmetic far poses may hold; accumulated mixer time is never dropped. */
export function advanceResidentAnimation(clock, step, reduce, frame, seed, update) {
  const fullRate = !reduce || clock.fadeRemaining > 0;
  clock.fadeRemaining = Math.max(0, clock.fadeRemaining - step);
  clock.pending += step;
  if (fullRate || (frame & (FRAME_STRIDE - 1)) === ((seed >>> 0) & (FRAME_STRIDE - 1))
      || clock.pending >= MAX_PENDING_SECONDS) {
    if (!flushResidentAnimation(clock, update) && fullRate) update(0);
    return true;
  }
  return false;
}
