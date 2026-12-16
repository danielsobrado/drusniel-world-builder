import { PLANK_FLOOR } from '../../../world/settlements/view/interior/PlankFloor.js';

const INWARD = [-1, 0, 0];

function slidingDoor(b, room, floor, lintel, ceiling, member, { slider, oak }) {
  const { far, panel, panelWidth, settings } = room;
  const { widths, bevel, iron, rails, pull, hanger, track, batten, plank } = slider;
  const [x0, x1, z0, z1] = room.panelSolid;
  const front = x0 + plank.setback, rear = front + plank.thickness;
  const centreX = (front + rear) / 2;
  const y = floor - PLANK_FLOOR.void, top = lintel + settings.partition.overlap;
  const end = panel + panelWidth;
  if (!(x0 > far && front < x1 && rear < x1 && rear >= x1 - batten.depth
    && z0 === panel && z1 === end && track.rise + track.height + top < ceiling
    && pull.height > pull.length / 2 && pull.height + pull.length / 2 < lintel - floor
    && hanger.inset > hanger.width / 2 && hanger.inset < panelWidth / 2)
    || !widths.every(w => w * panelWidth > 2 * bevel) || Math.abs(widths.reduce((a, w) => a + w, 0) - 1) > 1e-6) {
    throw new Error('Invalid sliding door widths');
  }
  // A continuous tongue behind the bevels blocks sight through the closed leaf.
  for (const sign of [-1, 1]) {
    b.use('wood').wall(centreX, panel + bevel, centreX, end - bevel, y, top - bevel, [sign, 0], oak);
  }
  let edge = panel;
  for (const w of widths) {
    const centre = edge + w * panelWidth / 2;
    member([centreX, y, centre], [centreX, top, centre], INWARD, w * panelWidth, plank.thickness,
      { fixed: true, bevel });
    edge += w * panelWidth;
  }
  for (const h of rails) {
    const x = x1 - batten.depth / 2;
    member([x, floor + h, panel], [x, floor + h, end], INWARD, batten.height, batten.depth, { fixed: true, bevel });
  }
  b.use('plain');
  const at = top + track.rise;
  b.box(far, centreX, room.start - settings.partition.overlap, room.openPanel + panelWidth,
    at, at + track.height, iron, { underside: true });
  for (const z of [panel + hanger.inset, end - hanger.inset]) {
    b.box(x0, centreX, z - hanger.width / 2, z + hanger.width / 2, top - hanger.drop, at, iron, { underside: true });
  }
  const z = panel + pull.inset, h = floor + pull.height;
  b.box(x0, centreX, z - pull.width / 2, z + pull.width / 2, h - pull.length / 2, h + pull.length / 2, iron, { underside: true });
}

export function fitPartition(b, room, floor, top, soffit, member, point, frame) {
  const { hall, start, end, far, settings } = room;
  const { depth, plate, door, plaster, post } = frame;
  const head = floor + settings.partition.height;
  if (!(head <= soffit - plate)) throw new Error('Store header exceeds clearance');
  const x = hall.x1;
  const a = start - door.jamb, c = end + door.jamb;
  const bottom = floor - PLANK_FLOOR.void;
  for (const [s, t] of [[hall.back, a], [c, hall.inner]]) {
    b.use('plaster').box(x, far, s, t, bottom, top, plaster, { density: frame.plasterScale });
  }
  b.box(x, far, a, c, soffit, top, plaster);
  const options = { fixed: true, bevel: door.bevel };
  const full = far - x + door.depth;
  const jamb = (z, y) => point(z, y, door.depth - full / 2);
  for (const z of [a + door.jamb / 2, c - door.jamb / 2]) {
    member(jamb(z, bottom), jamb(z, head), INWARD, door.jamb, full, options);
  }
  member(jamb(a, (head + soffit) / 2), jamb(c, (head + soffit) / 2), INWARD, soffit - head, full, options);
  for (const [s, t] of [[hall.back, a], [c, hall.inner]]) {
    const y = soffit - plate / 2;
    member(point(s, y, depth / 2), point(t, y, depth / 2), INWARD, plate, depth, { fixed: true });
  }
  for (const z of [hall.back + post, hall.inner - post, (c + hall.inner) / 2 + frame.bannerClearance]) {
    member(point(z, bottom, depth / 2), point(z, soffit - plate, depth / 2), INWARD, post, depth, { caps: false });
  }
  slidingDoor(b, room, floor, head, top, member, frame);
}
