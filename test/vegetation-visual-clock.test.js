import test from 'node:test';
import assert from 'node:assert/strict';
import { setVegetationVisualTime, vegetationVisualTime, vegetationVisualTimeOverride } from '../src/editor/stylized/VegetationVisualClock.js';

test('visual clock freezes at zero or a chosen phase and restores live time', () => {
  try {
    assert.equal(vegetationVisualTime(5), 5);
    setVegetationVisualTime(0);
    assert.equal(vegetationVisualTime(5), 0);
    setVegetationVisualTime(12);
    assert.equal(vegetationVisualTime(100), 12);
    assert.throws(() => setVegetationVisualTime(NaN));
    assert.equal(vegetationVisualTimeOverride(), 12);
  } finally { setVegetationVisualTime(null); }
  assert.equal(vegetationVisualTime(100), 100);
});
