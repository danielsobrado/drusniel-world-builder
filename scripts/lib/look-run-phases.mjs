/** Splits a shot's wall time into named phases; entering one ends the one before. */
export function createPhaseTimer(now = Date.now) {
  const phases = {};
  let current = null, since = 0;
  const end = () => { if (current !== null) phases[current] = (phases[current] ?? 0) + now() - since; };
  return {
    enter(name) { end(); current = name; since = now(); },
    finish() { end(); current = null; return phases; },
  };
}

/** Totals over a run, longest first: where its time went, and how much of it failed shots took. */
export function summarizePhases(shots) {
  const totals = {};
  let totalMs = 0, failedMs = 0;
  for (const { phases = {}, failure } of shots) for (const [name, ms] of Object.entries(phases)) {
    totals[name] = (totals[name] ?? 0) + ms;
    totalMs += ms;
    if (failure) failedMs += ms;
  }
  return { totalMs, failedMs, phases: Object.fromEntries(Object.entries(totals).sort((a, b) => b[1] - a[1])) };
}

/**
 * The procedural world first, because nothing reloads it once Ilondar replaces it; clear air before
 * weather, because after a run of rain a clear night drew haze a fresh page did not (2026-12-04);
 * then each pose's hours together, so a place settles once instead of at every return to it.
 */
export function orderLookShots(shots, worldOf) {
  const rank = shot => (worldOf(shot) !== 'procedural') * 2 + (shot.weather !== 'off');
  const firstSeen = new Map();
  for (const shot of shots) if (!firstSeen.has(shot.pose)) firstSeen.set(shot.pose, firstSeen.size);
  return [...shots].sort((a, b) => rank(a) - rank(b) || firstSeen.get(a.pose) - firstSeen.get(b.pose));
}
