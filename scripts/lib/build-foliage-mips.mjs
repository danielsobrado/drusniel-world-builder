const SRGB_TO_LINEAR = Array.from({ length: 256 }, (_, byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

function linearToByte(value) {
  const srgb = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(srgb * 255);
}

function coverageScale(data, cutoffByte, share) {
  if (cutoffByte <= 0) return 1;
  const counts = new Uint32Array(256);
  for (let i = 3; i < data.length; i += 4) counts[data[i]]++;
  const target = share * (data.length / 4);
  // Every alpha bin enters the cutout mask at one scale. Pick the attainable
  // count nearest the target so a coarse mip doesn't fill whole crown gaps.
  let covered = 0, bestError = Infinity, bestGain = 1, minimumGain = 0;
  for (let alpha = 255; alpha >= 0; alpha--) {
    if (alpha && !counts[alpha]) continue;
    const nextGain = alpha ? (cutoffByte - 0.5) / alpha : Infinity;
    const gain = Math.min(8, Math.max(minimumGain, Math.min(1, nextGain - 1e-8)));
    const error = Math.abs(covered - target);
    if (error < bestError || (error === bestError && Math.abs(gain - 1) < Math.abs(bestGain - 1))) {
      bestError = error;
      bestGain = gain;
    }
    if (nextGain > 8) break;
    minimumGain = nextGain + 1e-8;
    covered += counts[alpha];
  }
  return bestGain;
}

/** Downsample premultiplied linear light, then preserve each level's cutout coverage. */
export function buildFoliageMips(data, width, height, cutoff = 0.35) {
  const levels = [{ data, width, height }];
  const cutoffByte = Math.ceil(cutoff * 255);
  let covered = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] >= cutoffByte) covered++;
  const share = covered / (width * height);
  while (width > 1 || height > 1) {
    const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1);
    const next = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const indices = [
          (y * 2 * width + x * 2) * 4,
          (y * 2 * width + Math.min(width - 1, x * 2 + 1)) * 4,
          (Math.min(height - 1, y * 2 + 1) * width + x * 2) * 4,
          (Math.min(height - 1, y * 2 + 1) * width + Math.min(width - 1, x * 2 + 1)) * 4,
        ];
        const alpha = indices.reduce((sum, i) => sum + data[i + 3], 0);
        const i = (y * w + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const sum = indices.reduce((sum, p) =>
            sum + SRGB_TO_LINEAR[data[p + channel]] * (alpha ? data[p + 3] : 1), 0);
          next[i + channel] = linearToByte(sum / (alpha || 4));
        }
        next[i + 3] = Math.round(alpha / 4);
      }
    }
    const scale = coverageScale(next, cutoffByte, share);
    const corrected = next.slice();
    for (let i = 3; i < corrected.length; i += 4) corrected[i] = Math.min(255, Math.round(corrected[i] * scale));
    levels.push({ data: corrected, width: w, height: h });
    // A correction changes occupancy for the cutout, not the input to coarser mips.
    data = next;
    width = w;
    height = h;
  }
  return levels;
}
