import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSweep, validateVariant, resolveLabPose } from '../scripts/lib/vegetation-lab-config.mjs';

const config = () => ({ schemaVersion: 1, viewport: { width: 1280, height: 720 },
  lighting: { preset: 'highfield', hour: 12, weather: 'off' }, framesPerVariant: 8, timeoutMs: 30000, maxVariants: 4,
  variants: [{ id: 'bright', parameters: { sharedFill: 1.25 } }] });

test('valid sweep preserves bounded explicit variants', () => {
  assert.deepEqual(validateSweep(config()).variants, config().variants);
});
test('rejects unsafe names, reserved IDs, unknown and out-of-range parameters', () => {
  for (const variant of [
    { id: '../x', parameters: {} }, { id: 'baseline', parameters: {} },
    { id: 'x', parameters: { unknown: 1 } }, { id: 'x', parameters: { transmission: NaN } },
    { id: 'x', parameters: { sharedFill: 3 } },
  ]) assert.throws(() => validateVariant(variant));
  assert.throws(() => validateVariant({ id: 'x', parameters: {} }, new Set(['x'])));
});
test('rejects incompatible lighting and duplicate variants', () => {
  const wet = config(); wet.lighting.weather = 'rain'; assert.throws(() => validateSweep(wet));
  const duplicate = config(); duplicate.variants.push(duplicate.variants[0]); assert.throws(() => validateSweep(duplicate));
});
test('pose is exact and never silently substituted', () => {
  const pose = { id: 'crown-mid', x: 1, z: 2, yaw: 0, pitch: 0.3, mode: 'player' };
  const manifest = { schemaVersion: 1, poses: [pose] };
  assert.equal(resolveLabPose(manifest, 'crown-mid'), pose);
  assert.throws(() => resolveLabPose(manifest, 'missing'));
  assert.throws(() => resolveLabPose({ ...manifest, poses: [pose, pose] }, 'crown-mid'));
});
