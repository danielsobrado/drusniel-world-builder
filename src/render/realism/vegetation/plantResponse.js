// P9 deterministic plant inputs (08-optics-vegetation, P9): maturity, leaf thickness and
// its transmission multiplier, senescent pigment, blade curl, leaf damage selection,
// crowding, and succession potentials. Seeds come from the P0 hash; no camera, clock or
// world-surface state enters, so prototypes stay camera-independent.
import { realismHash } from '../realismHash.js';
import { sat } from '../realismMath.js';

/** Per-plant U and per-connected-leaf Uleaf from the shared hash (purposes maturity and leaf). */
export function plantSeeds(worldSeed, plantId, familyId, leafIndex = null) {
  return {
    U: realismHash(worldSeed, plantId, familyId, 'maturity', 0),
    Uleaf: leafIndex === null ? null : realismHash(worldSeed, plantId, familyId, 'leaf', leafIndex),
  };
}

export function maturity(P9, U, existing = null) {
  return existing ?? P9.maturity.base + P9.maturity.span * U;
}

export function leafThicknessMm(P9, maturityValue, Uleaf, existing = null) {
  const t = P9.thickness;
  return existing ?? t.baseMm + t.maturityMm * maturityValue + t.leafMm * Uleaf;
}

/** Transmission relative to a .25 mm leaf; multiplies the V03 amplitude once. */
export function transmissionMultiplier(P9, thicknessMm, senescence = 0) {
  const t = P9.thickness;
  const raw = Math.exp(-t.decay * (thicknessMm - t.referenceMm)) * (1 - t.senescence * sat(senescence));
  return Math.min(t.clampRange[1], Math.max(t.clampRange[0], raw));
}

/** Pigment move toward biome litter, before the shared grade; protected accents keep theirs. */
export function senescentPigment(P9, pigment, litter, senescence, Uleaf, protectedAccent = false) {
  if (protectedAccent) return [...pigment];
  const k = sat(P9.senescencePigment * sat(senescence) * (0.5 + 0.5 * Uleaf));
  return pigment.map((p, c) => p + (litter[c] - p) * k);
}

/** Curl offset along the authored curl normal for root t and lateral l. */
export function bladeCurl(P9, bladeWidth, senescence, t, l) {
  return bladeWidth * (P9.curl.base + P9.curl.senescence * sat(senescence)) * l * l * t * t;
}

/** Whether a connected leaf carries a damage notch. */
export function leafDamaged(P9, Uleaf, maturityValue, moisture) {
  return Uleaf < P9.damage.rate * maturityValue * (0.5 + 0.5 * sat(moisture));
}

/** A notch is accepted only if aggregate projected coverage moves by at most 1 %. */
export function notchAccepted(P9, coverageBefore, coverageAfter) {
  if (!(coverageBefore > 0)) return false;
  return Math.abs(coverageAfter - coverageBefore) / coverageBefore <= P9.damage.maxCoverageChangeFraction;
}

export function competition(P9, crowdingCount) {
  return sat(crowdingCount / P9.competition.crowns);
}

/**
 * Terminal shoot bias toward the P4 bent direction, only from persistent structural data.
 * @returns {number[]} the (unnormalized) biased direction, or the existing direction
 */
export function shootDirection(P9, growth, bent, competitionValue, openness, persistent) {
  if (!persistent || !bent) return [...growth];
  const k = P9.competition.shootBias * competitionValue * (1 - sat(openness));
  const d = growth.map((g, i) => g + (bent[i] - g) * k);
  const length = Math.hypot(...d) || 1;
  return d.map(c => c / length);
}

export function canopyTerm(P9, cover, competitionValue) {
  return Math.max(cover, P9.competition.canopy * competitionValue);
}

/** u = 1 - exp(-A/85) for A abandoned years. */
export function succession(P9, abandonedYears) {
  return 1 - Math.exp(-Math.max(abandonedYears, 0) / P9.successionYears);
}

/** Visual potentials, applied as max with the existing masks of approved locations only. */
export function successionPotentials(u, { moisture, cover, traffic, skyVisibility }) {
  return {
    moss: u * sat(moisture),
    litter: u * (0.35 + 0.65 * sat(cover)),
    understory: u * sat(moisture) * (1 - sat(traffic)) * sat(skyVisibility),
  };
}
