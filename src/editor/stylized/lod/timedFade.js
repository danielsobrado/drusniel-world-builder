import { abs, clamp, float, fract, mix, step } from 'three/tsl';
import { frameUniform } from '../../../render/FrameUniforms.js';

/**
 * LOD fades the GPU runs on its own clock. The CPU publishes a fade once, when its
 * target changes, as a start time; the dithered material evaluates it every frame.
 * A city's classification pass spans hundreds of frames, and stepping fades per
 * visit turned a 0.35 s cross-fade into a one-frame snap whenever a pass took longer.
 *
 * The clock rides in `instanceDither.x` (no vertex buffer to spare, see
 * StylizedLodRuntime createGeometry). |x| <= 1 is an ordinary static fade. A fading
 * row stores |x| = BASE + s (fading in) or BASE + PERIOD + s (fading out), where s
 * is the start time in seconds modulo PERIOD; the sign stays the dither direction.
 */
export const TIMED_FADE_SECONDS = 0.35;
const BASE = 2;
// shortcut: a fading row read more than PERIOD / 2 s after it was written aliases;
// the owner republishes each row as static once its fade ends (endsAt).
const PERIOD = 1024;

/** Seconds on the fade clock, set once a frame from the same timestamps the CPU uses. */
export const timedFadeTime = frameUniform(0);
export function setTimedFadeTime(timestampMs) {
  timedFadeTime.value = (timestampMs / 1000) % PERIOD;
}

/** @typedef {{ from: number, at: number, target: 0 | 1 }} FadeClock times in ms */

export function fadeValue(clock, now, seconds = TIMED_FADE_SECONDS) {
  if (!clock) return 0;
  if (seconds <= 0) return clock.target;
  const moved = (now - clock.at) / (seconds * 1000);
  return Math.max(0, Math.min(1, clock.target ? clock.from + moved : clock.from - moved));
}

export function fadeEndsAt(clock, seconds = TIMED_FADE_SECONDS) {
  return clock.at + Math.abs(clock.target - clock.from) * seconds * 1000;
}

/** The clock heading for `target`, continuing from wherever the current fade is now. */
export function retargetFade(clock, target, now, seconds = TIMED_FADE_SECONDS) {
  if (clock?.target === target) return clock;
  return { from: fadeValue(clock, now, seconds), at: now, target };
}

/** The value to publish in place of a fade: static once settled, a start time while fading. */
export function encodeFade(clock, now, seconds = TIMED_FADE_SECONDS) {
  const value = fadeValue(clock, now, seconds);
  if (value === clock.target) return value;
  // The virtual start is when a full fade in this direction would have begun.
  const start = clock.at / 1000 - (clock.target ? clock.from : 1 - clock.from) * seconds;
  const wrapped = ((start % PERIOD) + PERIOD) % PERIOD;
  return BASE + (clock.target ? 0 : PERIOD) + wrapped;
}

/** TSL: the signed fade a dithered material uses, from `instanceDither.x`. */
export function timedFadeNode(signed, seconds = TIMED_FADE_SECONDS) {
  const magnitude = abs(signed);
  const timed = step(BASE, magnitude);
  const packed = magnitude.sub(BASE);
  const out = step(PERIOD, packed);
  const start = packed.sub(out.mul(PERIOD));
  // Elapsed seconds, wrapped into [-PERIOD/2, PERIOD/2); fract keeps it positive first.
  const elapsed = fract(timedFadeTime.sub(start).add(PERIOD * 1.5).div(PERIOD)).mul(PERIOD).sub(PERIOD / 2);
  const rising = clamp(elapsed.div(float(seconds)), 0, 1);
  return mix(magnitude, mix(rising, rising.oneMinus(), out), timed);
}
