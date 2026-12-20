// Shared scalar conventions of the visual realism programme
// (docs/plans/visual-realism/01-contracts-2026-12-20.md, "Shared conventions").
// CPU doubles only; TSL counterparts live beside the nodes that use them.

/** Clamp to [0, 1]. */
export function sat(x) {
  return Math.min(1, Math.max(0, x));
}

/** Hermite ramp S(a, b, x) for a < b; use 1 - smoothRamp for a reversed ramp. */
export function smoothRamp(a, b, x) {
  if (!(a < b)) throw new RangeError(`smoothRamp needs a < b (got ${a}, ${b})`);
  const t = sat((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function mix(a, b, t) {
  return a + (b - a) * t;
}

/** Rec.709 luminance of linear RGB. */
export function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Positive modulo: mod(-0.25, 1) = 0.75. */
export function positiveMod(x, period) {
  if (!(period > 0)) throw new RangeError(`period must be positive (got ${period})`);
  return x - period * Math.floor(x / period);
}

/**
 * Split an absolute tiling phase into a CPU-reduced origin phase and a small local
 * offset for the shader, so that positiveMod(originPhase + local, period) equals the
 * absolute phase of (origin + local) without ever sending the absolute coordinate.
 * Survives origin rebases: only `origin` and `local` change, the sum does not.
 */
export function splitTilePhase(origin, local, period) {
  const originPhase = positiveMod(origin, period);
  return Object.freeze({ originPhase, local, phase: positiveMod(originPhase + local, period) });
}
