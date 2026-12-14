import test from 'node:test';
import assert from 'node:assert/strict';
import { createResidentClipCache } from '../src/editor/actors/ResidentClipCache.js';

const template = () => ({ gltf: { animations: [{ name: 'Walk' }, { name: 'Run' }, { name: 'Other' }] },
  definition: { clips: { walk: 'Walk', run: 'Run' }, rootMotion: {} } });

test('resident templates share derived clips but different templates never alias', () => {
  let calibrations = 0, poses = 0;
  const cache = createResidentClipCache({ calibrate(clip) { calibrations++; return { ...clip }; },
    standing(model, walk) { poses++; return { model, walk }; } });
  const a = template(), b = template(), model = {};
  const first = cache.get(a, model);
  assert.equal(cache.get(a, {}), first);
  assert.equal(first.idle.walk, first.clips[0]);
  assert.equal(first.clips[2], a.gltf.animations[2]);
  assert.notEqual(cache.get(b, {}), first);
  assert.equal(calibrations, 4);
  assert.equal(poses, 2);
});

test('authored idle is retained and failures do not poison a template', () => {
  const a = template(); a.definition.clips.idle = 'Other';
  let fail = true;
  const cache = createResidentClipCache({ calibrate(clip) { if (fail) throw Error('failed'); return clip; },
    standing() { throw Error('not needed'); } });
  assert.throws(() => cache.get(a, {}), /failed/);
  fail = false;
  assert.equal(cache.get(a, {}).idle, a.gltf.animations[2]);
});

test('disabled sharing derives the original per-resident clips', () => {
  const a = template();
  let poses = 0;
  const cache = createResidentClipCache({ enabled: false, calibrate: clip => ({ ...clip }),
    standing() { poses++; return {}; } });
  assert.notEqual(cache.get(a, {}), cache.get(a, {}));
  assert.equal(poses, 2);
});
