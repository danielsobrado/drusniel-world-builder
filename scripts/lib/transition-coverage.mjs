/**
 * Automated missing-pixel coverage for a held pose. Frames are compared to a settled
 * reference in blocks; blocks that already differ between two reference shots (wind,
 * water, clouds, particles) are left out. A block counts as missing when its mean colour
 * moves further than `threshold` (0–255 per channel, mean of R, G, B) from the reference.
 */
export const COVERAGE_DEFAULTS = Object.freeze({ blockSize: 8, threshold: 24, coveredFraction: 0.995 });

/** Mean RGB per block, row-major; partial edge blocks are averaged over their pixels. */
export function blockMeans({ data, width, height, channels }, blockSize = COVERAGE_DEFAULTS.blockSize) {
  if (![3, 4].includes(channels) || data.length < width * height * channels) throw new Error('Expected RGB or RGBA pixels.');
  const columns = Math.ceil(width / blockSize), rows = Math.ceil(height / blockSize);
  const sums = new Float64Array(columns * rows * 3), counts = new Uint32Array(columns * rows);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / blockSize) * columns;
    for (let x = 0; x < width; x++) {
      const block = row + Math.floor(x / blockSize), pixel = (y * width + x) * channels;
      sums[block * 3] += data[pixel]; sums[block * 3 + 1] += data[pixel + 1]; sums[block * 3 + 2] += data[pixel + 2];
      counts[block]++;
    }
  }
  const means = new Float32Array(sums.length);
  for (let block = 0; block < counts.length; block++) {
    for (let c = 0; c < 3; c++) means[block * 3 + c] = sums[block * 3 + c] / counts[block];
  }
  return { columns, rows, means };
}

const blockDistance = (a, b, block) => (Math.abs(a[block * 3] - b[block * 3])
  + Math.abs(a[block * 3 + 1] - b[block * 3 + 1]) + Math.abs(a[block * 3 + 2] - b[block * 3 + 2])) / 3;

/** Blocks stable between the two reference shots: the only ones a frame is judged on. */
export function stableMask(referenceA, referenceB, threshold = COVERAGE_DEFAULTS.threshold) {
  if (referenceA.means.length !== referenceB.means.length) throw new Error('Reference sizes differ.');
  const mask = new Uint8Array(referenceA.means.length / 3);
  for (let block = 0; block < mask.length; block++) mask[block] = blockDistance(referenceA.means, referenceB.means, block) <= threshold / 2 ? 1 : 0;
  return mask;
}

export function missingFraction(reference, frame, mask, threshold = COVERAGE_DEFAULTS.threshold) {
  if (reference.means.length !== frame.means.length) throw new Error('Frame size differs from the reference.');
  let judged = 0, missing = 0;
  for (let block = 0; block < mask.length; block++) {
    if (!mask[block]) continue;
    judged++;
    if (blockDistance(reference.means, frame.means, block) > threshold) missing++;
  }
  return { judged, missing, fraction: judged ? missing / judged : null };
}

/**
 * @param {{blocks: object}[]} references two settled shots of the pose
 * @param {{ms: number, blocks: object, phase?: string}[]} frames shots after returning, ms from the return
 */
export function summarizeCoverage(references, frames, options = {}) {
  const { threshold, coveredFraction } = { ...COVERAGE_DEFAULTS, ...options };
  if (references.length < 2) throw new Error('Coverage needs two reference shots.');
  const [first, second] = references.map(reference => reference.blocks);
  const mask = stableMask(first, second, threshold);
  const judged = mask.reduce((a, b) => a + b, 0);
  const series = frames.map(frame => ({ ms: frame.ms, phase: frame.phase ?? null,
    ...missingFraction(first, frame.blocks, mask, threshold) }));
  const fractions = series.map(item => item.fraction).filter(Number.isFinite);
  const allowed = 1 - coveredFraction;
  const firstCovered = series.find(item => Number.isFinite(item.fraction) && item.fraction <= allowed);
  // Covered for good: no later frame loses coverage again.
  let lastUncovered = -1;
  series.forEach((item, index) => { if (!(item.fraction <= allowed)) lastUncovered = index; });
  const settled = series[lastUncovered + 1] ?? null;
  return { blocks: mask.length, stableBlocks: judged, stableFraction: mask.length ? judged / mask.length : 0,
    threshold, coveredFraction, frames: series.length,
    firstFrameMissing: series[0]?.fraction ?? null,
    maxMissing: fractions.length ? Math.max(...fractions) : null,
    framesUncovered: series.filter(item => !(item.fraction <= allowed)).length,
    firstCoveredMs: firstCovered?.ms ?? null, coveredFromMs: settled?.ms ?? null,
    // `passed`: no frame after the return lost coverage; `recovered`: the last frames are covered.
    passed: judged > 0 && series.length > 0 && lastUncovered === -1,
    recovered: judged > 0 && settled !== null,
    series };
}
