const clamp = value => Math.max(0, Math.min(1, value));

export function entranceWeight(shell, x, y, z, height, profile) {
  if (!(x >= shell.x0 && x <= shell.x1 && y >= 0 && y <= height && z >= shell.back && z <= shell.inner)) return 0;
  const gap = Math.max(0, shell.doorLeft - x, x - shell.doorRight);
  const t = clamp(Math.hypot(gap, shell.inner - z) / profile.entranceFade);
  return t * t * (3 - 2 * t);
}

/** Meter the opening area against the floor, independent of head turns and fire flicker. */
export function meterRoom(shell, height, panes, daylight, torch, profile) {
  const width = shell.x1 - shell.x0, depth = shell.inner - shell.back;
  const aperture = (panes + (shell.doorRight - shell.doorLeft) * Math.min(height, 2)) / (width * depth);
  const fill = clamp(daylight) * clamp(aperture / profile.referenceDaylight);
  return (1 - 0.65 * fill) * (1 - profile.torchFill * clamp(torch));
}
