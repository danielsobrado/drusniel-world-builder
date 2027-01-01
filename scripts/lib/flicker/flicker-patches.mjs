/** Groups changed pixels into patches: a picture is cut into square tiles, and busy tiles that touch are one patch. */

/** @returns {{ columns: number, rows: number, size: number, width: number, height: number, share: Float32Array, strength: Float32Array }} */
export function tilesOf(measure, { width, height }, { size, least }) {
  const columns = Math.ceil(width / size), rows = Math.ceil(height / size);
  const share = new Float32Array(columns * rows), strength = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    const right = Math.min(width, (column + 1) * size), bottom = Math.min(height, (row + 1) * size);
    let changed = 0, sum = 0;
    for (let y = row * size; y < bottom; y += 1) for (let x = column * size; x < right; x += 1) {
      const value = measure[y * width + x];
      if (value >= least) { changed += 1; sum += value; }
    }
    const tile = row * columns + column;
    share[tile] = changed / ((right - column * size) * (bottom - row * size));
    strength[tile] = changed ? sum / changed : 0;
  }
  return { columns, rows, size, width, height, share, strength };
}

/**
 * @param {(tile: number) => boolean} busy which tiles count
 * @returns {{ x: number, y: number, width: number, height: number, tiles: number, pixels: number, strength: number }[]}
 *   patches in pixels, the worst first
 */
export function patchesOf(tiles, busy, { leastTiles = 1 } = {}) {
  const { columns, rows, size, share, strength } = tiles, seen = new Uint8Array(share.length), found = [];
  for (let start = 0; start < share.length; start += 1) {
    if (seen[start] || !busy(start)) continue;
    const members = [start];
    seen[start] = 1;
    for (const tile of members) {
      const column = tile % columns, row = Math.floor(tile / columns);
      for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y += 1) for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x += 1) {
        const near = y * columns + x;
        if (!seen[near] && busy(near)) { seen[near] = 1; members.push(near); }
      }
    }
    if (members.length < leastTiles) continue;
    const across = members.map((tile) => tile % columns), down = members.map((tile) => Math.floor(tile / columns));
    const x = Math.min(...across) * size, y = Math.min(...down) * size;
    const pixels = members.reduce((sum, tile) => sum + share[tile] * size * size, 0);
    found.push({
      x, y, width: Math.min(tiles.width, (Math.max(...across) + 1) * size) - x, height: Math.min(tiles.height, (Math.max(...down) + 1) * size) - y,
      tiles: members.length, pixels: Math.round(pixels),
      strength: Math.round(members.reduce((sum, tile) => sum + strength[tile] * share[tile] * size * size, 0) / Math.max(1, pixels)),
    });
  }
  return found.sort((a, b) => b.pixels * b.strength - a.pixels * a.strength);
}

/** The greatest share within `reach` tiles of each tile. */
export function reachOf({ columns, rows, share }, reach) {
  const out = new Float32Array(share.length);
  for (let tile = 0; tile < share.length; tile += 1) {
    const column = tile % columns, row = Math.floor(tile / columns);
    for (let y = Math.max(0, row - reach); y <= Math.min(rows - 1, row + reach); y += 1) for (let x = Math.max(0, column - reach); x <= Math.min(columns - 1, column + reach); x += 1) {
      out[tile] = Math.max(out[tile], share[y * columns + x]);
    }
  }
  return out;
}
