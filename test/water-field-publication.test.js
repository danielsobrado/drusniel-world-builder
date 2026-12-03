import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWaterFieldUpload, planWaterFieldUpload } from '../src/editor/stylized/WaterFieldPublication.js';

function fixture() {
  const page = {
    waterFieldPixels: new Uint16Array([1, 2]),
    waterFlowPixels: new Uint8Array([3, 4]),
    waterAppearancePixels: new Uint8Array([5, 6]),
  };
  const slot = { uploadedPage: page };
  for (const name of ['waterField', 'waterFlow', 'waterAppearance']) {
    slot[`${name}Pixels`] = page[`${name}Pixels`].slice();
    slot[`${name}Texture`] = { needsUpdate: false };
  }
  return { slot, page };
}

test('a water revision uploads only changed integer-encoded textures', () => {
  const { slot, page } = fixture();
  page.waterFlowPixels[1] = 9;
  const plan = planWaterFieldUpload(slot, page);
  assert.deepEqual(plan, { fields: ['waterFlow'], bytes: 2 });
  assert.equal(slot.waterFlowPixels[1], 4);
  applyWaterFieldUpload(slot, page, plan);
  assert.deepEqual(slot.waterFlowPixels, page.waterFlowPixels);
  assert.equal(slot.waterFlowTexture.needsUpdate, true);
  assert.equal(slot.waterFieldTexture.needsUpdate, false);
  assert.equal(slot.waterAppearanceTexture.needsUpdate, false);
  assert.deepEqual(planWaterFieldUpload(slot, page), { fields: [], bytes: 0 });
});

test('a reassigned slot retains full water field publication', () => {
  const { slot, page } = fixture();
  const next = { ...page };
  const plan = planWaterFieldUpload(slot, next);
  assert.deepEqual(plan, { fields: ['waterField', 'waterFlow', 'waterAppearance'], bytes: 8 });
  applyWaterFieldUpload(slot, next, plan);
  assert.equal(slot.waterFieldTexture.needsUpdate, true);
  assert.equal(slot.waterFlowTexture.needsUpdate, true);
  assert.equal(slot.waterAppearanceTexture.needsUpdate, true);
});
