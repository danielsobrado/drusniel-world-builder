import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeFade, fadeEndsAt, fadeValue, retargetFade } from '../src/editor/stylized/lod/timedFade.js';

// Mirror of timedFadeNode, in float32 as the GPU reads it.
function decode(x, nowMs, seconds = 0.35) {
  const m = Math.abs(Math.fround(x));
  if (m < 2) return m;
  const packed = m - 2, out = packed >= 1024, start = packed - (out ? 1024 : 0);
  const t = (nowMs / 1000) % 1024;
  const r = (t - start + 1536) / 1024;
  const elapsed = (r - Math.floor(r)) * 1024 - 512;
  const rising = Math.max(0, Math.min(1, elapsed / seconds));
  return out ? 1 - rising : rising;
}

test('a published fade keeps running on the GPU clock without republishing', () => {
  const clock = retargetFade(null, 1, 5_000_000);
  const x = encodeFade(clock, 5_000_000);
  for (const dt of [0, 100, 175, 300, 350, 2000]) {
    assert.ok(Math.abs(decode(x, 5_000_000 + dt) - fadeValue(clock, 5_000_000 + dt)) < 2e-3, `dt ${dt}`);
  }
  assert.equal(fadeEndsAt(clock), 5_000_350);
  assert.equal(encodeFade(clock, 5_000_400), 1, 'settled fades publish as static values');
});

test('a reversal mid-fade continues from the current value', () => {
  const now = 123_456;
  const rising = retargetFade(null, 1, now);
  const falling = retargetFade(rising, 0, now + 100);
  assert.ok(Math.abs(fadeValue(falling, now + 100) - 100 / 350) < 1e-9);
  const x = encodeFade(falling, now + 100);
  for (const dt of [100, 150, 200]) {
    assert.ok(Math.abs(decode(x, now + dt) - fadeValue(falling, now + dt)) < 2e-3, `dt ${dt}`);
  }
  assert.equal(retargetFade(falling, 0, now + 300), falling, 'same target keeps the clock');
});

test('the clock survives its wrap period', () => {
  const now = 1023.9 * 1000;
  const clock = retargetFade(null, 1, now);
  const x = encodeFade(clock, now);
  assert.ok(Math.abs(decode(x, now + 200) - fadeValue(clock, now + 200)) < 2e-3);
});
