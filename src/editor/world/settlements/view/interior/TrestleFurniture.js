import { joinedBoards } from './JoinedBoards.js';
import { seeded } from './RoomPlan.js';

const UP = [0, 1, 0], DOWN = [0, -1, 0];
const shade = (color, gain) => color.map(channel => channel * gain);

// The crossheads and feet run across the table, with a sloping cut on each end.
function crosspiece(b, x, z, y, [width, depth, height], upper, timber) {
  const { frame, grainScale, endTone } = timber;
  const left = x - width / 2, right = x + width / 2;
  const low = depth / 2 - (upper ? height / 2 : 0);
  const high = depth / 2 - (upper ? 0 : height / 2);
  for (const sign of [-1, 1]) {
    const bottom = z + sign * low, top = z + sign * high;
    b.quad([left, y, bottom], [right, y, bottom], [right, y + height, top], [left, y + height, top],
      [0, (upper ? -1 : 1) / Math.sqrt(5), sign * 2 / Math.sqrt(5)], shade(frame, endTone), grainScale);
    const side = x + sign * width / 2;
    b.quad([side, y, z - low], [side, y + height, z - high], [side, y + height, z + high], [side, y, z + low],
      [sign, 0, 0], frame, grainScale);
  }
  if (upper) b.slab(left, right, z - low, z + low, y, false, frame, grainScale);
  else b.slab(left, right, z - high, z + high, y + height, true, frame, grainScale);
}

// The post ends are enclosed by crosspieces or the seat and floor.
function post(b, x, z, bottom, top, [width, depth], timber) {
  const x0 = x - width / 2, x1 = x + width / 2, z0 = z - depth / 2, z1 = z + depth / 2;
  for (const sign of [-1, 1]) {
    const sx = x + sign * width / 2, sz = z + sign * depth / 2;
    b.wall(x0, sz, x1, sz, bottom, top, [0, sign], timber.frame, timber.grainScale);
    b.wall(sx, z0, sx, z1, bottom, top, [sign, 0], timber.frame, timber.grainScale);
  }
}

function stretcher(b, x, z, floor, reach, spec, timber) {
  const [width, height, level] = spec.tie;
  const { frame, grainScale, peg, pegWidth, pegProud } = timber;
  const end = reach + spec.post[0] / 2 + spec.tenon;
  const x0 = x - end, x1 = x + end;
  const y = floor + level, top = y + height;
  const z0 = z - width / 2, z1 = z + width / 2;
  for (const sign of [-1, 1]) {
    const sx = x + sign * end, sz = z + sign * width / 2;
    b.quad([x0, y, sz], [x0, top, sz], [x1, top, sz], [x1, y, sz], [0, 0, sign], frame, grainScale);
    b.wall(sx, z0, sx, z1, y, top, [sign, 0], shade(frame, timber.endTone), grainScale);
    const pin = x + sign * (reach + spec.post[0] / 2 + spec.tenon / 2);
    b.box(pin - pegWidth / 2, pin + pegWidth / 2, z - pegWidth / 2, z + pegWidth / 2, top, top + pegProud, peg);
  }
  b.quad([x0, top, z0], [x0, top, z1], [x1, top, z1], [x1, top, z0], UP, frame, grainScale);
  b.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], DOWN, frame, grainScale);
}

export function drawTrestle(b, piece, floor, timber, seed) {
  const { x, z, type } = piece;
  const spec = timber[type];
  const width = piece.width ?? piece.length, depth = piece.depth ?? spec.depth;
  const reach = width / 2 - spec.supportInset;
  const top = floor + spec.height, underside = top - spec.thickness;
  const [tieWidth, tieHeight, level] = spec.tie;
  const foot = floor - timber.footSink;
  const postBottom = foot + (spec.shoe?.[2] ?? 0);
  const postTop = underside - (spec.cap?.[2] ?? 0);
  const fits = ([w, d, h = 0]) => w > 0 && d > h && h >= 0 && d <= depth && w / 2 < Math.min(reach, spec.supportInset);
  if (!fits(spec.post) || (spec.shoe && !fits(spec.shoe)) || (spec.cap && !fits(spec.cap))
    || !(spec.supportInset > spec.post[0] / 2 + spec.tenon && spec.tenon >= timber.pegWidth
      && tieWidth >= timber.pegWidth && tieWidth < spec.post[1] && tieHeight > 0
      && floor + level >= postBottom && floor + level + tieHeight + timber.pegProud <= postTop)) {
    throw new Error('Trestle exceeds furniture footprint or misses its posts');
  }
  joinedBoards(b, { x, z, width, depth }, top, seeded(seed), spec, timber);
  for (const sign of [-1, 1]) {
    const sx = x + sign * reach;
    if (spec.shoe) crosspiece(b, sx, z, foot, spec.shoe, false, timber);
    if (spec.cap) crosspiece(b, sx, z, underside - spec.cap[2], spec.cap, true, timber);
    post(b, sx, z, postBottom, postTop, spec.post, timber);
  }
  stretcher(b, x, z, floor, reach, spec, timber);
}
