/**
 * A baked map as the rows of a picture file, without its alpha.
 *
 * The first row that is read back from a WebGPU target is the one at v = 0. A picture is uploaded turned over (`flipY`), so
 * its last row lies at v = 0. The rows therefore change places, or bricks would be lit from below.
 */
export function pictureRows(rgba, size) {
  const rgb = new Uint8Array(size * size * 3);
  for (let row = 0; row < size; row += 1) for (let column = 0; column < size; column += 1) {
    const from = ((size - 1 - row) * size + column) * 4, to = (row * size + column) * 3;
    for (let channel = 0; channel < 3; channel += 1) rgb[to + channel] = rgba[from + channel];
  }
  return rgb;
}

/** Half the size, each texel the mean of four. Unlike a wider filter it never looks past the edge, so tiles still close. */
export function halved(rgb, size) {
  const half = size / 2, result = new Uint8Array(half * half * 3);
  for (let row = 0; row < half; row += 1) for (let column = 0; column < half; column += 1) for (let channel = 0; channel < 3; channel += 1) {
    const at = (row * 2 * size + column * 2) * 3 + channel, below = at + size * 3;
    result[(row * half + column) * 3 + channel] = Math.round((rgb[at] + rgb[at + 3] + rgb[below] + rgb[below + 3]) / 4);
  }
  return result;
}
