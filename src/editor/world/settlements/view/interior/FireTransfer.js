import { InteriorNumericBuffer } from './InteriorNumericBuffer.js';

export const CENTER = 128;
export const SCALE = 127;
export const SHARE_MAX = 65535;

/** Encode two weighted sine/cosine pairs. A source contributes the same phase everywhere it reaches. */
export class FireTransfer {
  constructor(lights, x, z) {
    this.sources = lights.map(({ at, sky, hearth }) => {
      if (sky) return null;
      // The hot core and floor pool belong to the same fire.
      const seed = hearth ? x * 17 + z * 31 : (x + at[0]) * 127.1 + (z + at[2]) * 311.7 + at[1] * 74.7;
      const phase = Math.sin(seed) * 43758.5453;
      return { at, pair: hearth ? 0 : 2, x: Math.cos(phase), y: Math.sin(phase) };
    });
    this.weights = new Float64Array(4);
  }

  reset() {
    this.weights.fill(0);
    this.total = 0;
  }

  add(index, power) {
    const { pair, x, y } = this.sources[index];
    this.weights[pair] += power * x;
    this.weights[pair + 1] += power * y;
    this.total += power;
  }

  flame(point, hearth) {
    let best = Infinity;
    this.reset();
    for (let i = 0; i < this.sources.length; i++) {
      const source = this.sources[i];
      if (!source || (source.pair === 0) !== hearth) continue;
      const [x, y, z] = source.at;
      const distance = (x - point[0]) ** 2 + (y - point[1]) ** 2 + (z - point[2]) ** 2;
      if (distance < best) {
        this.reset();
        this.add(i, 1);
        best = distance;
      }
    }
  }

  write(group) {
    const buffer = group.firePhase ??= new InteriorNumericBuffer(Uint8ClampedArray);
    const w = this.weights, k = this.total ? SCALE / this.total : 0;
    buffer.push(CENTER + w[0] * k, CENTER + w[1] * k, CENTER + w[2] * k, CENTER + w[3] * k);
  }
}

/** Retain the per-channel hearth fraction instead of duplicating a second float RGB stream. */
export function share(part, total) {
  return total > 0 ? Math.round(SHARE_MAX * Math.min(1, part / total)) : 0;
}

/** Change the moving component with its source. Avoid amplifying a weak residual when both die out. */
export function scalePhase({ attribute, first, saved }, hearth, candles) {
  const { array, updateRanges } = attribute;
  if (hearth === 1 && candles === 1) array.set(saved, first);
  else {
    for (let i = 0; i < saved.length; i++) {
      const gain = i % 4 < 2 ? hearth : candles;
      array[first + i] = Math.round(CENTER + (saved[i] - CENTER) * gain);
    }
  }
  if (!updateRanges.some(r => r.start === first && r.count === saved.length)) attribute.addUpdateRange(first, saved.length);
  attribute.needsUpdate = true;
}
