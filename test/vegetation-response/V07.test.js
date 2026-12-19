import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_VEGETATION_RESPONSE_SETTINGS } from '../../src/editor/stylized/forest/vegetationResponseSettings.js';
import { configureVegetationResponse, vegetationResponseSelectorFromLocation, vegetationResponseState } from '../../src/editor/stylized/forest/vegetationResponse.js';
import { calibratePaletteStop, isGreenStop, luminance, saturation } from '../../src/editor/stylized/forest/biomePaletteResponse.js';
import { resolveFoliagePalette } from '../../src/editor/stylized/forest/foliagePalette.js';

const arm = mode => configureVegetationResponse(undefined, { selector: vegetationResponseSelectorFromLocation({ search: `?qaVisual=1&vegetationResponse=${mode}` }, true), log: { info() {} } });
const palette = DEFAULT_VEGETATION_RESPONSE_SETTINGS.palette;
const sage = [0.18, 0.30, 0.12], body = [0.05, 0.22, 0.04];

test('a green stop keeps its luminance and changes saturation by at most the limit', () => {
  const out = calibratePaletteStop(sage, body, palette);
  assert.ok(Math.abs(luminance(out) - luminance(sage)) < 1e-9);
  assert.ok(Math.abs(saturation(out) - saturation(sage)) <= palette.saturationLimit + 1e-9);
  assert.notDeepEqual(out, sage, 'it does move');
  const vivid = calibratePaletteStop(sage, [0, 1, 0], { ...palette, bodyShare: 1 });
  assert.ok(Math.abs(saturation(vivid) - saturation(sage)) <= palette.saturationLimit + 1e-6, 'a neon body is limited');
});

test('non-green stops, zero share and full snow keep the original colour', () => {
  const blossom = [0.6, 0.2, 0.4], bark = [0.2, 0.15, 0.1];
  assert.equal(isGreenStop(blossom), false);
  assert.deepEqual(calibratePaletteStop(blossom, body, palette), blossom);
  assert.deepEqual(calibratePaletteStop(bark, body, palette), bark);
  assert.deepEqual(calibratePaletteStop(sage, body, { ...palette, bodyShare: 0 }), sage);
  assert.deepEqual(calibratePaletteStop(sage, body, palette, { snow: palette.snowFade }), sage);
  const half = calibratePaletteStop(sage, body, palette, { snow: palette.snowFade / 2 });
  const full = calibratePaletteStop(sage, body, palette);
  const shift = rgb => Math.hypot(...rgb.map((v, i) => v - sage[i]));
  assert.ok(shift(half) > 0 && shift(half) < shift(full), 'snow fades the correction gradually');
});

const config = (looks = {}) => ({
  grass: { meadow: { palette: { base: '#50852b', tip: '#a6bf65' } } },
  trees: {},
  biomeLooks: { canopy: { 6: '#2f5a24' }, vegetationRamp: { 8: { shadow: '#1d3018', body: '#33502a', sun: '#7a9a4a' } }, ...looks },
});
const rgb = color => [color.r, color.g, color.b];

test('off: the palette is unchanged; V07 moves a canopy biome and leaves an authored ramp intact', () => {
  arm('off');
  const offWood = resolveFoliagePalette(config(), 6), offRamp = resolveFoliagePalette(config(), 8);
  assert.deepEqual(vegetationResponseState().consumers, {});
  arm('V07');
  const onWood = resolveFoliagePalette(config(), 6), onRamp = resolveFoliagePalette(config(), 8);
  assert.notDeepEqual(rgb(onWood.base), rgb(offWood.base));
  assert.deepEqual(rgb(onRamp.base), rgb(offRamp.base));
  assert.deepEqual(rgb(onRamp.tip), rgb(offRamp.tip));
  assert.deepEqual(vegetationResponseState().consumers.V07, ['understoryPalette']);
  const graded = resolveFoliagePalette({ ...config(), trees: { canopyGrade: { enabled: false } } }, 6);
  arm('off');
  const ungraded = resolveFoliagePalette({ ...config(), trees: { canopyGrade: { enabled: false } } }, 6);
  assert.deepEqual(rgb(graded.base), rgb(ungraded.base), 'no canopy grade, no regrade');
});

test('resolution does not depend on load order or a shared colour object', () => {
  arm('V07');
  const first = [6, 8, 4, 32, 254].map(id => rgb(resolveFoliagePalette(config(), id).tip));
  const reversed = [254, 32, 4, 8, 6].map(id => rgb(resolveFoliagePalette(config(), id).tip)).reverse();
  assert.deepEqual(first, reversed);
  arm('off');
});

test('negative control: V06 alone leaves the palette as it was', () => {
  arm('off');
  const off = rgb(resolveFoliagePalette(config(), 6).base);
  arm('V06');
  assert.deepEqual(rgb(resolveFoliagePalette(config(), 6).base), off);
  arm('off');
});

test('crowns, impostor bake and stand HLOD need no V07 change: a biome body calibrated toward itself is identity', async () => {
  const { Color } = await import('three');
  const { loadBiomeLooks } = await import('../../tests/helpers/biomeLooks.js');
  const { calibratePaletteStop } = await import('../../src/editor/stylized/forest/biomePaletteResponse.js');
  const { DEFAULT_VEGETATION_RESPONSE_SETTINGS } = await import('../../src/editor/stylized/forest/vegetationResponseSettings.js');
  const { buildCanopyFillPalette } = await import('../../src/editor/stylized/forest/canopyFillPalette.js');
  const looks = loadBiomeLooks();
  const canopy = looks.canopy ?? {};
  const ids = Object.keys(canopy).filter(id => canopy[id] !== undefined && canopy[id] !== null);
  assert.ok(ids.length > 0, 'biome-looks has canopy colours');
  const fill = buildCanopyFillPalette(looks);
  for (const id of ids) {
    const c = new Color(canopy[id]);
    const body = [c.r, c.g, c.b];
    const out = calibratePaletteStop(body, body, DEFAULT_VEGETATION_RESPONSE_SETTINGS.palette);
    out.forEach((value, i) => assert.ok(Math.abs(value - body[i]) < 1e-9, `biome ${id} channel ${i}`));
    // V01 reads the same body: the canopy fill palette and V07 agree on every canopy biome.
    if (looks.vegetationRamp?.[id]?.body === undefined) {
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(fill.linear[Number(id) * 3 + i] - Math.min(1, body[i])) < 1e-6, `V01 body ${id}`);
    }
  }
});
