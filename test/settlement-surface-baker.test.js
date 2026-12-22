import test from 'node:test';
import assert from 'node:assert/strict';
import { Texture } from 'three';
import { SettlementSurfaceBaker } from '../src/editor/world/settlements/surfaces/SettlementSurfaceBaker.js';

const SET = Object.freeze({ surface: 'brick-english', tileMetres: 1.35, size: 64, repeat: 1.25 });

function fixture() {
  const renderer = { backend: {} };
  const calls = [];
  let disposed = 0;
  const baker = {
    async bake(recipe, options) {
      calls.push({ recipe, options });
      options.checkpoint();
      return { color: new Texture(), normal: new Texture(), arm: new Texture(), masks: new Texture(), dispose() { disposed += 1; } };
    },
    dispose() {},
  };
  return { renderer, calls, disposed: () => disposed, surfaces: new SettlementSurfaceBaker(renderer, { baker }) };
}

test('a baked set repeats at its own scale and survives per-object clean-up', async () => {
  const f = fixture();
  const set = await f.surfaces.bake('brick', SET);
  assert.equal(f.calls[0].recipe.family, 'masonry');
  assert.equal(f.calls[0].options.size, SET.size);
  for (const map of [set.color, set.normal, set.arm]) {
    assert.equal(map.repeat.x, SET.repeat);
    assert.equal(map.userData.sharedSurface, true);
  }
  set.dispose();
  assert.equal(f.disposed(), 1);
});

test('a set may change how its preset has aged without changing the preset', async () => {
  const f = fixture();
  await f.surfaces.bake('brick', { ...SET, weather: { exposure: 2 } });
  await f.surfaces.bake('brick', SET);
  assert.equal(f.calls[0].recipe.weather.exposure, 2);
  assert.equal(f.calls[1].recipe.weather.exposure, undefined);
  assert.equal(f.calls[0].recipe.weather.bloom, f.calls[1].recipe.weather.bloom);
});

test('a set nobody wants any longer stops at the next pass', async () => {
  const f = fixture();
  await assert.rejects(f.surfaces.bake('brick', SET, () => { throw new Error('superseded'); }), /superseded/);
});

test('a bake cannot outlive its graphics device', async () => {
  const f = fixture();
  f.renderer._isDeviceLost = true;
  await assert.rejects(f.surfaces.bake('brick', SET), /lost its graphics device/);
});
