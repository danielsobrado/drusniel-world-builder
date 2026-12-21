// P10 admission and nearby light (09-effects, "TSL masks and nearby light", last two
// paragraphs): gameplay first, cosmetic slots within min(free, fxSlots), ordering by
// priority then visual weight, sub-pixel rejection, a coverage ceiling on summed
// billboard bounds, and the virtual-light ranking. No scene lights.

/**
 * @param {{ id: string, gameplay?: boolean, interiorVisible?: boolean, peakAlpha: number,
 *   diameterPixels: number, ageSeconds: number, boundsPixels: number }[]} requests
 * @param {{ capacity: number, gameplayInUse: number, fxSlots: number, targetPixels: number,
 *   coverageFraction: number, minDiameterPixels: number }} budget
 */
export function admitRequests(requests, budget) {
  const counters = { requested: requests.length, offered: 0, admitted: 0, rejected: { subpixel: 0, slots: 0, coverage: 0 }, coverage: 0 };
  const gameplay = requests.filter(r => r.gameplay);
  const cosmetic = requests.filter(r => !r.gameplay);
  const admitted = [...gameplay];
  const free = Math.max(0, budget.capacity - budget.gameplayInUse - gameplay.length);
  let slots = Math.min(free, budget.fxSlots);
  const coverageLimit = budget.coverageFraction * budget.targetPixels;
  const weight = r => r.peakAlpha * r.diameterPixels ** 2 / (1 + r.ageSeconds);
  cosmetic.sort((a, b) => (b.interiorVisible ? 1 : 0) - (a.interiorVisible ? 1 : 0)
    || weight(b) - weight(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const request of cosmetic) {
    if (request.diameterPixels < budget.minDiameterPixels) {
      counters.rejected.subpixel += 1;
      continue;
    }
    counters.offered += 1;
    if (slots <= 0) {
      counters.rejected.slots += 1;
      continue;
    }
    if (counters.coverage + request.boundsPixels > coverageLimit) {
      counters.rejected.coverage += 1;
      continue;
    }
    counters.coverage += request.boundsPixels;
    slots -= 1;
    admitted.push(request);
  }
  counters.admitted = admitted.length;
  return { admitted, counters };
}

/** Coverage limit in pixels for a target and tier fraction. */
export function coverageLimitPixels(width, height, fraction) {
  return Math.floor(width * height * fraction);
}

/** Rows of a given byte size that fit an upload allowance in KiB. */
export function uploadRows(allowanceKiB, bytesPerRow) {
  return Math.floor(allowanceKiB * 1024 / bytesPerRow);
}

const luminance = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

/** One winning cosmetic light; gameplay lights always come first. */
export function rankVirtualLights(lights) {
  const score = l => luminance(l.tint) * l.intensity / (1 + l.distance ** 2);
  const gameplay = lights.filter(l => l.gameplay);
  const cosmetic = lights.filter(l => !l.gameplay)
    .sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { gameplay, cosmetic: cosmetic[0] ?? null };
}

/** sat(1 - (d/radius)²)² / (1 + d²), times the room visibility mask. */
export function virtualLightFalloff(d, radius = 3, roomVisible = 1) {
  const k = Math.min(1, Math.max(0, 1 - (d / radius) ** 2));
  return k * k / (1 + d * d) * roomVisible;
}

/** Stable back-to-front order for non-additive particles; ties by owner then spawn ordinal. */
export function sortTranslucent(particles) {
  return [...particles].sort((a, b) => b.depth - a.depth
    || (a.ownerId < b.ownerId ? -1 : a.ownerId > b.ownerId ? 1 : 0) || a.ordinal - b.ordinal);
}
