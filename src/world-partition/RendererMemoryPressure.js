const MIB = 1024 * 1024;

/** Renderer accounting is a pressure signal, not physical VRAM usage. */
export function rendererMemoryPressure(renderer, settings, wasActive = false) {
  const bytes = renderer?.info?.memory?.total;
  const limit = settings?.maxRendererMiB * MIB;
  const ratio = settings?.recoveryRatio;
  if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(limit) || limit <= 0
      || !Number.isFinite(ratio) || ratio <= 0 || ratio >= 1) return null;
  const recoveryBytes = limit * ratio;
  return { bytes, limitBytes: limit, recoveryBytes,
    active: wasActive ? bytes > recoveryBytes : bytes > limit };
}
