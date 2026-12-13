import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAmbientScreenLod, selectAmbientScreenLod, screenLodWeight } from '../src/editor/stylized/ambient/AmbientScreenLod.js';

const value = x => x instanceof Scalar ? x.value : x;
class Scalar {
  constructor(v) { this.value = v; }
  abs() { return new Scalar(Math.abs(this.value)); }
  mul(x) { return new Scalar(this.value * value(x)); }
  max(x) { return new Scalar(Math.max(this.value, value(x))); }
  div(x) { return new Scalar(this.value / value(x)); }
  greaterThan(x) { return new Scalar(this.value > value(x)); }
  and(x) { return new Scalar(this.value && value(x)); }
  select(a, b) { return new Scalar(value(this.value ? a : b)); }
  smoothstep(a, b) {
    const t = Math.max(0, Math.min(1, (this.value - a) / (b - a)));
    return new Scalar(t * t * (3 - 2 * t));
  }
}
const policy = resolveAmbientScreenLod();
function weight(overrides = {}) {
  const inputs = { size: 0.01, clipW: 10, projectionX: 1, projectionY: 1, viewportWidth: 1000, viewportHeight: 1000, ...overrides };
  return screenLodWeight(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, new Scalar(v)])), policy).value;
}

test('thresholds are bounded to subpixel diameters and validated', () => {
  assert.deepEqual(policy, { fadeStartPixels: 0.15, fadeEndPixels: 0.75 });
  assert.deepEqual(resolveAmbientScreenLod({ fadeStartPixels: 0, fadeEndPixels: 1 }), { fadeStartPixels: 0, fadeEndPixels: 1 });
  for (const bad of [null, [], { fadeStartPixels: -1 }, { fadeStartPixels: 0.75 }, { fadeEndPixels: 1.1 }, { fadeEndPixels: NaN }, { fadeEndPixels: '0.5' }]) {
    assert.throws(() => resolveAmbientScreenLod(bad));
  }
});

test('only explicitly opted-in diffuse round motes receive the policy', () => {
  const field = { screenLod: true, shape: 'soft', blending: 'normal', lighting: 'sun' };
  assert.equal(selectAmbientScreenLod(field, policy), policy);
  assert.equal(selectAmbientScreenLod(field, null), null);
  for (const change of [{ screenLod: false }, { shape: 'glint' }, { shape: 'puff' }, { shape: 'shaft' }, { blending: 'additive' }, { lighting: 'emissive' }, { swarm: {} }, { burst: {} }, { waterDepth: {} }, { hop: {} }]) {
    assert.equal(selectAmbientScreenLod({ ...field, ...change }, policy), null);
  }
});

test('fade is continuous and monotonic with projected size', () => {
  assert.equal(weight({ size: 0.002 }), 0);
  assert.equal(weight({ size: 0.015 }), 1);
  assert.ok(Math.abs(weight({ size: 0.009 }) - 0.5) < 1e-12);
  let previous = 0;
  for (let i = 0; i <= 100; i++) {
    const next = weight({ size: i * 0.0002 });
    assert.ok(next >= previous && next <= 1);
    previous = next;
  }
});

test('projection scale, viewport axis and clip W control the projected extent', () => {
  assert.equal(weight({ clipW: 1, size: 0.001 }), weight());
  assert.equal(weight({ viewportWidth: 2000, projectionX: 0.5 }), weight());
  assert.equal(weight({ viewportHeight: 2000 }), 1);
  assert.equal(weight({ clipW: 100 }), 0);
  assert.equal(weight({ projectionY: -2 }), 1);
});

test('invalid viewport and nonpositive or near-zero clip W preserve the control', () => {
  for (const input of [{ viewportHeight: 0 }, { viewportWidth: 0 }, { clipW: 0 }, { clipW: -1 }, { clipW: 1e-7 }]) {
    assert.equal(weight({ ...input, size: 0.00001 }), 1);
  }
});
