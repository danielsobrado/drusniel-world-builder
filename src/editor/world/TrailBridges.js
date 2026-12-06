/**
 * Bridge spans for graded roads. Where a road's grade-held profile runs more
 * than the fill limit above the ground (a ravine), the cut/fill clamp would
 * drag the road bed down into it. There the road is carried instead on a
 * straight deck between the two banks, at no more than `maxRise` per sample.
 *
 * @param {object} options
 * @param {Float64Array} options.ideal grade-held profile, before the cut/fill clamp
 * @param {Float64Array} options.clamped the profile after the clamp (the ground road bed)
 * @param {Float64Array} options.ground ungraded ground under each sample
 * @param {number} options.fillLimit metres of fill the road may stand on
 * @param {number} options.maxRise steepest deck rise per sample, metres
 * @returns {{ deck: Float64Array, spans: Array<[number, number]> }} deck heights
 *   (NaN off a bridge) and each span as its bank sample indices
 */
export function findBridgeSpans({ ideal, clamped, ground, fillLimit, maxRise }) {
  const count = ideal.length;
  const deck = new Float64Array(count).fill(NaN);
  const spans = [];
  let i = 0;
  while (i < count) {
    if (!(ideal[i] - ground[i] > fillLimit + 1e-6)) { i += 1; continue; }
    let last = i;
    while (last + 1 < count && ideal[last + 1] - ground[last + 1] > fillLimit + 1e-6) last += 1;
    let a = Math.max(0, i - 1);
    let b = Math.min(count - 1, last + 1);
    // Banks where the clamp also cut the road down can leave a deck steeper
    // than the grade; walk the banks out (joining any span reached) until it holds.
    for (;;) {
      const previous = spans.at(-1);
      if (previous && a <= previous[1]) { a = previous[0]; spans.pop(); }
      if (Math.abs(clamped[b] - clamped[a]) <= maxRise * (b - a) + 1e-9 || (a === 0 && b === count - 1)) break;
      if (a > 0) a -= 1;
      if (b < count - 1) b += 1;
    }
    for (let k = a; k <= b; k += 1) deck[k] = clamped[a] + (clamped[b] - clamped[a]) * (k - a) / Math.max(1, b - a);
    spans.push([a, b]);
    i = b + 1;
  }
  return { deck, spans };
}
