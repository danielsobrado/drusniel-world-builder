const CLEARANCE = 0.85;
const HALF = 0.065;
const LENGTH = 2.28;
const TIMBER = [0.32, 0.21, 0.13];
const LIME = [0.69, 0.62, 0.52];

/** A short return wall beside a bed, with a clear aisle round the end. */
export function bedWing(room, pieces, footprint) {
  const bed = pieces.find(p => p.type === 'bed');
  if (!bed || room.depth < LENGTH + 2 * CLEARANCE) return null;
  const side = bed.x < room.middleX ? -1 : 1;
  const aisle = Math.max(room.width / 4, 1.06 + CLEARANCE + HALF);
  const x = room.middleX + side * (room.width / 2 - aisle);
  const end = room.back + LENGTH;
  if (room.width / 2 - aisle < 1.5) return null;
  for (const piece of pieces) {
    const box = footprint(piece);
    const gap = box && box[3] < end - CLEARANCE && piece !== bed ? 0.05 : CLEARANCE;
    if (box && box[2] < end + CLEARANCE && box[3] > room.back
      && box[1] > x - HALF - gap + 1e-6 && box[0] < x + HALF + gap - 1e-6) return null;
    if (!box && piece.z < end && Math.abs(piece.x - x) < HALF + 0.2) return null;
  }
  return [x - HALF, x + HALF, room.back, end, room.ceiling];
}

export function drawWing(b, [left, right, back, end], floor, top) {
  const post = end - 2 * HALF;
  b.use('plaster').box(left, right, back, post, floor, top, LIME);
  b.use('wood').box(left, right, post, end, floor, top, TIMBER);
}
