import { hashCoords, hewnBeam } from '../gen/propKit.js';

/** A walked deck of flagstones: how large they are, the joints between them, how far one has sunk, and how dark it may be. Metres. */
const FLAG = Object.freeze({ row: 0.95, across: 1.15, joint: 0.035, thickness: 0.16, sunk: 0.022, darkest: 0.66 });

const shade = (tint, tone) => [16, 8, 0].reduce((sum, bits) => sum | (Math.round(((tint >> bits) & 255) * tone) << bits), 0);

/**
 * Rows of flagstones from `a` to `c`, their tops at the height of that line: each row cut into its own widths, each
 * stone sunk and darkened by its own little. `a` and `c` lie on the middle of the deck.
 */
export function flagDeck(b, a, c, width, { material, tint }) {
  const length = Math.hypot(c.x - a.x, c.z - a.z) || 1;
  const nx = -(c.z - a.z) / length, nz = (c.x - a.x) / length;
  const rows = Math.max(1, Math.round(length / FLAG.row)), gap = FLAG.joint / 2 / length;
  const at = (t, offset, drop) => ({ x: a.x + (c.x - a.x) * t + nx * offset, y: a.y + (c.y - a.y) * t - drop, z: a.z + (c.z - a.z) * t + nz * offset });
  for (let row = 0; row < rows; row += 1) {
    const dice = (salt) => hashCoords(a.x + row * 1.7, a.z + c.x, c.z + salt * 3.1, 211) / 2 ** 32;
    const count = Math.max(2, Math.round(width / FLAG.across + dice(0) - 0.5));
    const shares = Array.from({ length: count }, (_, stone) => 0.7 + dice(stone * 3 + 1) * 0.6);
    const scale = width / shares.reduce((sum, share) => sum + share, 0);
    let from = -width / 2;
    for (const [stone, share] of shares.entries()) {
      const wide = share * scale, drop = FLAG.thickness / 2 + dice(stone * 3 + 2) * FLAG.sunk;
      b.prop(material, hewnBeam(at(row / rows + gap, from + wide / 2, drop), at((row + 1) / rows - gap, from + wide / 2, drop),
        wide - FLAG.joint, FLAG.thickness, { bevel: 0.028, irregular: 0.3 }), shade(tint, FLAG.darkest + dice(stone * 3 + 3) * (1 - FLAG.darkest)));
      from += wide;
    }
  }
}
