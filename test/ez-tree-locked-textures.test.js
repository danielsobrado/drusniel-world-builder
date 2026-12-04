import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { assertTextureBytes, validateTextureLock } from '../scripts/lib/ez-tree/locked-textures.mjs';
const bytes = Buffer.from([137,80,78,71,13,10,26,10]);
const lock = {path: 'src/app/public/textures/leaves/pine.png', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')};
test('locked texture enforces content and byte count', () => {
  assert.doesNotThrow(() => assertTextureBytes(bytes, lock));
  assert.throws(() => assertTextureBytes(Buffer.alloc(bytes.length), lock), /integrity/);
  assert.throws(() => assertTextureBytes(Buffer.concat([bytes, bytes]), lock), /integrity/);
});
test('locked texture paths cannot escape the upstream leaf directory', () => {
  assert.throws(() => validateTextureLock({...lock, path: 'src/app/public/textures/leaves/../pine.png'}));
});
