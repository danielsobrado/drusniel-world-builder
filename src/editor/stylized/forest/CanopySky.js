// Only the most recent resolution is retained. No geometry or density data survives a bake.
let last;

function rayPaths(n) {
  if (last?.n === n) return last;
  const axis = direction => Array.from({ length: n }, (_, origin) => {
    const offsets = [];
    for (let step = 1; step < n * 2; step++) {
      const cell = Math.floor(origin + 0.5 + direction * step);
      if (cell < 0 || cell >= n) break;
      offsets.push(cell - origin);
    }
    return offsets;
  });
  const up = axis(0.7), down = axis(-0.7);
  const tracks = (across, stride) => up.map(vertical => across.map(horizontal => {
    const offsets = new Int32Array(Math.min(vertical.length, horizontal.length));
    for (let i = 0; i < offsets.length; i++) offsets[i] = vertical[i] * n + horizontal[i] * stride;
    return offsets;
  }));
  last = { n, east: tracks(up, 1), west: tracks(down, 1), north: tracks(up, n * n), south: tracks(down, n * n) };
  return last;
}

function transmission(grid, start, offsets, extinction) {
  let depth = 0;
  for (let i = 0; i < offsets.length; i++) depth += grid[start + offsets[i]];
  return Math.exp(-depth * extinction);
}

/** Consume the completed density grid, preserving repeated samples and summation order. */
export function canopySky(grid, n, extinction) {
  const visibility = new Float32Array(grid.length);
  if (extinction === 0) return visibility.fill(1);
  const { east, west, north, south } = rayPaths(n);
  for (let i = 0; i < grid.length; i++) grid[i] = Math.min(1, grid[i]);
  let at = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) {
    const forward = north[y][z], backward = south[y][z];
    const end = at + (n - y) * n;
    for (let x = 0; x < n; x++, at++) {
      let depth = 0;
      for (let i = at + n; i < end; i += n) depth += grid[i];
      const sky = Math.exp(-depth * extinction)
        + transmission(grid, at, east[y][x], extinction)
        + transmission(grid, at, west[y][x], extinction)
        + transmission(grid, at, forward, extinction)
        + transmission(grid, at, backward, extinction);
      visibility[at] = sky / 5;
    }
  }
  return visibility;
}
