import test from 'node:test';
import assert from 'node:assert/strict';
import { getForgedIronPbrMaps, getWovenCanvasPbrMaps, getRippledGlassPbrMaps } from '../src/editor/assets/detailPbrMaps.js';

test('detail PBR maps build the mips their trilinear filter samples', () => {
  for (const maps of [getForgedIronPbrMaps(), getWovenCanvasPbrMaps(), getRippledGlassPbrMaps()]) {
    assert.ok(maps.normal.generateMipmaps && maps.arm.generateMipmaps);
  }
});
