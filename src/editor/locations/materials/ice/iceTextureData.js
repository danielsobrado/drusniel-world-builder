import { createRng } from '../../gen/noise.js';

/**
 * The two tiling pictures glacier ice is drawn from, as plain RGBA bytes: what is frozen into it, and the melt
 * cups on its face. Ported from the Stone Lab's caves (`iceTextures.ts` there). No renderer is needed to make them.
 */

const TAU = Math.PI * 2;
const STRUCTURE_SIZE = 1024, RIPPLE_SIZE = 512;
/** Melt cups across one tile of the ripple map. */
const CUPS = 13;
/** Round stones across one tile of its fourth channel. */
const STONES = 22;
/** Slope of a cup, over two texels of its height, to a byte. */
const SLOPE_GAIN = 900;

/** Smooth value noise that repeats after `period` steps. */
function tiled(seed, period) {
  const random = createRng(seed * 7919 + period);
  const table = Float32Array.from({ length: period * period }, random);
  const wrap = (value) => ((value % period) + period) % period;
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const x0 = wrap(ix), x1 = wrap(ix + 1), y0 = wrap(iy) * period, y1 = wrap(iy + 1) * period;
    const low = table[x0 + y0] + (table[x1 + y0] - table[x0 + y0]) * u;
    return low + (table[x0 + y1] + (table[x1 + y1] - table[x0 + y1]) * u - low) * v;
  };
}

/** One channel soft dots are added to; it wraps round at the edges. */
class Layer {
  values = new Float32Array(STRUCTURE_SIZE * STRUCTURE_SIZE);

  dot(x, y, radius, strength) {
    const reach = Math.ceil(radius * 1.8), cx = Math.round(x), cy = Math.round(y), mask = STRUCTURE_SIZE - 1;
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const ax = cx + dx - x, ay = cy + dy - y;
        const value = strength * Math.exp(-(ax * ax + ay * ay) / (radius * radius));
        const at = ((cx + dx) & mask) + ((cy + dy) & mask) * STRUCTURE_SIZE;
        this.values[at] = Math.max(this.values[at], value);
      }
    }
  }
}

/** Healed cracks: uneven threads that bend, fork, break off and start again. */
function drawFibres(layer, { random, range, signed, headingAt }) {
  const thread = (x, y, bearing, length, width, shade, forks) => {
    let heading = bearing, drift = signed(0.006), pause = 0, level = 1;
    for (let far = 0; far < length; far += 1) {
      if (random() < 0.015) { drift = signed(0.012); level = range(0.25, 1); }
      if (random() < 0.008) pause = range(6, 40);
      if (random() < 0.005) heading += signed(0.8);
      heading += drift;
      x += Math.cos(heading);
      y += Math.sin(heading);
      pause -= 1;
      const share = far / length;
      if (pause <= 0) layer.dot(x, y, width * (1 - 0.6 * share), shade * level * Math.min(1, share * 12) * (1 - share) ** 0.5);
      if (forks > 0 && random() < 0.009) {
        thread(x, y, heading + signed(0.9), length * range(0.15, 0.5) * (1 - share), width * 0.75, shade * 0.75, forks - 1);
      }
    }
  };
  for (let group = 0; group < 26; group += 1) {
    const gx = range(0, STRUCTURE_SIZE), gy = range(0, STRUCTURE_SIZE), bearing = headingAt(gx, gy) + signed(0.9);
    const many = 1 + Math.floor(random() ** 2 * 7);
    for (let strand = 0; strand < many; strand += 1) {
      thread(gx + signed(70), gy + signed(70), bearing + signed(0.35), range(60, 520), range(0.6, 1.5), range(0.25, 1) ** 1.4, 2);
    }
  }
}

/** Fractures run straight, fork, and carry a pale sheet on one side. */
function drawSheets(layer, { random, range, signed }) {
  const mask = STRUCTURE_SIZE - 1;
  const crack = (x, y, heading, length, strength, depth) => {
    const side = random() < 0.5 ? -1 : 1, veil = random() < 0.45 ? range(40, 120) : range(3, 24);
    let bearing = heading;
    for (let far = 0; far < length; far += 1) {
      const fade = 1 - far / length;
      if (random() < 0.03) bearing += signed(0.4);
      x += Math.cos(bearing);
      y += Math.sin(bearing);
      layer.dot(x, y, 0.75, strength * (0.35 + 0.65 * fade));
      const reach = veil * Math.sin(Math.PI * fade) * (0.6 + 0.4 * Math.sin(far * 0.05 + veil));
      for (let step = 2; step < reach; step += 1) {
        const at = (Math.round(x - Math.sin(bearing) * step * side) & mask)
          + (Math.round(y + Math.cos(bearing) * step * side) & mask) * STRUCTURE_SIZE;
        layer.values[at] = Math.max(layer.values[at], strength * 0.42 * (1 - step / reach) ** 1.6);
      }
      if (depth > 0 && random() < 0.012) crack(x, y, bearing + signed(1.2), length * range(0.2, 0.5), strength * 0.7, depth - 1);
    }
  };
  for (let index = 0; index < 22; index += 1) {
    crack(range(0, STRUCTURE_SIZE), range(0, STRUCTURE_SIZE), range(0, TAU), range(90, 420), range(0.35, 1), 2);
  }
}

/** Air squeezed out of the freezing water, in trails. */
function drawBubbles(layer, { random, range, signed, headingAt }) {
  for (let trail = 0; trail < 130; trail += 1) {
    let x = range(0, STRUCTURE_SIZE), y = range(0, STRUCTURE_SIZE);
    const many = range(8, 60), loose = range(1, 14);
    for (let index = 0; index < many; index += 1) {
      const heading = headingAt(x, y);
      x += Math.cos(heading) * range(2, 9);
      y += Math.sin(heading) * range(2, 9);
      layer.dot(x + signed(loose), y + signed(loose), range(0.6, 1.1) + random() ** 6 * 2.6, range(0.35, 1));
    }
  }
}

/** What is frozen into the ice: fibres (r), fracture sheets (g), bubbles (b) and cloudiness (a). */
export function iceStructurePixels(seed = 5) {
  const size = STRUCTURE_SIZE, random = createRng(seed), turn = tiled(seed + 1, 5);
  const range = (lo, hi) => lo + random() * (hi - lo), signed = (reach) => range(-reach, reach);
  const headingAt = (x, y) => Math.PI / 2 + (turn((x / size) * 5, (y / size) * 5) - 0.5) * 2.6;
  const hand = { random, range, signed, headingAt };
  const fibres = new Layer(), sheets = new Layer(), bubbles = new Layer();
  drawFibres(fibres, hand);
  drawSheets(sheets, hand);
  drawBubbles(bubbles, hand);
  const octaves = [4, 9, 17].map((period, index) => [tiled(seed + 11 + index, period), period / size, 0.42 ** index]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = x + y * size;
      let cloud = 0;
      for (const [noise, scale, share] of octaves) cloud += noise(x * scale, y * scale) * share;
      data[at * 4] = Math.min(1, fibres.values[at]) * 255;
      data[at * 4 + 1] = Math.min(1, sheets.values[at]) * 255;
      data[at * 4 + 2] = Math.min(1, bubbles.values[at]) * 255;
      data[at * 4 + 3] = cloud / 1.5964 * 255;
    }
  }
  return { data, size };
}

/** Height of round stones lying side by side, large and small: 0 between them, 1 on top of the tallest. */
function pebbleField(seed) {
  const random = createRng(seed), wrap = (cell) => ((cell % STONES) + STONES) % STONES;
  const stones = Array.from({ length: STONES * STONES }, () => ({
    x: 0.2 + random() * 0.6, y: 0.2 + random() * 0.6, radius: 0.32 + random() ** 2 * 0.5, long: 1 + random() * 0.5, turn: random() * Math.PI, tall: 0.55 + random() * 0.45,
  }));
  return (u, v) => {
    const iu = Math.floor(u), iv = Math.floor(v);
    let high = 0;
    for (let dv = -1; dv <= 1; dv += 1) {
      for (let du = -1; du <= 1; du += 1) {
        const { x, y, radius, long, turn, tall } = stones[wrap(iu + du) + wrap(iv + dv) * STONES];
        const ax = iu + du + x - u, ay = iv + dv + y - v, c = Math.cos(turn), s = Math.sin(turn);
        const away = Math.hypot(ax * c + ay * s, (ay * c - ax * s) * long) / radius;
        if (away < 1) high = Math.max(high, Math.sqrt(1 - away * away) * tall);
      }
    }
    return high;
  };
}

/** Melt cups with crisp rims: their slope (r, g) and height (b: 0 in a cup, 1 on a rim); and the height of pebbles (a). */
export function iceRipplePixels(seed = 9) {
  const size = RIPPLE_SIZE, mask = size - 1, random = createRng(seed);
  const points = Array.from({ length: CUPS * CUPS }, () => [0.1 + random() * 0.8, 0.1 + random() * 0.8, 0.45 + random() * 1.65]);
  const sway = tiled(seed + 3, 7), pebble = pebbleField(seed + 4), height = new Float32Array(size * size);
  const wrap = (cell) => ((cell % CUPS) + CUPS) % CUPS;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = (x / size) * 7, py = (y / size) * 7;
      const u = (x / size) * CUPS + (sway(px, py) - 0.5) * 2.4, v = (y / size) * CUPS + (sway(py + 3, px + 1) - 0.5) * 2.4;
      const iu = Math.floor(u), iv = Math.floor(v);
      let least = 9;
      for (let dv = -1; dv <= 1; dv += 1) {
        for (let du = -1; du <= 1; du += 1) {
          const [cx, cy, wide] = points[wrap(iu + du) + wrap(iv + dv) * CUPS];
          least = Math.min(least, ((iu + du + cx - u) ** 2 + (iv + dv + cy - v) ** 2) * wide);
        }
      }
      height[x + y * size] = Math.min(1, least * 1.4);
    }
  }
  const data = new Uint8Array(size * size * 4), byte = (value) => Math.min(255, Math.max(0, value));
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = x + y * size;
      data[at * 4] = byte(127.5 + (height[((x + 1) & mask) + y * size] - height[((x - 1) & mask) + y * size]) * SLOPE_GAIN);
      data[at * 4 + 1] = byte(127.5 + (height[x + ((y + 1) & mask) * size] - height[x + ((y - 1) & mask) * size]) * SLOPE_GAIN);
      data[at * 4 + 2] = height[at] * 255;
      data[at * 4 + 3] = pebble(x / size * STONES, y / size * STONES) * 255;
    }
  }
  return { data, size };
}
