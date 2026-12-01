let override = null;
export function setVegetationVisualTime(seconds = null) {
  if (seconds !== null && (!Number.isFinite(seconds) || seconds < 0 || seconds > 86400)) throw new Error('Invalid vegetation visual time.');
  override = seconds;
}
export function vegetationVisualTime(seconds) { return override ?? seconds; }
export function vegetationVisualTimeOverride() { return override; }
