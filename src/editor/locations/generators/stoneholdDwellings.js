import { FaceLedger } from '../../architecture/FaceLedger.js';
import { box, coursedWall, stoneBlock, stoneBox } from '../gen/propKit.js';

const P = (x, y, z) => ({ x, y, z });
/** Half a dwelling's front along the gallery, and its height. */
const HALF = 2.6, HEIGHT = 4.2;
/** A front's one opening: the next front has the other kind. */
const OPENINGS = Object.freeze({
  door: Object.freeze({ kind: 'door', u: 0, v: 0, width: 1.1, height: 2.1, rim: 0.2 }),
  window: Object.freeze({ kind: 'window', u: 0, v: 1.3, width: 0.7, height: 1, rim: 0.17 }),
});

/**
 * One dwelling's front on a gallery: a coursed stone wall along z with a framed door, or a lit window dressed in stone.
 * @param {{ x: number, y: number, z: number }} at the middle of the front at floor level
 * @param {number} side 1 when the gallery lies toward −x, −1 when it lies toward +x
 * @param {'door'|'window'} kind
 * @param {string} warm colour of the light indoors
 */
export function galleryDwelling(b, at, side, kind, warm) {
  const L = (out, up, along) => P(at.x - side * out, at.y + up, at.z + along);
  b.prop('masonry', coursedWall(L(0, 0, -HALF), L(0, 0, HALF), HEIGHT, 0.32, { courseHeight: 0.52, stoneWidth: 0.95, irregular: 0.38, quoins: true, bevel: 0.04 }));
  const opening = new FaceLedger({ width: HALF * 2, height: HEIGHT }).cut(OPENINGS[kind]), { u, v, width, height } = opening;
  if (kind === 'door') {
    b.prop('timber', stoneBox(0.22, height, width, L(0.08, v + height / 2, u), { bevel: 0.02, irregular: 0.14 }), 0x4a3524);
    for (const jamb of [-1, 1]) {
      b.prop('timber', stoneBlock(0.26, height + 0.12, 0.18, L(0.1, v, u + jamb * (width / 2 + 0.07)), { bevel: 0.025, irregular: 0.2 }), 0x5c422d);
    }
    b.prop('bronze', stoneBox(0.28, 0.16, width + 0.4, L(0.12, v + height + 0.12, u), { bevel: 0.025, irregular: 0.1 }), 0xffffff);
    return;
  }
  const middle = v + height / 2;
  b.prop('glow', box(0.12, height, width, L(0.08, middle, u)), warm, 2.4);
  b.prop('masonry', stoneBox(0.26, 0.14, width + 0.26, L(0.12, v - 0.06, u), { bevel: 0.02, irregular: 0.18 }));
  b.prop('masonry', stoneBox(0.24, 0.18, width + 0.34, L(0.12, v + height + 0.08, u), { bevel: 0.02, irregular: 0.18 }));
  // The transom is a centimetre shallower than the upright, and the upright stops inside the glass.
  b.prop('iron', box(0.06, height - 0.02, 0.06, L(0.14, middle, u)), 0x2b2724);
  b.prop('iron', box(0.05, 0.06, width + 0.02, L(0.14, middle + 0.05, u)), 0x2b2724);
  b.light(L(0.9, middle + 0.1, u), warm, 2.2, 10, { halo: 1.1 });
}
