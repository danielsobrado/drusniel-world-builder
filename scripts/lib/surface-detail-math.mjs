const LUMA = [0.2126, 0.7152, 0.0722];
const MATCH_PASSES = 6;

export const srgbToLinear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

export const linearToSrgb = (value) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** Mean and standard deviation of one channel of interleaved values. */
export function channelStatistics(values, channel = 0, stride = 1) {
  let sum = 0;
  let square = 0;
  const count = values.length / stride;
  for (let at = channel; at < values.length; at += stride) {
    sum += values[at];
    square += values[at] ** 2;
  }
  const mean = sum / count;
  return { mean, deviation: Math.sqrt(Math.max(square / count - mean ** 2, 0)) };
}

/** Brings values in [0, 1] to a mean and spread, repeated because clamping the ends moves both. */
export function matchStatistics(values, mean, deviation) {
  let result = Float32Array.from(values);
  for (let pass = 0; pass < MATCH_PASSES; pass += 1) {
    const current = channelStatistics(result);
    const gain = current.deviation > 1e-6 ? deviation / current.deviation : 0;
    result = result.map((value) => Math.min(1, Math.max(0, (value - current.mean) * gain + mean)));
  }
  return result;
}

/** Box-filters a square field by a whole factor, which keeps a repeating tile repeating. */
export function shrink(values, size, target) {
  const step = size / target;
  if (!Number.isInteger(step)) throw new Error(`${size} texels do not divide into ${target}.`);
  const result = new Float32Array(target * target);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      result[Math.floor(y / step) * target + Math.floor(x / step)] += values[y * size + x] / (step * step);
    }
  }
  return result;
}

/**
 * A baked surface as an RGB multiplier around neutral grey: its brightness, occlusion and
 * standing height in the shade, and `chroma` of its hue. Returned as interleaved values in [0, 1].
 */
export function surfaceDetail({ color, arm }, size, target, { occlusion, relief, deviation, chroma }) {
  const count = size * size;
  const shade = new Float32Array(count);
  const hue = [0, 1, 2].map(() => new Float32Array(count));
  for (let index = 0; index < count; index += 1) {
    const at = index * 4;
    const rgb = [0, 1, 2].map((channel) => srgbToLinear(color[at + channel] / 255));
    const luminance = rgb.reduce((sum, value, channel) => sum + value * LUMA[channel], 0);
    shade[index] = Math.sqrt(luminance) * (arm[at] / 255) ** occlusion * (1 + (color[at + 3] / 255 - 0.5) * relief);
    rgb.forEach((value, channel) => { hue[channel][index] = Math.sqrt(value / Math.max(luminance, 1e-4)); });
  }
  const grey = matchStatistics(shrink(shade, size, target), 0.5, deviation);
  const result = new Float32Array(target * target * 3);
  hue.forEach((values, channel) => {
    const small = shrink(values, size, target);
    const { mean } = channelStatistics(small);
    small.forEach((value, index) => {
      result[index * 3 + channel] = Math.min(1, Math.max(0, grey[index] + (value / mean - 1) * 0.5 * chroma));
    });
  });
  return result;
}

/** Detail from `surfaceDetail` as an sRGB layer whose every channel has the linear mean `mean`. */
export function neutralLayer(detail, mean) {
  const linear = detail.map((value) => value ** 2);
  const gains = [0, 1, 2].map((channel) => mean / channelStatistics(linear, channel, 3).mean);
  return linear.map((value, index) => linearToSrgb(Math.min(1, value * gains[index % 3])));
}
