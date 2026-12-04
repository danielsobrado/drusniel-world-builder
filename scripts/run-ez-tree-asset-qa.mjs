import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadConfig } from './lib/ez-tree/config.mjs';
import { validateCandidateDirectory } from './lib/ez-tree/validate.mjs';
import { assertRepeatableGeneration, parseGenerationResult } from './lib/ez-tree/asset-qa-result.mjs';

const { values } = parseArgs({ options: {offline: {type: 'boolean', default: false}} });
const config = await loadConfig();

async function generate(offline) {
  const args = ['scripts/generate-ez-tree-candidates.mjs', '--result-json', ...(offline ? ['--offline'] : [])];
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {stdio: ['ignore', 'pipe', 'inherit']});
    let log = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      process.stdout.write(chunk);
      log += chunk;
      if (log.length > 1024 * 1024) child.kill();
    });
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0 ? resolve(log) : reject(new Error('Generation failed: ' + (signal ?? code))));
  });
  return parseGenerationResult(stdout);
}

const first = await generate(values.offline);
const second = await generate(true);
assertRepeatableGeneration(first, second);
const expected = config.recipes.reduce((sum, recipe) => sum + recipe.seeds.length, 0);
if (first.prototypes !== expected) throw new Error('Incorrect generated prototype count.');
const { results } = await validateCandidateDirectory(first.directory, config);
if (results.length !== expected * config.lods.length) throw new Error('Incorrect generated LOD count.');
console.log(`[ez-tree] Asset QA passed: ${expected} prototypes, ${results.length} GLBs, reproducible manifest ${first.manifestHash}`);
console.log('[ez-tree] This does not establish visual or GPU acceptance.');
