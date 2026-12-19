/**
 * Exact nearest-rank selection on nonnegative doubles. Each pass counts the next 16 bits
 * of the selected prefix. Scratch space is fixed even for 119 full-screen differences.
 */
const RADIX = 65536;

export function temporalError(frames, references, masks, { percentile = 95 } = {}) {
  const size = frames[0]?.length;
  if (!size || frames.length < 2 || !(percentile > 0 && percentile <= 100)
    || [references, masks, frames].some(rows => rows.length !== frames.length
      || Array.from(rows).some(row => row?.length !== size))) {
    throw new Error('Temporal scoring needs aligned frames, references and masks and a valid percentile.');
  }

  const bins = new Uint32Array(RADIX);
  const bytes = new DataView(new ArrayBuffer(8));
  let lower = 0, upper = Infinity, rank;
  for (let offset = 0; offset < 8; offset += 2) {
    bins.fill(0);
    let count = 0, smallest = Infinity, largest = -Infinity;
    for (let f = 1; f < frames.length; f++) {
      const prev = frames[f - 1], curr = frames[f];
      const prevRef = references[f - 1], currRef = references[f];
      const a = masks[f - 1], b = masks[f];
      for (let i = 0; i < size; i++) {
        if (!(a[i] || b[i])) continue;
        const error = Math.abs((curr[i] - prev[i]) - (currRef[i] - prevRef[i]));
        if (!Number.isFinite(error)) return Number.NaN;
        if (error < lower || error >= upper) continue;
        smallest = Math.min(smallest, error);
        largest = Math.max(largest, error);
        bytes.setFloat64(0, error);
        bins[bytes.getUint16(offset)]++;
        count++;
      }
    }
    if (!count) return Number.NaN;
    if (smallest === largest) return smallest;
    rank ??= Math.ceil(count * percentile / 100);
    let bin = 0;
    while (bin < RADIX && rank > bins[bin]) rank -= bins[bin++];
    if (bin === RADIX) throw new Error('Temporal error rank overflow.');
    bytes.setFloat64(0, lower);
    bytes.setUint16(offset, bin);
    lower = bytes.getFloat64(0);
    if (bin + 1 < RADIX) {
      bytes.setUint16(offset, bin + 1);
      upper = bytes.getFloat64(0);
    }
  }
  return lower;
}
