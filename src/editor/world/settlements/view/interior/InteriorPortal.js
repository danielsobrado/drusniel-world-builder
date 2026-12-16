/** Canonical focus to footprint space. The front is +z, facing out toward the street. */
export function selectPortal(sites, focus, camera, velocity, current, rules) {
  const matrix = camera?.matrixWorld.elements;
  const speed = Math.hypot(velocity.vx, velocity.vz);
  const lead = Math.min(rules.lookSeconds, rules.maxLead / (speed || 1));
  let best = null, score = Infinity;
  for (const site of sites) {
    if (!site.pavingReady || !site.roomIndex || site.disposed) continue;
    const x = focus.x - site.centre.x, z = site.centre.z - focus.z;
    for (const room of site.roomIndex.rooms) {
      if (room.failed) continue;
      const { building, shell, cos, sin } = room;
      const dx = x - building.x, dz = z - building.z;
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      const { x0, x1, back, inner, front, doorLeft, doorRight } = shell;
      if (localX >= x0 && localX <= x1 && localZ >= back && localZ <= inner
        || localX >= doorLeft && localX <= doorRight && localZ >= inner && localZ <= front) return room;
      const along = localZ - front;
      const across = localX - Math.max(doorLeft, Math.min(doorRight, localX));
      const distance2 = along * along + across * across;
      const keep = room === current;
      if (distance2 > (keep ? rules.leave : rules.enter) ** 2 || along < (keep ? -rules.immediate : 0)) continue;
      const distance = Math.sqrt(distance2);
      const tx = -across * cos - along * sin, tz = -across * sin + along * cos;
      const approaching = Math.hypot(tx - velocity.vx * lead, tz - velocity.vz * lead);
      const facing = matrix && -(matrix[8] * tx + matrix[10] * tz) >= distance * rules.facingCos;
      if (!keep && distance > rules.immediate && !facing && approaching >= distance) continue;
      const cost = Math.min(distance, approaching) - (keep ? rules.switchMargin : 0);
      if (cost < score) { best = room; score = cost; }
    }
  }
  return best;
}
