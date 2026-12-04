import { readFile, mkdir, writeFile, rename, rm, mkdtemp } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

const texturePath = /^src\/app\/public\/textures\/leaves\/[a-z0-9_-]+\.png$/;

export function validateTextureLock(lock) {
  if (!texturePath.test(lock?.path) || !/^[a-f0-9]{64}$/.test(lock.sha256) ||
      !Number.isSafeInteger(lock.bytes) || lock.bytes < 1 || lock.bytes > 16 * 1024 * 1024) {
    throw new Error('Invalid upstream texture lock.');
  }
  return lock;
}

export function assertTextureBytes(bytes, lock) {
  validateTextureLock(lock);
  if (bytes.length !== lock.bytes || createHash('sha256').update(bytes).digest('hex') !== lock.sha256 ||
      !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error('Upstream texture integrity failed: ' + lock.path);
}

export async function resolveLockedTexture(config, name, offline = false) {
  const lock = validateTextureLock(config.upstreamTextures[name]);
  const root = resolve('tmp/ez-tree-textures', config.upstream);
  const file = join(root, lock.sha256 + '.png');
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (error) {
    if (error.code !== 'ENOENT' || offline) throw error;
    const url = `https://media.githubusercontent.com/media/dgreenheck/ez-tree/${config.upstream}/${lock.path}`;
    const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error('Upstream texture download failed: ' + response.status);
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > lock.bytes) throw new Error('Upstream texture exceeded locked size.');
        chunks.push(value);
      }
    } finally { await reader.cancel(); }
    bytes = Buffer.concat(chunks);
    assertTextureBytes(bytes, lock);
    await mkdir(root, {recursive: true});
    const stage = await mkdtemp(join(root, 'stage-'));
    try {
      const temporary = join(stage, 'texture.png');
      await writeFile(temporary, bytes);
      try { await rename(temporary, file); }
      catch (error) {
        if (!['EEXIST','EPERM'].includes(error.code)) throw error;
        assertTextureBytes(await readFile(file), lock);
      }
    } finally { await rm(stage, {recursive: true, force: true}); }
  }
  assertTextureBytes(bytes, lock);
  return file;
}
