import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleGroundContact, DEFORMATION_TEXELS as N, DEFORMATION_WINDOW_METRES as W, TIME_PERIOD } from '../src/editor/stylized/deformation/groundContactSampling.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const tap = (depth, time = 10, x = 0, z = 0) => [depth, time, x, z];

test('valid scalar depth interpolates like ordinary bilinear filtering', () => {
  const read = (x, z) => tap(x === 1 && z === 1 ? 1 : 0);
  near(sampleGroundContact([0, 0], [W / N, W / N], read, 10, 90), 0.25);
});

test('foreign window metadata cannot blend into a valid tag', () => {
  const read = x => x === 0 ? tap(1, 10, 255) : tap(1, 10, 1);
  near(sampleGroundContact([0, 0], [W / N, W / N], read, 10, 90), 0);
});

test('real toroidal seam keeps each tap in its own window, including negative axes', () => {
  const read = (x, z) => tap(1, 10, x === N - 1 ? 255 : 0, z === N - 1 ? 255 : 0);
  near(sampleGroundContact([0, 0], [0, 0], read, 10, 90), 1);
  near(sampleGroundContact([-W, -W], [W, W], read, 10, 90), 1);
  const stale = (x, z) => tap(1, 10, 0, 0);
  near(sampleGroundContact([0, 0], [0, 0], stale, 10, 90), 0.25);
});

test('timestamps are faded independently across the clock wrap', () => {
  const read = x => x === 0 ? tap(1, TIME_PERIOD - 5) : tap(1, TIME_PERIOD - 100);
  near(sampleGroundContact([0, 0], [W / N, W / N], read, 5, 90), 0.5);
});

test('split chunk origin keeps identical results at planet scale', () => {
  const origin = [-7134720, 1900032];
  const wx = ((Math.floor(origin[0] / W) % 256) + 256) % 256;
  const wz = ((Math.floor(origin[1] / W) % 256) + 256) % 256;
  const read = () => tap(0.75, 10, wx, wz);
  near(sampleGroundContact(origin, [3.23, 7.89], read, 10, 90), 0.75);
});
