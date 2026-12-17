import { joinedBoards } from './JoinedBoards.js';
import { hewnTimber } from './HewnTimber.js';
import { seeded } from './RoomPlan.js';

/** The worktop runs along the service aisle. Panel faces sit behind the stiles. */
export function joinedCounter(b, piece, floor, { timber, frame }, seed) {
  const { counter, profile } = frame;
  const { height, thickness, inset, stile, rail, recess, bays, bevel } = counter;
  const [left, right, back, front, clearance] = piece.solid;
  const [x0, x1, z0, z1] = piece.crosswise ? [back, front, -right, -left] : piece.solid;
  const orient = piece.crosswise ? ([x, y, z]) => [-z, y, x] : p => p;
  const bottom = floor - timber.footSink, top = floor + height;
  const seat = top - thickness, a = z0 + inset, c = z1 - inset;
  const step = (c - a - stile) / bays;
  if (!Number.isInteger(bays) || bays < 1 || !(step > stile && inset > timber.endTrim && rail > 0
    && height <= clearance && seat - bottom > 2 * rail && recess > 0 && x1 - x0 > 2 * (inset + recess))) {
    throw new Error('Counter exceeds its footprint');
  }
  const random = seeded(seed);
  const mid = (x0 + x1) / 2;
  const face = [1, 0, 0];
  const options = { fixed: true, bevel, caps: false };
  const beam = (p, q, width, depth) => hewnTimber(b, orient(p), orient(q), orient(face), width, depth, profile, timber, random, options);
  b.use('wood');
  for (let i = 0; i <= bays; i++) {
    const z = a + stile / 2 + i * step;
    beam([mid, bottom, z], [mid, seat, z], stile, x1 - x0 - 2 * inset);
    if (i === bays) continue;
    const start = z + stile / 2, end = start + step - stile;
    for (const y of [bottom + rail / 2, seat - rail / 2]) {
      beam([mid, y, start], [mid, y, end], rail, x1 - x0 - 2 * inset);
    }
    const origin = [random(), random()];
    for (const side of [-1, 1]) {
      const x = mid + side * ((x1 - x0) / 2 - inset - recess);
      b.quad(orient([x, bottom + rail, start]), orient([x, bottom + rail, end]),
        orient([x, seat - rail, end]), orient([x, seat - rail, start]), orient([side, 0, 0]), timber.oak, timber.grainScale, origin);
    }
  }
  if (piece.crosswise) {
    joinedBoards(b, { x: (left + right) / 2, z: mid, width: right - left, depth: front - back }, top, random, counter, timber);
    return;
  }
  // Rotate board-local x along the counter without changing winding or grain.
  const rotate = ([x, y, z]) => [mid - z, y, x];
  const along = {
    contacts: b.contacts && {
      select: (a, c, d, e) => b.contacts.select(rotate(a), rotate(c), rotate(d), rotate(e)),
    },
    quad: (a, c, d, e, ...args) => b.quad(rotate(a), rotate(c), rotate(d), rotate(e), ...args),
    batches: b.batches,
    get group() { return b.group; },
    use: key => b.use(key),
    reserveVertices: count => b.reserveVertices(count),
    vertex: (p, [nx, ny, nz], ...args) => b.vertex(rotate(p), [-nz, ny, nx], ...args),
  };
  joinedBoards(along, { x: (z0 + z1) / 2, z: 0, width: z1 - z0, depth: x1 - x0 }, top, random, counter, timber);
}
