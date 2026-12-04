import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';

// One gradient per biome (look bible rule 10): soil, grass root and tip, crown. The grass
// tip stays in its crowns' hue family and the root is darker than the tip; a biome whose
// grass drifts from its trees reads as two places (taiga's tip stood 30 degrees off).
const MAX_TIP_TO_CANOPY_HUE = 25;

function hueAndLuma(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return { hue: (h + 360) % 360, luma: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}

test('every biome with crowns keeps its grass in their hue family', () => {
  const palette = yaml.load(fs.readFileSync('editor.config.yaml', 'utf8')).stylizedSurface.grass.meadow.palette;
  const raw = yaml.load(fs.readFileSync('config/biome-looks.yaml', 'utf8'));
  const rows = (raw.biomeLooks ?? raw).byTileId;
  for (const [id, row] of Object.entries(rows)) {
    if (!row.canopy) continue;
    const pair = palette.byTileId?.[id] ?? palette;
    const root = hueAndLuma(pair.base), tip = hueAndLuma(pair.tip), canopy = hueAndLuma(row.canopy);
    const gap = Math.min(Math.abs(tip.hue - canopy.hue), 360 - Math.abs(tip.hue - canopy.hue));
    assert.ok(gap <= MAX_TIP_TO_CANOPY_HUE, `biome ${id}: grass tip ${pair.tip} sits ${gap.toFixed(0)} degrees from canopy ${row.canopy}`);
    assert.ok(root.luma < tip.luma, `biome ${id}: grass root ${pair.base} is not darker than its tip ${pair.tip}`);
  }
});
