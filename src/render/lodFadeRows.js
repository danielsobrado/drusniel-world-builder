/**
 * Reads one packed `instanceDither.x` row the way stylized/lod/timedFade.js writes it:
 * |x| <= 1 is a static fade; |x| >= 2 is a timed fade, fading out when the packed
 * start is at or above the period. Static partial fades have no known direction.
 */
const TIMED_BASE = 2;
const TIMED_PERIOD = 1024;

export const FADE_ROW = Object.freeze({
  full: 'full', zero: 'zero', incoming: 'incoming', outgoing: 'outgoing', partial: 'partial',
});

export function classifyFadeRow(value) {
  const magnitude = Math.abs(value);
  if (magnitude === 0) return FADE_ROW.zero;
  if (magnitude === 1) return FADE_ROW.full;
  if (magnitude >= TIMED_BASE) return magnitude - TIMED_BASE >= TIMED_PERIOD ? FADE_ROW.outgoing : FADE_ROW.incoming;
  return FADE_ROW.partial;
}
