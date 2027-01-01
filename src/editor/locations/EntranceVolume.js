export const MAX_ENTRANCES = 4;

export function validateEntranceLight(p) {
  if (!p) return;
  if (![16, 24, 32, 48].includes(p.side) || !Number.isInteger(p.samples) || p.samples < 2 || p.samples > 8
    || ![p.height, p.reach].every(n => Number.isFinite(n) && n > 0)
    || ![p.haze, p.gain, p.wetCoat].every(n => Number.isFinite(n) && n >= 0 && n <= 1)
    || !(p.anisotropy >= 0 && p.anisotropy <= 0.75)
    || !/^#[a-f0-9]{6}$/i.test(p.tint)) throw new Error('Invalid entrance light profile');
}

export function entranceSources(exits, grid, settings) {
  const sources = [];
  for (const exit of exits) {
    const { x, z } = exit;
    const y = exit.y + settings.height;
    if (grid.sample(x, y, z) <= 0) continue;
    if (sources.some(p => Math.hypot(x - p.x, y - p.y, z - p.z) < exit.radius)) continue;
    sources.push({ x, y, z });
    if (sources.length === MAX_ENTRANCES) break;
  }
  return sources;
}

// Lay z slices side by side and stack the entrances vertically.
export function* packEntranceCells(data, sources, { side, reach }, grid, props) {
  const pitch = 2 * reach / side;
  for (const [index, centre] of sources.entries()) {
    for (let z = 0; z < side; z++) {
      const pz = centre.z - reach + (z + 0.5) * pitch;
      for (let y = 0; y < side; y++) {
        const py = centre.y - reach + (y + 0.5) * pitch;
        const row = ((index * side + y) * side + z) * side;
        for (let x = 0; x < side; x++) {
          const px = centre.x - reach + (x + 0.5) * pitch;
          data[row + x] = grid.sample(px, py, pz) > 0 && !props.solidAt(px, py, pz) ? 255 : 0;
        }
      }
      yield;
    }
  }
}
