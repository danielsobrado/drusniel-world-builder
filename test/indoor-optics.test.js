import test from 'node:test';
import assert from 'node:assert/strict';
import { IndoorOptics, enclosureAt, exteriorExits, validateOptics } from '../src/editor/locations/IndoorOptics.js';

const profile = { emitterRadius: 0.055, stops: 0.4, enterSeconds: 1, leaveSeconds: 0.3, maxStepMs: 80,
  approach: 6, weatherSeconds: 0.2, lampFill: 0.3, skyFill: 0.5, scatter: 0.04 };
const create = (intensity = 1) => new IndoorOptics(profile, { carried: { intensity } });
const mouth = { id: 'mouth', x: 0, y: 0, z: 0, radius: 2 };
const deep = { x: 12, y: 1.7, z: 0 };

test('surface and sky links release adaptation, indoor links retain it', () => {
  const road = { ...mouth, id: 'road' };
  const hall = { ...mouth, id: 'hall' };
  const exits = exteriorExits([road, mouth, hall], { mouth: { site: 'glacier' }, hall: { site: 'mine' } },
    id => ({ lighting: { sky: id === 'glacier' } }));
  assert.deepEqual(exits, [road, mouth]);
  assert.equal(enclosureAt({ ...deep, x: 2 }, exits, 6), 0);
  assert.equal(enclosureAt({ ...deep, x: 5 }, exits, 6), 0.5);
  assert.equal(enclosureAt({ ...mouth, y: 12 }, exits, 6), 1);
});

test('frame rates agree and suspended frames cannot jump to full brightness', () => {
  const run = fps => {
    const air = create();
    for (let i = 0; i <= fps; i++) air.update(i * 1000 / fps, deep, false);
    return air;
  };
  const a = run(30), b = run(144);
  assert.ok(Math.abs(a.scale - b.scale) < 1e-8);
  assert.ok(a.scale > 1);
  const next = create();
  next.enter([mouth], a);
  next.update(0, mouth, false);
  assert.equal(next.scale, a.scale);
  next.update(5000, mouth, false);
  assert.ok(next.scale > 1 && next.scale < a.scale);
  next.update(5050, deep, false);
  assert.ok(next.scatter > 0);
});

test('outdoor weather eases and unlit profiles have no lamp veil', () => {
  validateOptics(profile);
  assert.throws(() => validateOptics({ ...profile, approach: 0 }));
  const air = create(0);
  air.update(0, deep, true);
  air.update(50, deep, false);
  assert.ok(air.outdoors > 0 && air.outdoors < 1);
  assert.equal(air.scatter, 0);
});
