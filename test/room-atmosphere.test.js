import test from 'node:test';
import assert from 'node:assert/strict';
import { entranceWeight, meterRoom } from '../src/editor/world/settlements/view/interior/RoomMeter.js';
import { IndoorAdaptation } from '../src/editor/world/settlements/view/interior/IndoorAdaptation.js';

const shell = { x0: -3, x1: 3, back: -3, inner: 3, doorLeft: -0.5, doorRight: 0.5 };
const profile = { entranceFade: 1.5, referenceDaylight: 0.18, torchFill: 0.28 };
const settings = { stops: 0.32, enterSeconds: 0.85, leaveSeconds: 0.28, maxStepMs: 100 };

test('the doorway fades in smoothly without dimming beside an interior wall', () => {
  const at = (x, y, z) => entranceWeight(shell, x, y, z, 2.8, profile);
  assert.equal(at(0, 1, 3), 0);
  assert.equal(at(0, 1, 2.25), 0.5);
  assert.equal(at(0, 1, 1.5), 1);
  assert.equal(at(2.99, 1, 1), 1);
  assert.equal(at(3.01, 1, 1), 0);
  assert.equal(at(0, 3, 1), 0);
  assert.equal(at(0, 1, -4), 0);
});

test('larger openings and a lit torch reduce the required exposure lift', () => {
  const meter = (area, day, torch) => meterRoom(shell, 2.8, area, day, torch, profile);
  assert.equal(meter(1, 0, 0), 1);
  assert.ok(meter(1, 1, 0) < meter(0, 1, 0));
  assert.ok(meter(1, 1, 1) < meter(1, 1, 0));
  assert.equal(meter(1, 100, 5), meter(1, 1, 1));
});

test('exposure is frame-rate independent, bounds long stalls and resets on removal', () => {
  const run = hz => {
    const eye = new IndoorAdaptation(settings);
    for (let i = 0; i <= hz; i++) eye.update(i * 1000 / hz, 1);
    return eye;
  };
  const eye = run(30);
  assert.ok(Math.abs(eye.scale - run(120).scale) < 1e-10);
  const before = eye.current;
  eye.update(6000, 0);
  assert.ok(Math.abs(eye.current - before * Math.exp(-0.1 / settings.leaveSeconds)) < 1e-10);
  eye.reset();
  assert.equal(eye.scale, 1);
  assert.equal(eye.last, undefined);
});
