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
const all = [...globSync('test/**/*.test.js', { cwd: root }), ...globSync('tests/**/*.test.js', { cwd: root })].sort();
const fast = all.filter((file) => !slow.has(file));

const args = process.argv.slice(2);
if (args.includes('--list')) {
  console.log(fast.join('\n'));
  console.log(`# ${fast.length} fast of ${all.length} test files (${slow.size} slow excluded)`);
  process.exit(0);
}

console.log(`fast subset: ${fast.length} of ${all.length} test files (${slow.size} slow excluded; full suite: npm test)`);
const child = spawn('node', ['--test', ...args, ...fast], { cwd: root, stdio: 'inherit' });
child.on('close', (code) => process.exit(code ?? 1));
