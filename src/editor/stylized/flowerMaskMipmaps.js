/** Each level's gain over a plain average: a line thinner than a texel stays above the alpha cut at 0.5. */
const THIN_GAIN = 1.8;
/** Levels that keep thin lines; past them a flower is a few pixels and its stem would fill the card. */
const THIN_LEVELS = 5;

/**
 * The mipmaps of a flower atlas' cut-out mask. Averaged, the stems fall under the alpha cut a few metres away while the
 * solid heads stay, and the flowers float over the ground.
 * @param {Uint8Array} data one byte a texel
 * @returns {{ data: Uint8Array, width: number, height: number }[]} the full-size level first
 */
export function flowerMaskMipmaps(data, width, height) {
  const levels = [{ data, width, height }];
  while (width > 1 || height > 1) {
    const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1), next = new Uint8Array(w * h);
    const gain = levels.length <= THIN_LEVELS ? THIN_GAIN : 1;
    for (let y = 0; y < h; y += 1) {
      const top = Math.min(height - 1, y * 2) * width, bottom = Math.min(height - 1, y * 2 + 1) * width;
      for (let x = 0; x < w; x += 1) {
        const left = Math.min(width - 1, x * 2), right = Math.min(width - 1, x * 2 + 1);
        const sum = data[top + left] + data[top + right] + data[bottom + left] + data[bottom + right];
        next[y * w + x] = Math.min(255, Math.round(sum / 4 * gain));
      }
    }
    levels.push({ data: next, width: w, height: h });
    data = next; width = w; height = h;
  }
  return levels;
}
