import { buildingWindows, poolKey } from '../SettlementBuildingCatalog.js';
import { SETTLEMENT_UPPER_WINDOWS } from '../SettlementUpperWindows.generated.js';

const layouts = new Map();

/** One immutable layout per catalogue design, shared across towns, palettes and tiers. */
export function paneLayout(styleKey, kind, variant) {
  const key = poolKey(styleKey, kind, variant);
  if (layouts.has(key)) return layouts.get(key);
  const upper = SETTLEMENT_UPPER_WINDOWS[key] ?? [];
  const windows = Object.freeze([...buildingWindows(styleKey, kind, variant),
    ...upper.map(([x, z, sill, width, nx, nz]) => Object.freeze({ x, z, sill, width, nx, nz }))]);
  if (windows.length) layouts.set(key, windows);
  return windows;
}
