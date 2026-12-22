function sourceScaleLine(summary, widthKm, heightKm) {
  const size = `${widthKm.toLocaleString()} × ${heightKm.toLocaleString()} km`;
  const compression = summary.geographicCompression;
  if (!compression || compression >= 0.999) return `Source scale: ${size}\n`;
  const cellSize = summary.cellKilometers ? `, ~${summary.cellKilometers.toFixed(1)} km/cell` : '';
  return `Source scale: ${(summary.sourceWidthMeters / 1000).toLocaleString()} km `
    + `(1:${Math.round(1 / compression)} compression → ${size}${cellSize})\n`;
}

/** Ask how wide the imported world should be; throws when cancelled or invalid. */
export function promptAzgaarImportOptions(summary) {
  const defaultWidthKm = summary.physicalWidthMeters / 1000;
  const defaultHeightKm = summary.physicalHeightMeters / 1000;
  const customBiomes = summary.customBiomeCount ? ` + ${summary.customBiomeCount} custom` : '';
  const rawWidth = window.prompt(
    `Azgaar macro atlas: ${summary.atlasWidth} × ${summary.atlasHeight}\n`
      + sourceScaleLine(summary, defaultWidthKm, defaultHeightKm)
      + `Biomes: ${summary.standardBiomeCount} standard${customBiomes}\n`
      + `Estimated raw atlas memory: ${(summary.estimatedRawBytes / 1024 / 1024).toFixed(1)} MiB\n`
      + 'Note: saved per-cell editor edits do not survive a change in world width.\n\n'
      + 'Playable world width in kilometers:',
    String(defaultWidthKm),
  );
  if (rawWidth === null) {
    throw new Error('Azgaar import cancelled.');
  }
  const widthKm = Number(rawWidth);
  if (!Number.isFinite(widthKm) || widthKm <= 0) {
    throw new Error('Azgaar world width must be a positive number of kilometers.');
  }
  return { physicalWidthMeters: widthKm * 1000 };
}
