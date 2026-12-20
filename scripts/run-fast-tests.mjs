#!/usr/bin/env node
/**
 * Fast test subset for everyday runs: every test file except the known
 * slow tail listed in scripts/slow-tests.json (profiled 2026-12-19; files
 * over ~2s each on a small VM, mostly full-scale settlement/interior/
 * biome generation). The full suite remains `npm test` — run it before
 * pushing anything that touches the excluded areas.
 *
 * Usage: node scripts/run-fast-tests.mjs [--list] [extra node --test args]
 */
import { spawn } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const slow = new Set(JSON.parse(readFileSync(path.join(root, 'scripts/slow-tests.json'), 'utf8')).files);
// globSync yields backslash paths on Windows; slow-tests.json uses forward slashes.
const toPosix = (file) => file.split(path.sep).join('/');
const all = [...globSync('test/**/*.test.js', { cwd: root }), ...globSync('tests/**/*.test.js', { cwd: root })]
  .map(toPosix)
  .sort();
const fast = all.filter((file) => !slow.has(file));

const args = process.argv.slice(2);
if (args.includes('--list')) {
  console.log(fast.join('\n'));
  console.log(`# ${fast.length} fast of ${all.length} test files (${slow.size} slow excluded)`);
  process.exit(0);
}

console.log(`fast subset: ${fast.length} of ${all.length} test files (${slow.size} slow excluded; full suite: npm test)`);
// Windows caps a command line near 32K characters, so the file list goes in batches.
const MAX_ARGS_LENGTH = 24_000;
const batches = [[]];
let length = 0;
for (const file of fast) {
  if (length + file.length + 1 > MAX_ARGS_LENGTH && batches.at(-1).length) {
    batches.push([]);
    length = 0;
  }
  batches.at(-1).push(file);
  length += file.length + 1;
}

const run = (files) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['--test', ...args, ...files], { cwd: root, stdio: 'inherit' });
  child.on('close', (code) => resolve(code ?? 1));
});

let failed = 0;
for (const [index, files] of batches.entries()) {
  if (batches.length > 1) console.log(`\n# batch ${index + 1} of ${batches.length}: ${files.length} files`);
  if (await run(files) !== 0) failed += 1;
}
if (failed) console.log(`\n# ${failed} of ${batches.length} batches failed`);
process.exit(failed ? 1 : 0);
