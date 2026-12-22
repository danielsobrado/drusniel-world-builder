import { decodeImagePixels } from '../stylized/worldNoise.js';

const IDLE_TIMEOUT_MS = 4000;
const IDLE_FALLBACK_MS = 1500;

/**
 * The baked ground detail (`npm run bake:terrain-surfaces`): the atlas's family layers, one
 * square under another. Fetched once the browser is idle, never on the startup path; `use`
 * gets the RGBA pixels, or is never called and the generated layers stay.
 *
 * @returns {() => void} cancels a load whose owner is gone
 */
export function loadGroundDetail(url, expectedBytes, use) {
  let cancelled = false;
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return () => {};
  const load = () => {
    if (cancelled) return;
    decodeImagePixels(url).then((pixels) => {
      if (cancelled) return;
      if (pixels.length !== expectedBytes) throw new Error(`expected ${expectedBytes} bytes, got ${pixels.length}`);
      use(pixels);
    }).catch((error) => {
      if (!cancelled) console.warn('Baked ground detail failed to load; the terrain keeps its generated layers.', error);
    });
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: IDLE_TIMEOUT_MS });
  else setTimeout(load, IDLE_FALLBACK_MS);
  return () => { cancelled = true; };
}
