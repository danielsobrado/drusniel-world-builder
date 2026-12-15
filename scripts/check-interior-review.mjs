import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { baseline } from './lib/interior-review/baseline.mjs';
import { reviewWorld } from './lib/interior-review/world.mjs';
import { checkTavern } from './lib/interior-review/tavern.mjs';

const control = 'docs/plans/interior-hybrid-gi/fixtures/marlne.json';
const output = 'tmp/interior-review/marlne.json';
const world = reviewWorld();
const result = await baseline(world);
const json = JSON.stringify(result, (_, value) => {
  if (typeof value !== 'number') return value;
  if (!Number.isFinite(value)) throw new Error('Non-finite review value');
  return Number(value.toFixed(8));
}, 2) + '\n';
mkdirSync('tmp/interior-review', { recursive: true });
writeFileSync(output, json);
for (const { building, samples, procedural, scanned } of result.rooms) {
  console.log(building.kind, samples, 'round-trip samples, triangles', procedural.triangles, 'procedural /', scanned.triangles, 'scanned');
}
if (process.argv.includes('--candidate')) {
  console.log('Candidate only. Review', output);
} else {
  if (!isDeepStrictEqual(JSON.parse(json), JSON.parse(readFileSync(control, 'utf8')))) {
    throw new Error('Interior baseline changed. Inspect git diff --no-index ' + control + ' ' + output);
  }
  console.log('Interior baseline matches', control);
  checkTavern(world, result);
}
