import { frameUniform } from '../../../render/FrameUniforms.js';
import { vegetationVisualTimeOverride } from '../VegetationVisualClock.js';

/**
 * The ambient effects' own clock (motes, spores, plumes, spindrift), in seconds. It advances by
 * the frame's time in play, and follows the vegetation visual clock while QA holds it: a frozen
 * capture then shows the same particles every run, instead of the renderer's real time.
 */
export const ambientVisualTime = frameUniform(0);

/** Largest step one frame may take; a stall must not throw particles across their field. */
export const AMBIENT_MAX_STEP_SECONDS = 0.1;

/**
 * This frame's ambient step: the real frame time in play, the visual clock's own advance while
 * QA holds it (0 when frozen, a fixed step while a capture replays its last seconds).
 *
 * @param {{ elapsed: number, lastVisual: number | null }} clock state, advanced in place
 * @param {number} deltaSeconds the frame's real time
 * @returns {number} seconds to step
 */
export function stepAmbientClock(clock, deltaSeconds) {
  const visual = vegetationVisualTimeOverride();
  let delta;
  if (visual === null) {
    delta = Math.min(Math.max(Number(deltaSeconds) || 0, 0), AMBIENT_MAX_STEP_SECONDS);
    clock.elapsed += delta;
    clock.lastVisual = null;
  } else {
    delta = clock.lastVisual === null ? 0 : Math.min(Math.max(visual - clock.lastVisual, 0), AMBIENT_MAX_STEP_SECONDS);
    clock.elapsed = visual;
    clock.lastVisual = visual;
  }
  ambientVisualTime.value = clock.elapsed;
  return delta;
}
