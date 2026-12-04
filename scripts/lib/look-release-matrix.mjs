/**
 * The biome release matrix (environment-look-shots.json `matrix`): every listed biome
 * pose at each hour, in clear air plus the weather its class carries. Only the shots at
 * `gateHour` in clear air gate (the fixture's default gates); the rest are for eyes and
 * A/B. Shots the fixture already lists keep their own entry and gates.
 */
export function expandReleaseMatrix(matrix, existingShots = []) {
  if (!matrix) return [];
  const listed = new Set(existingShots.map((shot) => `${shot.pose}-${shot.weather}-${shot.hour}`));
  const shots = [];
  for (const { pose, weather = 'clear' } of matrix.biomes) {
    const weathers = ['off', ...(matrix.weather[weather] ?? [])];
    for (const kind of weathers) {
      for (const hour of matrix.hours) {
        if (listed.has(`${pose}-${kind}-${hour}`)) continue;
        const gating = kind === 'off' && hour === matrix.gateHour;
        shots.push({ pose, weather: kind, hour, matrix: true, ...(gating ? {} : { gate: false }) });
      }
    }
  }
  return shots;
}
