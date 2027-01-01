/** What differs between pictures, pixel by pixel. A picture is `{ width, height, data }` with RGBA bytes. */

const CHANNELS = 3;

function sameSize(pictures) {
  const [{ width, height }] = pictures;
  if (pictures.some((picture) => picture.width !== width || picture.height !== height || picture.data.length !== width * height * 4)) {
    throw new Error('Pictures of one scene need one size.');
  }
  return { width, height, count: width * height };
}

/** @returns {Uint8Array} the largest change of any channel, for each pixel */
export function difference(a, b) {
  const { count } = sameSize([a, b]), out = new Uint8Array(count);
  for (let pixel = 0, at = 0; pixel < count; pixel += 1, at += 4) {
    out[pixel] = Math.max(Math.abs(a.data[at] - b.data[at]), Math.abs(a.data[at + 1] - b.data[at + 1]), Math.abs(a.data[at + 2] - b.data[at + 2]));
  }
  return out;
}

/** @returns {Uint8Array} how far each pixel swings over all the pictures */
export function swing(pictures) {
  const { count } = sameSize(pictures), out = new Uint8Array(count);
  for (let pixel = 0, at = 0; pixel < count; pixel += 1, at += 4) {
    for (let channel = at; channel < at + CHANNELS; channel += 1) {
      let low = 255, high = 0;
      for (const { data } of pictures) { const value = data[channel]; if (value < low) low = value; if (value > high) high = value; }
      if (high - low > out[pixel]) out[pixel] = high - low;
    }
  }
  return out;
}

/**
 * How far each pixel of `picture` lies outside every value that `other` holds within `radius` pixels of it.
 * That is never more than the plain difference, so pixels that differ by less than `least` stay at nothing, unlooked at.
 */
export function excess(picture, other, { radius, least }) {
  const { width, height } = sameSize([picture, other]), out = difference(picture, other);
  for (let y = 0, pixel = 0; y < height; y += 1) for (let x = 0; x < width; x += 1, pixel += 1) {
    if (out[pixel] < least) { out[pixel] = 0; continue; }
    const left = Math.max(0, x - radius), right = Math.min(width - 1, x + radius);
    const top = Math.max(0, y - radius), bottom = Math.min(height - 1, y + radius);
    let most = 0;
    for (let channel = 0; channel < CHANNELS; channel += 1) {
      let low = 255, high = 0;
      for (let row = top; row <= bottom; row += 1) for (let at = (row * width + left) * 4 + channel, end = (row * width + right) * 4 + channel; at <= end; at += 4) {
        const value = other.data[at];
        if (value < low) low = value;
        if (value > high) high = value;
      }
      const value = picture.data[pixel * 4 + channel];
      most = Math.max(most, value - high, low - value);
    }
    out[pixel] = most;
  }
  return out;
}

/**
 * How much of each pixel's change over a row of pictures goes back and forth. Along a slide of one pixel a surface or an edge
 * goes from one value to the next once; detail finer than a pixel comes and goes.
 */
export function wavering(pictures) {
  const { count } = sameSize(pictures), out = new Uint8Array(count), first = pictures[0].data, last = pictures.at(-1).data;
  for (let pixel = 0, at = 0; pixel < count; pixel += 1, at += 4) {
    for (let channel = at; channel < at + CHANNELS; channel += 1) {
      let path = 0;
      for (let index = 1; index < pictures.length; index += 1) path += Math.abs(pictures[index].data[channel] - pictures[index - 1].data[channel]);
      const idle = (path - Math.abs(last[channel] - first[channel])) / 2;
      if (idle > out[pixel]) out[pixel] = Math.min(255, idle);
    }
  }
  return out;
}

/** The greater of two measures, pixel by pixel. */
export function greater(a, b) {
  const out = new Uint8Array(a.length);
  for (let pixel = 0; pixel < out.length; pixel += 1) out[pixel] = Math.max(a[pixel], b[pixel]);
  return out;
}

/** What `measure` shows beyond `noise`, which the renderer shows by itself. */
export function beyond(measure, noise) {
  const out = new Uint8Array(measure.length);
  for (let pixel = 0; pixel < out.length; pixel += 1) out[pixel] = Math.max(0, measure[pixel] - noise[pixel]);
  return out;
}

const BLANK_STRIDE = 997;

/** Whether a picture is one colour all over, going by pixels spread across it. */
export function isBlank({ data }) {
  for (let at = 0; at < data.length; at += BLANK_STRIDE * 4) {
    if (data[at] !== data[0] || data[at + 1] !== data[1] || data[at + 2] !== data[2]) return false;
  }
  return true;
}
