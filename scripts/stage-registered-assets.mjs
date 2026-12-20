#!/usr/bin/env node
/**
 * Stages every GLB the asset registry allows the repository to hold
 * (`commit: true`) and lists committed GLBs it does not allow. `*.glb` stays in
 * .gitignore, so nothing enters git except through the registry.
 *
 * Usage: node scripts/stage-registered-assets.mjs [--dry-run] [--untrack]
 *   --untrack  also `git rm --cached` committed GLBs the registry refuses and
 *              that no `review` entry holds.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AssetRegistry, REGISTRY_FILE } from '../src/editor/assets/registry/AssetRegistry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');
const untrack = process.argv.includes('--untrack');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const BATCH = 100;

const registry = new AssetRegistry(JSON.parse(fs.readFileSync(path.join(root, REGISTRY_FILE), 'utf8')));
const tracked = new Set(git('ls-files', '-z', '--', '*.glb').split('\0').filter(Boolean));
const toStage = registry.committable()
  .filter((record) => record.onDisk && fs.existsSync(path.join(root, record.path)))
  .map((record) => record.path);
const refused = [...tracked].filter((file) => !registry.get(file)?.commit);

for (let index = 0; index < toStage.length && !dryRun; index += BATCH) {
  git('add', '-f', '--', ...toStage.slice(index, index + BATCH));
}
const megabytes = toStage.reduce((sum, file) => sum + registry.get(file).bytes, 0) / 1048576;
console.log(`${dryRun ? 'would stage' : 'staged'} ${toStage.length} committable GLBs (${megabytes.toFixed(1)} MB)`);

for (const file of refused) {
  const record = registry.get(file);
  const held = record?.review;
  console.log(`${held ? 'held for review' : 'refused'}: ${file} — ${held ?? record?.notCommittedBecause ?? 'not in the registry'}`);
  if (untrack && !held && !dryRun) git('rm', '--cached', '--quiet', '--', file);
}
