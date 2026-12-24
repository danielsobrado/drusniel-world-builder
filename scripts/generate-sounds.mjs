/**
 * Make the sounds of config/generated-sounds.yaml that are not there yet, and level them.
 *
 *   npm run generate:sounds                    generate what is missing (spends ElevenLabs credits)
 *   npm run generate:sounds -- --only cuckoo   just these names, comma separated
 *   npm run generate:sounds -- --list          say what is missing and generate nothing
 *
 * To replace a take, delete its file and run this again.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

import { withAudioMeasure } from './lib/audio-measure.mjs';
import { GAIN_STEP_DB, gainMp3 } from './lib/mp3-gain.mjs';
import { plannedSounds } from './lib/sound-plan.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
/** The account composes two pieces of music at a time. */
const PARALLEL = 2;
const PEAK_DB = -1.5;

const argument = (name) => { const at = process.argv.indexOf(name); return at < 0 ? null : process.argv[at + 1]; };
const only = argument('--only')?.split(',');
const config = yaml.load(await readFile(path.join(root, 'config/generated-sounds.yaml'), 'utf8'));
const missing = plannedSounds(config)
  .filter((sound) => (!only || only.includes(sound.name)) && !existsSync(path.join(root, 'public', sound.file)));

console.log(`${missing.length} sounds to generate, ${missing.reduce((sum, sound) => sum + sound.seconds, 0)} seconds.`);
if (missing.length && !process.argv.includes('--list')) await generate();

async function generate() {
  const { elevenlabs } = await import('./lib/elevenlabs.mjs');
  let credits = 0;
  const failed = [];
  await withAudioMeasure(async (measure) => {
    const levels = new Map();
    const levelOf = (match) => {
      if (!levels.has(match)) levels.set(match, readFile(path.join(root, 'public/audio/cc0', match)).then(measure).then(({ rms }) => rms));
      return levels.get(match);
    };
    const make = async (sound) => {
      const { data, rawResponse } = await (sound.music
        ? elevenlabs.music.compose({
          prompt: sound.prompt, musicLengthMs: sound.seconds * 1000, forceInstrumental: true,
          modelId: sound.music, outputFormat: config.format,
        }, { maxRetries: 4, timeoutInSeconds: 240 })
        : elevenlabs.textToSoundEffects.convert({
          text: sound.prompt, durationSeconds: sound.seconds, loop: sound.loop,
          promptInfluence: config.influence, modelId: config.model, outputFormat: config.format,
        }, { maxRetries: 4 })).withRawResponse();
      const raw = Buffer.from(await new Response(data).arrayBuffer());
      credits += Number(rawResponse.headers.get('character-cost') ?? 0);
      const before = await measure(raw);
      const target = sound.match ? await levelOf(sound.match) : sound.rms;
      const steps = Math.floor(Math.min(target - before.rms, PEAK_DB - before.peak) / GAIN_STEP_DB);
      const { bytes } = gainMp3(raw, steps);
      const after = await measure(bytes);
      const file = path.join(root, 'public', sound.file);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
      const notes = [
        before.rms < -55 && 'NEARLY SILENT', sound.loop && after.seam > 6 && 'SEAM', !sound.loop && after.lead > 1 && 'LATE START',
        after.rms < target - 6 && 'QUIET',
      ].filter(Boolean).join(' ');
      console.log(`${sound.file.padEnd(42)} ${after.seconds.toFixed(1)}s rms ${after.rms.toFixed(1)} (${target.toFixed(1)}) peak ${after.peak.toFixed(1)} sounding ${after.sounding.toFixed(2)} lead ${after.lead.toFixed(2)} seam ${after.seam.toFixed(1)} ${notes}`);
    };
    const queue = [...missing];
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let sound = queue.shift(); sound; sound = queue.shift()) {
        try { await make(sound); } catch (error) { failed.push(sound.file); console.error(`${sound.file}: ${error.statusCode ?? ''} ${String(error.message).slice(0, 300)}`); }
      }
    }));
  });
  console.log(`${missing.length - failed.length} generated, ${failed.length} failed. Credits: ${credits} for sounds (what music costs is not reported).`);
  if (failed.length) process.exitCode = 1;
}
