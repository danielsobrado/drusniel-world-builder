import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { DensityGrid } from '../src/editor/locations/gen/DensityGrid.js';
import { DAY_SIZE, DayBake, DayLights, readDay, setDayAttributes, skyDirection } from '../src/editor/locations/gen/DayBake.js';
import { LocationDaylight } from '../src/editor/locations/LocationDaylight.js';
import { skyTones } from '../src/editor/locations/LocationSky.js';
import { locationLight } from '../src/editor/locations/materials/LocationShading.js';
import { DayNightCycle, presetWeights } from '../src/editor/stylized/sky/dayNightCycle.js';
import { NOON_PRESET, SkyClock } from '../src/editor/stylized/sky/SkyClock.js';
import { mixSkyLooks, resolveSkyLook } from '../src/editor/stylized/sky/SkyLook.js';
import { SkyLookController } from '../src/editor/stylized/sky/SkyLookController.js';
import { directionFromAngles } from '../src/editor/stylized/StylizedGodRaysPostProcess.js';
import { holds } from './helpers/stoneholdTowns.js';

const { sky } = yaml.load(readFileSync('editor.config.yaml', 'utf8')).stylizedSurface;
const noon = resolveSkyLook(sky, NOON_PRESET), { site: { lighting } } = holds[0];
const lookAt = (hour) => {
  const [[first, share], second] = Object.entries(presetWeights(hour)).filter(([, weight]) => weight > 1e-6).sort((a, b) => b[1] - a[1]);
  return second ? mixSkyLooks(resolveSkyLook(sky, first), resolveSkyLook(sky, second[0]), second[1] / (share + second[1])) : resolveSkyLook(sky, first);
};
const daylight = () => new LocationDaylight({
  lighting, bounceShares: new Array(8).fill(1), scene: { background: new THREE.Color(), fog: { color: new THREE.Color() } }, sky: { tones: skyTones(lighting.sky) },
});

test('every hold follows the hour, and its sun is baked from wherever the sky of any hour puts it', () => {
  for (const { site } of holds) assert.ok(site.lighting.daylight, site.id);
  const suns = lighting.daylight.suns.map((angles) => new THREE.Vector3(...skyDirection(...angles)));
  for (let hour = 0; hour < 24; hour += 0.25) {
    const { sunElevation, sunAzimuth } = lookAt(hour), sun = directionFromAngles(sunElevation, sunAzimuth);
    const away = Math.min(...suns.map((baked) => THREE.MathUtils.radToDeg(baked.angleTo(sun))));
    assert.ok(away < 22, `${hour} h: the nearest baked sun is ${away.toFixed(1)} degrees off`);
  }
});

test('the light in a hold is its own at noon and the sky outside at any other hour', () => {
  const light = daylight(), { day } = locationLight;
  light.apply({ look: noon, noon });
  const full = day.sun.value.clone(), open = day.sky.value.clone();
  const own = new THREE.Color(lighting.sky.sun.color).multiplyScalar(lighting.sky.sun.intensity * lighting.bakeGain);
  assert.ok(Math.abs(full.r - own.r) < 1e-6 && Math.abs(full.b - own.b) < 1e-6);
  for (const hour of [0, 7, 14, 19]) {
    const look = lookAt(hour);
    light.apply({ look, noon });
    assert.ok(day.sunDirection.value.distanceTo(directionFromAngles(look.sunElevation, look.sunAzimuth)) < 1e-6, `${hour} h: another sun`);
    assert.ok(Math.abs(light.weights.reduce((sum, weight) => sum + weight, 0) - 1) < 1e-9);
  }
  light.apply({ look: lookAt(19), noon });
  assert.ok(day.sun.value.r / day.sun.value.b > full.r / full.b * 1.3, 'the evening sun is warm');
  light.apply({ look: lookAt(0), noon });
  assert.ok(day.sky.value.g < open.g * 0.3 && day.sun.value.g < full.g * 0.4, 'the night is dark');
  light.apply(null);
  assert.ok(Math.abs(day.sun.value.g - full.g) < 1e-6, 'a world without a sky has noon');
});

test('the clock goes on inside a hold, and a sky held by hand is followed too', () => {
  const skyView = { config: { sky }, applyLook() {}, setCelestial() {}, baseFogDensity: 0.01 };
  const cycle = new DayNightCycle({ hour: 11, dayLengthSeconds: 240 }), looks = new SkyLookController({ skyView }), clock = new SkyClock({ cycle, looks, skyView });
  const before = (clock.advance(0), clock.read());
  for (let second = 0; second < 80; second += 1) clock.advance(1);
  const after = clock.read();
  assert.ok(Math.abs(after.hour - 19) < 1e-6);
  assert.notEqual(after.look.sunAzimuth, before.look.sunAzimuth);
  cycle.setPaused(true);
  looks.setPreset('moonrise');
  for (let second = 0; second < 20; second += 1) clock.advance(0.25);
  assert.equal(clock.read().hour, 0);
  assert.equal(new SkyClock({ cycle: null, looks: null, skyView: null }).read(), null);
});

test('rock hides the sun from one side and not from the other', () => {
  const grid = new DensityGrid({ min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 12, z: 10 }, voxel: 0.5, open: true });
  grid.carve({ box: { min: { x: -10, y: 1, z: -10 }, max: { x: 10, y: 12, z: 10 } }, air: (x, y) => Math.max(y - 1, 0) && Math.min(y - 1, Math.abs(x) - 1) });
  const suns = [[30, 90], [30, 270], ...new Array(6).fill([60, 180])];
  const lights = new DayLights({ suns, bounceCell: 2, noon: lighting.sky, directions: [[0, 1, 0]], gain: 1 });
  const bake = new DayBake({ grid, lights, absorption: 6, bounce: null }), steps = bake.vertices(new Float32Array([3, 1, 0, -3, 1, 0]), new Float32Array([0, 1, 0, 0, 1, 0]), { array: new Float32Array(8), size: 4 });
  let step = steps.next();
  while (!step.done) step = steps.next();
  const [east, west] = [0, 1].map((vertex) => readDay(step.value, vertex));
  assert.deepEqual([east.suns[0], east.suns[1], west.suns[0], west.suns[1]], [1, 0, 0, 1]);
  assert.ok(Math.abs(east.sky - 1) < 0.05);
});

test('a baked geometry keeps its lamps and stays within the vertex buffers WebGPU promises', () => {
  const geometry = new THREE.BufferGeometry(), count = 3, add = (name, size) => geometry.setAttribute(name, new THREE.BufferAttribute(Float32Array.from({ length: count * size }, (_, index) => index), size));
  for (const [name, size] of [['position', 3], ['normal', 3], ['tint', 3], ['uv', 2], ['woodMask', 4], ['bakeLight', 3], ['bakeDir', 3], ['bakeShade', 4]]) add(name, size);
  setDayAttributes(geometry, new Uint8Array(count * DAY_SIZE));
  assert.ok(new Set(Object.values(geometry.attributes).map((attribute) => attribute.data ?? attribute)).size <= 8);
  assert.deepEqual([geometry.attributes.bakeDir.getX(2), geometry.attributes.bakeShade.getW(1)], [6, 7]);
});
