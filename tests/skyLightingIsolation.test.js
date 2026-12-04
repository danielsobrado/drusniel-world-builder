import assert from 'node:assert/strict';
import test from 'node:test';
import { StylizedSkyView } from '../src/editor/stylized/StylizedSkyView.js';

/** The light-writing slice of a sky view: no renderer needed. */
function lightRig() {
  const scales = [];
  return {
    look: { ambientIntensity: 0.8, directionalIntensity: 3 },
    configuredLook: { ambientIntensity: 0.8, directionalIntensity: 3 },
    isolation: { sun: 1, ambient: 1, environment: 1 },
    hemisphere: { intensity: 0.8 },
    directional: { intensity: 3 },
    environment: { setLightScale: (scale) => scales.push(scale) },
    scales,
    setLightningFlash: StylizedSkyView.prototype.setLightningFlash,
    setLightingIsolation: StylizedSkyView.prototype.setLightingIsolation,
  };
}

test('a lighting diagnostic stays isolated through the per-frame flash write', () => {
  const sky = lightRig();
  sky.setLightingIsolation({ ambient: 0, environment: 0 });
  sky.setLightningFlash(0); // main.js calls this every frame
  assert.equal(sky.hemisphere.intensity, 0);
  assert.equal(sky.directional.intensity, 3);
  assert.equal(sky.scales.at(-1), 0);
  sky.setLightingIsolation();
  sky.setLightningFlash(0);
  assert.equal(sky.hemisphere.intensity, 0.8);
  assert.ok(sky.scales.at(-1) > 0);
});

test('sun isolation zeroes only the directional light', () => {
  const sky = lightRig();
  sky.setLightingIsolation({ sun: 0 });
  sky.setLightningFlash(0.5);
  assert.equal(sky.directional.intensity, 0);
  assert.equal(sky.hemisphere.intensity, 0.8 * (1 + 2.5 * 0.5));
});
