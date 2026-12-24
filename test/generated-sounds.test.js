import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { load } from 'js-yaml';

import { plannedSounds } from '../scripts/lib/sound-plan.mjs';
import { gainMp3 } from '../scripts/lib/mp3-gain.mjs';

const planned = plannedSounds(load(readFileSync('config/generated-sounds.yaml', 'utf8')));

test('every generated sound of the config is on disk, and the game names just those', () => {
  for (const { file } of planned) assert.ok(existsSync(`public/${file}`), `${file} is missing: npm run generate:sounds`);
  const named = ['ambient', 'weather'].flatMap((name) => [...readFileSync(`src/editor/audio/${name}_soundscape.js`, 'utf8')
    .matchAll(/generatedSounds\('([a-z-]+)', (\d+)\)/g)])
    .flatMap(([, name, count]) => Array.from({ length: Number(count) }, (_, i) => `${name}-${String(i + 1).padStart(2, '0')}.mp3`));
  const onDisk = readdirSync('public/audio/ambience').filter((file) => file.endsWith('.mp3'));
  assert.deepEqual(named.sort(), onDisk.sort());
});

test('changing the gain of an MP3 keeps its size and frames, and can be undone', () => {
  const source = readFileSync(`public/${planned.find(({ loop }) => !loop).file}`);
  const louder = gainMp3(source, 4);
  assert.ok(louder.frames > 50);
  assert.equal(louder.bytes.length, source.length);
  assert.notDeepEqual(louder.bytes, source);
  assert.deepEqual(gainMp3(louder.bytes, -4).bytes, source);
});
