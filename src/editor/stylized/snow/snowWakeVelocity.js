export function finiteSnowPosition(position) {
  return Boolean(position && Number.isFinite(position.x)
    && Number.isFinite(position.y) && Number.isFinite(position.z));
}

/** A missing sample or discontinuity must not produce a player wake impulse. */
export function writeSnowWakeVelocity(output, previous, current, dt, maxTravel) {
  output.set(0, 0, 0);
  if (!finiteSnowPosition(previous) || !finiteSnowPosition(current)
      || !Number.isFinite(dt) || dt <= 0 || !Number.isFinite(maxTravel) || maxTravel <= 0) return false;
  const x = current.x - previous.x, y = current.y - previous.y, z = current.z - previous.z;
  if (Math.hypot(x, y, z) >= maxTravel) return false;
  output.set(x / dt, y / dt, z / dt);
  return true;
}
