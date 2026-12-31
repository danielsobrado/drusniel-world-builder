const THEMES = new Map([['shop', 1], ['bakery', 1], ['warehouse', 1], ['smithy', 2], ['chapel', 3], ['tavern', 3], ['markethall', 3]]);
const REVEAL = 0.38;
const MARGIN = 0.13;
const UPPER_RATIO = 1.3;

/** Window coordinates stay in the house frame across instancing and world rebases. */
export function paneFrames(positions, normals, windows, kind, seed) {
  const frames = new Float32Array(positions.length / 3 * 4);
  const theme = 1 + (THEMES.get(kind) ?? ((seed >>> 0) % 2 ? 3 : 0));
  for (let i = 0, j = 0; i < positions.length; i += 3, j += 4) {
    let closest = REVEAL;
    for (const { x, z, nx, nz, width, sill, head } of windows) {
      if (normals[i] * nx + normals[i + 2] * nz < 0.85) continue;
      const dx = positions[i] - x, dz = positions[i + 2] - z;
      const depth = Math.abs(dx * nx + dz * nz);
      if (depth >= closest) continue;
      const u = dx * nz - dz * nx, v = positions[i + 1] - sill;
      const height = head == null ? width * UPPER_RATIO : head - sill;
      if (!(width > 0 && height > 0) || Math.abs(u) > width / 2 + MARGIN || v < -MARGIN || v > height + MARGIN) continue;
      closest = depth;
      frames[j] = Math.max(-0.49, Math.min(0.49, u / width));
      frames[j + 1] = Math.max(-0.49, Math.min(0.49, v / height - 0.5));
      frames[j + 2] = theme;
      frames[j + 3] = width / height;
    }
  }
  return frames;
}
