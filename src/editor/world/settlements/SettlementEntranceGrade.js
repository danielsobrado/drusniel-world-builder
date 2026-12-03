import { rect, rectCorners } from './SettlementGeometry.js';

const MAX_PAD_ADJUSTMENT = 0.75;
const MAX_CORNER_CUT_OR_FILL = 3.2;
const MIN_IMPROVEMENT = 0.15;
const ADJUSTABLE_KINDS = new Set(['house', 'townhouse', 'farmhouse', 'shop', 'tavern', 'smithy', 'bakery', 'warehouse', 'barn']);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Prefer an entrance elevation close to the street without relocating the plot. */
export function entranceAdjustedPad(building, sampleHeight) {
  const original = building.pad;
  if (!Number.isFinite(original) || !building.front || !building.door || !ADJUSTABLE_KINDS.has(building.kind)) return original;
  const box = rect(building.x, building.z, building.width, building.depth, building.yaw);
  const heights = rectCorners(box).map(([x, z]) => sampleHeight(x, z));
  const street = sampleHeight(...building.front);
  if (!heights.every(Number.isFinite) || !Number.isFinite(street)) return original;
  const lower = Math.max(original - MAX_PAD_ADJUSTMENT, Math.max(...heights) - MAX_CORNER_CUT_OR_FILL);
  const upper = Math.min(original + MAX_PAD_ADJUSTMENT, Math.min(...heights) + MAX_CORNER_CUT_OR_FILL);
  if (lower > upper) return original;
  const candidate = clamp(street, lower, upper);
  if (Math.abs(original - street) - Math.abs(candidate - street) < MIN_IMPROVEMENT) return original;
  return candidate;
}
