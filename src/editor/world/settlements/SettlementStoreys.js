/**
 * How tall a plot builds. A town climbs toward its centre — three storeys
 * round the market, two through the middle town, one at the edge — and a
 * roomy plot carries a storey more than a cramped one. Neither is a rule: the
 * weights are a soft bell round that target, so every street mixes heights.
 *
 * Pure, deterministic and safe in terrain workers: the planner multiplies a
 * pooled variant's weight by this, and the variant is still drawn from the
 * plan's own random stream, so the same plot always gets the same building.
 */

/** A plot of this many square metres neither raises nor lowers its target. */
const TYPICAL_PLOT_AREA = 85;
/** Storeys a plot at the very centre aims for, above the one every house has. */
const CENTRE_RISE = 2.0;
/** Plot size moves the target by at most this many storeys either way. */
const AREA_RISE = 0.4;
/** Width of the bell, in storeys squared: wide enough that no height drops out. */
const SPREAD = 0.9;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** The storey count a plot aims for, from its distance (as a share of the town radius) and its area. */
export function storeyTarget(distanceRatio, plotArea) {
  const centreness = clamp(1 - distanceRatio / 0.9, 0, 1);
  const roominess = clamp(plotArea / TYPICAL_PLOT_AREA - 1, -1, 1);
  return 1 + CENTRE_RISE * centreness + AREA_RISE * roominess;
}

/** How much a plot favours a building of `storeys`; 1 for buildings without a storey count. */
export function storeyWeight(storeys, distanceRatio, plotArea) {
  if (!storeys) return 1;
  const gap = storeys - storeyTarget(distanceRatio, plotArea);
  return Math.exp(-(gap * gap) / SPREAD);
}
