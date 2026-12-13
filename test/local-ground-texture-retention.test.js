import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalGroundHeight } from '../src/editor/stylized/ambient/LocalGroundHeight.js';

test('ground disposal waits for all pending compute texture users', () => {
  const ground = new LocalGroundHeight({ getHeight: () => 0 });
  let disposals = 0;
  ground.texture.addEventListener('dispose', () => disposals++);
  const releaseA = ground.retainTexture();
  const releaseB = ground.retainTexture();
  ground.dispose();
  assert.equal(ground.ready, false);
  assert.equal(disposals, 0);
  assert.throws(() => ground.retainTexture(), /disposed/);
  releaseA();
  releaseA();
  assert.equal(disposals, 0);
  releaseB();
  ground.dispose();
  assert.equal(disposals, 1);
});

test('unretained ground disposes immediately and only once', () => {
  const ground = new LocalGroundHeight({ getHeight: () => 0 });
  let disposals = 0;
  ground.texture.addEventListener('dispose', () => disposals++);
  ground.dispose();
  ground.dispose();
  assert.equal(disposals, 1);
});
