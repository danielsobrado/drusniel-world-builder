export const PUDDLE_CLOCK_START = 0.45;
const CHANGE = 0.5 / 255;

export const wetnessClocksDry = clocks => clocks.every(value => value === 0);

/** Sun affects neither retention at saturation nor equal-clock film without puddles. */
export function wetnessSunIndependent([fast, slow, puddle]) {
  return fast === 1 || (fast === slow && puddle <= PUDDLE_CLOCK_START);
}

export function wetnessFieldNeedsRender(last, now, sinceSeconds, intervalSeconds, inputAware = false) {
  const dry = wetnessClocksDry(now.clocks);
  if (!last) return !dry;
  const wasDry = wetnessClocksDry(last.clocks);
  if (dry && wasDry) return false;
  if (now.window !== last.window) return true;
  if (sinceSeconds < intervalSeconds) return false;
  if (inputAware && dry && !wasDry) return true;
  const moved = (a, b) => a.some((value, i) => Math.abs(value - b[i]) > CHANGE);
  if (moved(now.clocks, last.clocks)) return true;
  if (inputAware && now.clocks.every((value, i) => value === last.clocks[i])
      && wetnessSunIndependent(now.clocks)) return false;
  return moved(now.sun, last.sun);
}
