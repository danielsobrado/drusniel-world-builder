// Validation of config/visual-effect-profiles.yaml (visual realism P10). Strict: an
// unknown style, a non-positive rate or life, or an inverted reach fails at load.

const BLENDS = new Set(['additive', 'premultiplied']);
const ROW_NUMBERS = ['rate', 'life', 'vy', 'spread', 'g', 'wind', 'reach'];

function fail(path, message, value) {
  throw new Error(`config/visual-effect-profiles.yaml ${path}: ${message} (got ${JSON.stringify(value)})`);
}

function finite(value, path) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'expected a finite number', value);
  return value;
}

export function validateVisualEffectProfiles(source) {
  if (source?.schemaVersion !== 1) fail('schemaVersion', 'expected 1', source?.schemaVersion);
  const styles = {};
  for (const [id, style] of Object.entries(source.styles ?? {})) {
    if (!BLENDS.has(style.blend)) fail(`styles.${id}.blend`, 'expected additive or premultiplied', style.blend);
    const peak = finite(style.peakAlpha, `styles.${id}.peakAlpha`);
    if (peak <= 0 || peak > 1) fail(`styles.${id}.peakAlpha`, 'must lie in (0, 1]', peak);
    if (!style.rgb && !style.ramp) fail(`styles.${id}`, 'needs rgb or ramp', style);
    styles[id] = Object.freeze({ ...style, rgb: style.rgb ? Object.freeze([...style.rgb]) : null });
  }
  const rows = {};
  for (const [id, row] of Object.entries(source.rows ?? {})) {
    for (const key of ROW_NUMBERS) finite(row[key], `rows.${id}.${key}`);
    if (!(row.rate > 0)) fail(`rows.${id}.rate`, 'must be positive', row.rate);
    if (!(row.life > 0)) fail(`rows.${id}.life`, 'must be positive', row.life);
    if (!(row.reach > 0)) fail(`rows.${id}.reach`, 'must be positive', row.reach);
    if (!Array.isArray(row.size) || row.size.length !== 2 || row.size.some(s => !(s > 0))) fail(`rows.${id}.size`, 'expected [birth, death] diameters > 0', row.size);
    if (!styles[row.style]) fail(`rows.${id}.style`, 'unknown style', row.style);
    if (row.duration !== undefined && !(row.duration > 0)) fail(`rows.${id}.duration`, 'must be positive', row.duration);
    rows[id] = Object.freeze({ ...row, id, size: Object.freeze([...row.size]) });
  }
  const coverage = source.coverageFraction ?? {};
  for (const tier of ['desktop', 'reduced', 'fallback']) {
    const f = finite(coverage[tier], `coverageFraction.${tier}`);
    if (f < 0 || f > 1) fail(`coverageFraction.${tier}`, 'must lie in [0, 1]', f);
  }
  return Object.freeze({
    emissionHz: finite(source.emissionHz, 'emissionHz'),
    maxCatchUpTicks: finite(source.maxCatchUpTicks, 'maxCatchUpTicks'),
    minDiameterPixels: finite(source.minDiameterPixels, 'minDiameterPixels'),
    coverageFraction: Object.freeze({ ...coverage }),
    virtualLight: Object.freeze({ ...source.virtualLight }),
    styles: Object.freeze(styles),
    rows: Object.freeze(rows),
  });
}
