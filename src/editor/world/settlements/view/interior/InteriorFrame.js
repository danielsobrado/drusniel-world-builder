import { panelContacts } from './WallContacts.js';
import { hewnTimber } from './HewnTimber.js';
import { coursedPlinth } from './CoursedPlinth.js';
import { JOIST_DROP, CHIMNEY_DEPTH } from './HearthLayout.js';
import { SIDE_PANE } from './WindowFrame.js';
import { PLANK_FLOOR } from './PlankFloor.js';
import { seeded } from './RoomPlan.js';

const UP = [0, 1, 0];
const FRONT = [0, 0, -1];
const SIDE = [1, 0, 0];

// Keep the low point at the shell plane. Plaster rises slightly against the posts.
function infill(b, point, face, edges, base, top, frame) {
  const { recess, plaster, plasterScale, post, returnTone } = frame;
  const contacts = b.detailContacts?.wall && panelContacts(b.detailContacts.wall, b.wallShelves, face, edges, base, top, frame);
  const edgeTint = plaster.map(c => c * returnTone);
  b.use('plaster');
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1], c = edges[i];
    const lip = Math.min(post, (c - a) / 3);
    const origin = point(a, base);
    const cuts = [a, a + lip, c - lip, c];
    const depth = [i > 1 ? recess : 0, 0, 0, i < edges.length - 1 ? recess : 0];
    for (let j = 0; j < 3; j++) {
      const left = y => point(cuts[j], y, depth[j]);
      const right = y => point(cuts[j + 1], y, depth[j + 1]);
      const tint = p => Math.abs((p[0] - origin[0]) * face[0] + (p[2] - origin[2]) * face[2]) > recess / 2
        ? edgeTint : plaster;
      const color = contacts ? p => {
        const shade = contacts.shade(p);
        return tint(p).map(channel => channel * shade);
      } : tint;
      b.quad(left(base), right(base), right(top), left(top), face, color, plasterScale,
        [(cuts[j] - edges[0]) * plasterScale, 0], undefined, contacts?.grid(cuts[j], cuts[j + 1]));
    }
  }
}

function fittedWindow(member, point, middle, sill, spec, normal) {
  const { depth, width, bevel, projection, ear, sill: thickness } = spec;
  const edge = SIDE_PANE.halfWidth;
  const head = sill + SIDE_PANE.height;
  const half = edge + width;
  const options = { fixed: true, bevel };
  for (const sign of [-1, 1]) {
    const z = middle + sign * (edge + width / 2);
    member(point(z, sill, depth / 2), point(z, head, depth / 2), normal, width, depth, options);
  }
  member(point(middle - half, head + width / 2, depth / 2), point(middle + half, head + width / 2, depth / 2),
    normal, width, depth, options);
  member(point(middle - half - ear, sill - thickness / 2, projection / 2),
    point(middle + half + ear, sill - thickness / 2, projection / 2), normal, thickness, projection, options);
}

function supports(a, c, frame, blocked) {
  const { post, maxBay } = frame;
  if (c - a < 2 * post) return [];
  const bays = Math.max(1, Math.ceil((c - a - 2 * post) / maxBay));
  const result = [];
  for (let i = 0; i <= bays; i++) {
    const s = a + post + (c - a - 2 * post) * i / bays;
    if (s - (result.at(-1) ?? -Infinity) < 2 * post || blocked(s)) continue;
    result.push(s);
  }
  return result;
}

export function drawInteriorFrame(b, hall, plan, floor, top, doorTop, { frame, timber, seed }, partition = null) {
  const { x0, x1, inner, back, doorLeft, doorRight } = hall;
  const { profile, depth, post, dado, rail, stone, oak, pitch, joist, plate, brace, door, recess } = frame;
  const soffit = top - JOIST_DROP;
  const bearing = soffit - plate;
  const base = floor + dado;
  const span = inner - back;

  const middle = (back + inner) / 2;
  const hearth = plan.pieces.find(p => p.type === 'hearth');
  const first = hearth ? CHIMNEY_DEPTH + joist : pitch / 2;
  const count = Math.max(2, Math.round(span / pitch));
  if (![depth, post, rail, pitch, joist, plate, recess, frame.maxBay, door.jamb, door.head, door.depth].every(n => Number.isFinite(n) && n > 0)
    || !(count <= 64 && 2 * first + joist < span && frame.maxBay >= 2 * post
      && frame.window.depth > SIDE_PANE.inset && frame.window.projection >= frame.window.depth
      && frame.window.projection <= frame.maxProjection && frame.window.ear >= 0
      && frame.returnTone > 0 && frame.returnTone <= 1 && recess < depth && joist < pitch && doorTop + door.head < top
      && doorRight + door.jamb < x1 && doorLeft - door.jamb > x0 && bearing > base + rail
      && Math.abs(stone.courses.reduce((a, h) => a + h, 0) - dado) < 1e-6
      && base + rail / 2 < floor + SIDE_PANE.sill - frame.window.sill)) {
    throw new Error('Interior frame exceeds its bay or opening');
  }
  const random = seeded(seed);
  const sconces = plan.pieces.filter(p => p.type === 'sconce');
  function member(start, end, normal, width, thickness, options) {
    hewnTimber(b.use('wood'), start, end, normal, width, thickness, profile, timber, random, { color: oak, ...options });
  }
  const left = (z, y, d = 0) => [x0 + d, y, z];
  const rear = (x, y, d = 0) => [x, y, back + d];
  const front = (x, y, d = 0) => [x, y, inner - d];
  const right = (z, y, d = 0) => [x1 - d, y, z];
  for (let i = 0; i < count; i++) {
    const z = back + first + i * (span - 2 * first) / (count - 1);
    member(left(z, top - JOIST_DROP / 2), right(z, top - JOIST_DROP / 2), UP, joist, JOIST_DROP, { caps: false, seat: depth });
  }
  // The posts terminate on the stone sill, the joists on the two continuous wall plates.
  function wall(point, face, a, c, blocked, braces) {
    const mounts = sconces.filter(p => p.facing[0] === face[0] && p.facing[1] === face[2])
      .map(p => face[0] ? p.z : p.x);
    const occupied = s => blocked(s) || mounts.some(at => Math.abs(at - s) < (frame.mount.width + post) / 2);
    const posts = supports(a, c, frame, occupied);
    const at = (s, y, d = 0) => point(a + s, y, d);
    const exposure = point === front ? s => Math.max(0, 1 - Math.min(Math.abs(s + a - doorLeft), Math.abs(s + a - doorRight)) / frame.maxBay)
      : face[0] && plan.windows ? s => Math.max(0, 1 - Math.abs(s + a - middle) / frame.maxBay) : null;
    coursedPlinth(b, at, face, c - a, floor, stone, random, exposure);
    if (!b.sealFloor) b.quad(point(a, floor - PLANK_FLOOR.void), point(c, floor - PLANK_FLOOR.void),
      point(c, floor), point(a, floor), face, stone.mortar, stone.scale);
    infill(b, point, face, [a, ...posts, c], base, soffit, frame);
    b.use('plaster').quad(point(a, soffit), point(c, soffit), point(c, top), point(a, top),
      face, frame.plaster, frame.plasterScale);
    const beam = (s, y) => point(s, y, (depth - recess) / 2);
    member(beam(a, base), beam(c, base), face, rail, depth + recess, { fixed: true, caps: false });
    member(beam(a, soffit - plate / 2), beam(c, soffit - plate / 2), face, plate, depth + recess, { fixed: true, caps: false });
    for (const s of posts) {
      member(beam(s, base + rail / 2), beam(s, bearing), face, post, depth + recess, { caps: false });
      if (!braces) continue;
      for (const sign of [-1, 1]) {
        const end = s + sign * brace.reach;
        if (end < a + post || end > c - post || occupied(end)
          || mounts.some(at => (at - s) * (at - end) <= 0)
          || posts.some(other => other !== s && Math.abs(other - s) < 2 * brace.reach + brace.width)) continue;
        member(beam(s, bearing - brace.reach), beam(end, bearing), face, brace.width, brace.depth, { fixed: true, caps: false });
      }
    }
  }

  function side(point, sign) {
    const normal = sign > 0 ? SIDE : [-1, 0, 0];
    const hangings = plan.pieces.filter(p => p.type === 'banner' && p.facing[0] === sign);
    const blocked = z => (plan.windows && Math.abs(z - middle) < SIDE_PANE.halfWidth + frame.window.width + post)
      || hangings.some(p => Math.abs(z - p.z) < frame.hangingHalf + post);
    wall(point, normal, back, inner, blocked, false);
    if (plan.windows) {
      const sill = floor + SIDE_PANE.sill;
      const width = Math.min(frame.window.width, bearing - sill - SIDE_PANE.height);
      fittedWindow(member, point, middle, sill, { ...frame.window, width }, normal);
    }
  }
  side(left, 1);
  const backHangings = plan.pieces.filter(p => p.type === 'banner' && p.facing[1] === 1);
  wall(rear, [0, 0, 1], x0, x1, s => (hearth && Math.abs(s - hearth.x) < frame.hearthBay)
    || backHangings.some(p => Math.abs(s - p.x) < frame.hangingHalf + post), true);
  for (const piece of sconces) {
    const { width, height, depth } = frame.mount;
    const [fx, fz] = piece.facing;
    const mountX = fx > 0 ? x0 + depth / 2 : fx < 0 ? x1 - depth / 2 : piece.x;
    const at = y => [mountX, floor + piece.y + y, fz ? back + depth / 2 : piece.z];
    member(at(-height / 2), at(height / 2), [fx, 0, fz], width, depth, { fixed: true });
  }
  wall(front, FRONT, x0, doorLeft - door.jamb, () => false, true);
  wall(front, FRONT, doorRight + door.jamb, x1, () => false, true);
  const a = doorLeft - door.jamb, c = doorRight + door.jamb;
  const options = { fixed: true, bevel: door.bevel };
  for (const x of [a + door.jamb / 2, c - door.jamb / 2]) {
    b.use('wood').wall(x - door.jamb / 2, inner, x + door.jamb / 2, inner,
      b.sealFloor ? floor : floor - PLANK_FLOOR.void, doorTop, [0, -1], oak, timber.grainScale);
    member(front(x, floor - timber.footSink, door.depth / 2), front(x, doorTop, door.depth / 2),
      FRONT, door.jamb, door.depth, { ...options, wear: door.wear });
  }
  member(front(a, doorTop + door.head / 2, door.depth / 2), front(c, doorTop + door.head / 2, door.depth / 2),
    FRONT, door.head, door.depth, options);
  b.use('plaster').wall(a, inner, c, inner, doorTop, top, [0, -1], frame.plaster, frame.plasterScale);
  if (partition) partition(soffit, member, right);
  else {
    side(right, -1);
    if (!b.sealFloor) b.use('stone').wall(doorLeft, inner, doorRight, inner, floor - PLANK_FLOOR.void, floor, [0, -1], stone.mortar);
  }
}
