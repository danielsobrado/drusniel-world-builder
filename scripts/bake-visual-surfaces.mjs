#!/usr/bin/env node
// P1 supplemental surface bakes (docs/plans/visual-realism/02-material-recipes-2026-12-20.md).
//   node scripts/bake-visual-surfaces.mjs --config config/visual-realism.yaml --out tmp/visual-realism/bakes
//   node scripts/bake-visual-surfaces.mjs ... --check   regenerate in memory, compare every byte
//   --only limestone,granite   bake (and check) just these variants, e.g. the town kit's for public/
// A variant whose noise source is missing is blocked: its old files stay, and --check fails.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import yaml from 'js-yaml';
import { validateVisualRealismConfig } from '../src/render/realism/validateVisualRealismConfig.js';
import { resolveRecipeTable } from '../src/render/realism/recipes/resolveRecipeTable.js';
import { bakeSurfaceRecipe } from '../src/render/realism/recipes/bakeSurfaceRecipe.js';
import { bakeNoiseMask } from '../src/render/realism/recipes/bakeNoiseMask.js';
import { loadNoiseSources } from './lib/visual-surface-sources.mjs';

function argument(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const root = process.cwd();
const configPath = argument('--config', 'config/visual-realism.yaml');
const outDir = resolve(root, argument('--out', 'tmp/visual-realism/bakes'));
const check = process.argv.includes('--check');
const only = argument('--only', null)?.split(',').map(s => s.trim()).filter(Boolean) ?? null;

const config = validateVisualRealismConfig(yaml.load(readFileSync(join(root, configPath), 'utf8')));
const table = resolveRecipeTable(config.parameters.P1);
const sourceNames = [...Object.values(table.signals).map(s => s.source), ...table.maskChannels];
const { sources, missing } = await loadNoiseSources(root, table.noiseLibrary, sourceNames);

const json = value => `${JSON.stringify(value, null, 2)}\n`;
const files = new Map();
const blocked = [];
const variants = [];
const unknown = only?.filter(id => !table.variants.some(v => v.id === id)) ?? [];
if (unknown.length) {
  console.error(`unknown variants: ${unknown.join(', ')}`);
  process.exit(1);
}
for (const variant of table.variants.filter(v => !only || only.includes(v.id))) {
  const family = table.families[variant.family];
  const absent = family.signals.map(s => table.signals[s].source).filter(name => missing[name]);
  if (absent.length) {
    blocked.push({ variant: variant.id, reason: absent.map(name => missing[name]).join('; ') });
    continue;
  }
  const { bytes, sidecar } = await bakeSurfaceRecipe(table, variant, sources);
  files.set(`${variant.id}.bin`, bytes);
  files.set(`${variant.id}.json`, Buffer.from(json(sidecar)));
  variants.push({ id: variant.id, family: variant.family, bin: `${variant.id}.bin`, sidecar: `${variant.id}.json`,
    byteLength: sidecar.byteLength, recipeDigest: sidecar.recipeDigest, payloadDigest: sidecar.payloadDigest, hasHeight: sidecar.hasHeight });
}
let mask = null;
const maskAbsent = table.maskChannels.filter(name => missing[name]);
if (table.maskChannels.length && !maskAbsent.length) {
  const { bytes, sidecar } = await bakeNoiseMask(table.maskChannels, sources);
  files.set('noise-mask.bin', bytes);
  files.set('noise-mask.json', Buffer.from(json(sidecar)));
  mask = { bin: 'noise-mask.bin', sidecar: 'noise-mask.json', payloadDigest: sidecar.payloadDigest };
} else if (maskAbsent.length) {
  blocked.push({ variant: 'noise-mask', reason: maskAbsent.map(name => missing[name]).join('; ') });
}
const manifest = {
  schema: 1,
  config: configPath,
  attribution: table.attribution,
  sources: Object.fromEntries(Object.entries(sources).map(([name, s]) => [name, { path: s.path, sha256: s.sha256 }])),
  missing,
  variants,
  mask,
  blocked,
};
files.set('manifest.json', Buffer.from(json(manifest)));

if (check) {
  const problems = blocked.map(b => `blocked ${b.variant}: ${b.reason}`);
  for (const [name, bytes] of files) {
    const path = join(outDir, name);
    if (!existsSync(path)) problems.push(`missing ${name}`);
    else if (!Buffer.from(bytes).equals(readFileSync(path))) problems.push(`differs ${name}`);
  }
  if (problems.length) {
    console.error(`visual surfaces check FAILED (${problems.length}):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`visual surfaces check passed: ${files.size} files byte-identical in ${outDir}`);
} else {
  mkdirSync(outDir, { recursive: true });
  // Atomic publish: write beside, then rename over the old file. Blocked variants keep theirs.
  for (const [name, bytes] of files) {
    const path = join(outDir, name);
    writeFileSync(`${path}.tmp`, bytes);
    renameSync(`${path}.tmp`, path);
  }
  const total = variants.reduce((sum, v) => sum + v.byteLength, 0);
  console.log(`baked ${variants.length} variants (${total} bytes) + ${mask ? 'mask' : 'no mask'} → ${outDir}`);
  if (blocked.length) {
    console.error(`blocked: ${blocked.map(b => b.variant).join(', ')}`);
    process.exit(1);
  }
}
