/**
 * Baked contact occlusion for a room: how much of the room's light reaches a
 * point, given the walls, floor and ceiling meeting it and the furniture standing
 * near it. It darkens where the walls meet the floor and each other, along
 * beams, under counters and tables, and behind shelves, so pieces sit in the
 * room instead of floating in even light. Computed once per vertex while the
 * room is built (InteriorBuilder), so it costs nothing to draw.
 */
export const ROOM_OCCLUSION = Object.freeze({
  /** Darkening where two room surfaces meet, and how far from the corner it fades (metres). */
  edge: 0.45,
  edgeReach: 0.3,
  /** Darkening next to and under furniture, and how far from it it fades. */
  contact: 0.6,
  contactReach: 0.22,
  /** Never darker than this: some light always finds its way in. */
  floor: 0.28,
});

/**
 * A room's solid pieces as boxes `[x0, x1, y0, y1, z0, z1, cx, cy, cz, shelfPart]` in the
 * footprint frame, heights absolute.
 */
export function solidBoxes(floor, pieces) {
  return pieces.filter(({ solid }) => solid).map(({ solid: [x0, x1, z0, z1, height], bottom = 0, shelfPart = false }) => {
    const y = floor + bottom;
    return [x0, x1, y, y + height, z0, z1, (x0 + x1) / 2, y + height / 2, (z0 + z1) / 2, Number(shelfPart)];
  });
}

/**
 * @param {{ x0: number, x1: number, back: number, inner: number }} room footprint frame
 * @param {number} floor @param {number} top the floor and ceiling heights
 * @param {{ solid?: number[] }[]} pieces RoomPlan pieces; `solid` is `[x0, x1, z0, z1, height above floor]`
 * @returns {(point: number[], n: number[]) => number} occlusion, 1 = open
 */
export function roomOcclusion(room, floor, top, pieces, spec = ROOM_OCCLUSION) {
  // Each room surface as an axis, a position and the direction into the room.
  const planes = [
    [1, floor, 1], [1, top, -1],
    [0, room.x0, 1], [0, room.x1, -1],
    [2, room.back, 1], [2, room.inner, -1],
  ];
  const boxes = solidBoxes(floor, pieces);
  // Past four reaches a term is under 2 %: skip it, most vertices are far from most things.
  const edgeFar = spec.edgeReach * 4;
  const contactFar = spec.contactReach * 4;
  return (point, n) => {
    let open = 1, shelf = 1;
    for (let index = 0; index < planes.length; index += 1) {
      const plane = planes[index];
      const axis = plane[0];
      const distance = (point[axis] - plane[1]) * plane[2];
      if (!(distance > -0.05 && distance < edgeFar)) continue;
      // A surface lying along this one (the floor itself, a wall's own face) is not shadowed by it.
      const across = 1 - Math.abs(n[axis]);
      if (across > 0.01) open *= 1 - spec.edge * across * Math.exp(-Math.max(0, distance) / spec.edgeReach);
    }
    const px = point[0], py = point[1], pz = point[2];
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index];
      const dx = Math.max(box[0] - px, 0, px - box[1]);
      if (dx > contactFar) continue;
      const dz = Math.max(box[4] - pz, 0, pz - box[5]);
      if (dz > contactFar) continue;
      const dy = Math.max(box[2] - py, 0, py - box[3]);
      if (dy > contactFar) continue;
      // Only surfaces facing the piece are shaded by it; its own faces look away from its middle.
      const facing = (box[6] - px) * n[0] + (box[7] - py) * n[1] + (box[8] - pz) * n[2];
      if (facing <= 0) continue;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      // Thin parts of a single rack share the nearest contact rather than stacking shadows.
      if (box[9]) {
        const thickness = Math.min(box[1] - box[0], box[3] - box[2], box[5] - box[4]);
        if (thickness > 0) shelf = Math.min(shelf, 1 - spec.contact * Math.exp(-distance / thickness));
      } else open *= 1 - spec.contact * Math.exp(-distance / spec.contactReach);
    }
    return Math.max(spec.floor, open * shelf);
  };
}
