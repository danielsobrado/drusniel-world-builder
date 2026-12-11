/**
 * Cuttings for graded roads. Where the cut limit holds a road above its
 * grade-held profile, the road climbs over the obstacle steeper than the
 * grade. A short such run is a spur the road can cut straight through, so
 * there the bed follows the profile down to `maxCutMeters` below the ground.
 * Long runs are ridges, left to switchbacks and the pass cut. Banks keep their
 * reach, so a cutting simply has steeper walls.
 *
 * @param {object} options
 * @param {Float64Array} options.ideal grade-held profile, before the cut/fill clamp
 * @param {Float64Array} options.clamped the clamped profile; deepened in place
 * @param {Float64Array} options.ground ungraded ground under each sample
 * @param {number} options.maxCutMeters deepest cutting, metres below the ground
 * @param {number} options.maxRunSamples longest run, in samples, cut through
 * @returns {Array<[number, number]>} each cutting's first and last sample
 */
export function deepenCuttings({ ideal, clamped, ground, maxCutMeters, maxRunSamples }) {
  const cuttings = [];
  if (!(maxCutMeters > 0 && maxRunSamples > 0)) return cuttings;
  const held = (i) => clamped[i] > ideal[i] + 1e-6;
  let i = 0;
  while (i < clamped.length) {
    if (!held(i)) { i += 1; continue; }
    let last = i;
    while (last + 1 < clamped.length && held(last + 1)) last += 1;
    if (last - i + 1 <= maxRunSamples) {
      for (let k = i; k <= last; k += 1) clamped[k] = Math.min(clamped[k], Math.max(ideal[k], ground[k] - maxCutMeters));
      cuttings.push([i, last]);
    }
    i = last + 1;
  }
  return cuttings;
}
