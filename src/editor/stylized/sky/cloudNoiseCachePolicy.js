export const CLOUD_CACHE_SIZE = 256;
export const CLOUD_CACHE_EXTENT = 16;
export const CLOUD_CACHE_GRID = 4;
export const CLOUD_CACHE_EDGE = 0.5;

/** Retain a snapped window until the focus moves beyond the inner region. */
export function cloudCacheWindow(x, y, previous = null) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (previous && Math.max(Math.abs(x - previous.x), Math.abs(y - previous.y)) < CLOUD_CACHE_GRID) return previous;
  return { x: Math.round(x / CLOUD_CACHE_GRID) * CLOUD_CACHE_GRID,
    y: Math.round(y / CLOUD_CACHE_GRID) * CLOUD_CACHE_GRID };
}
