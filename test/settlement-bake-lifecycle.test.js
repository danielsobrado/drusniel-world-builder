import test from 'node:test';
import assert from 'node:assert/strict';
import { SettlementProceduralBaker } from '../src/editor/world/settlements/surfaces/SettlementProceduralBaker.js';

test('settlement bake restores renderer target and MRT after binding or drawing fails', () => {
  const original = {}, oldMrt = {};
  const next = {}, newMrt = {};
  let current = original, mrt = oldMrt, failBinding = true;
  const baker = Object.create(SettlementProceduralBaker.prototype);
  baker.renderer = {
    getRenderTarget: () => current, getMRT: () => mrt,
    setMRT(value) { mrt = value; },
    setRenderTarget(value) {
      current = value;
      if (value === next && failBinding) throw Error('binding');
    },
  };
  assert.throws(() => baker.draw(next, newMrt, () => {}), /binding/);
  assert.equal(current, original); assert.equal(mrt, oldMrt);
  failBinding = false;
  assert.throws(() => baker.draw(next, newMrt, () => { throw Error('drawing'); }), /drawing/);
  assert.equal(current, original); assert.equal(mrt, oldMrt);
});

test('failed settlement GPU texture copy disposes the newly initialized map', () => {
  let disposals = 0;
  const baker = Object.create(SettlementProceduralBaker.prototype);
  baker.renderer = {
    initTexture(map) { map.addEventListener('dispose', () => disposals++); },
    copyTextureToTexture() { throw Error('copy failed'); },
  };
  assert.throws(() => baker.keep({ width: 2, height: 2, texture: {} }), /copy failed/);
  assert.equal(disposals, 1);
});
