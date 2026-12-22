#!/usr/bin/env node
/**
 * Builds assets/asset-registry.json: one record per GLB with its source, author,
 * licence, whether the repository may hold it, triangles, textures, style,
 * biomes and where it is used — and regenerates the credits block in
 * THIRD_PARTY_NOTICES.md from it. See docs/guides/assets/asset-registry-2026-12-20.md.
 *
 * Usage: node scripts/build-asset-registry.mjs [--check]
 *   --check  write nothing; exit 1 if the registry or the credits are stale.
 *
 * A file absent from this machine keeps its previous record, so a partial
 * checkout never erases what a complete one measured.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glbStats } from './lib/asset-registry/glbStats.mjs';
import { readLineage, repoPath } from './lib/asset-registry/lineage.mjs';
import { readUsage } from './lib/asset-registry/usage.mjs';
import { commitPolicy, loadProvenance, resolveProvenance } from './lib/asset-registry/provenance.mjs';
import { creditsMarkdown, withCredits } from './lib/asset-registry/credits.mjs';
import { REGISTRY_FILE, roleOf } from '../src/editor/assets/registry/AssetRegistry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTICES = 'THIRD_PARTY_NOTICES.md';
const SCAN_ROOTS = ['public', 'assets', 'assets-src'];
const SKIP_DIRECTORIES = new Set(['node_modules', '.git', 'tmp', 'dist']);
/** GitHub refuses files over 100 MiB; leave headroom for a rebuild that grows a little. */
const COMMIT_LIMIT_BYTES = 95 * 1024 * 1024;

function glbFiles(directory, found = []) {
  if (!fs.existsSync(directory)) return found;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) glbFiles(path.join(directory, entry.name), found);
    } else if (entry.name.toLowerCase().endsWith('.glb')) {
      found.push(path.relative(root, path.join(directory, entry.name)).replaceAll('\\', '/'));
    }
  }
  return found;
}

function previousRecords() {
  const file = path.join(root, REGISTRY_FILE);
  if (!fs.existsSync(file)) return new Map();
  return new Map(JSON.parse(fs.readFileSync(file, 'utf8')).assets.map((record) => [record.path, record]));
}

const sorted = (values) => [...values].sort();

async function buildRegistry() {
  const provenance = await loadProvenance(root);
  const { parents, recorded } = readLineage(root);
  const usage = readUsage(root);
  const previous = previousRecords();
  const onDisk = new Set(SCAN_ROOTS.flatMap((directory) => glbFiles(path.join(root, directory))));
  const stats = new Map();
  for (const file of onDisk) stats.set(file, glbStats(fs.readFileSync(path.join(root, file)), file));

  // Sources named by a manifest or an embedded link are registered even when absent here.
  const known = new Set([...onDisk, ...previous.keys()]);
  for (const child of [...parents.keys()]) if (!known.has(child)) parents.delete(child);
  const upstream = new Map();
  for (const file of onDisk) {
    if (parents.has(file)) continue;
    const derivedFrom = stats.get(file).embedded.derivedFrom;
    const local = repoPath(root, derivedFrom);
    // A link into another project (the donor's own path) is recorded, not followed.
    if (local && !/^[a-z]:|^\//i.test(local) && fs.existsSync(path.join(root, local))) parents.set(file, { path: local, builder: null });
    else if (derivedFrom) upstream.set(file, derivedFrom.replaceAll('\\', '/'));
    // The optimiser's convention: public/assets/x is published from assets/runtime-sources/x.
    const conventional = file.replace(/^public\/assets\//, 'assets/runtime-sources/');
    if (!parents.has(file) && conventional !== file && onDisk.has(conventional)) {
      parents.set(file, { path: conventional, builder: 'scripts/optimize-runtime-assets.mjs' });
    }
  }
  for (const { path: parent } of parents.values()) known.add(parent);

  const records = new Map();
  const resolve = (file, visiting = new Set()) => {
    if (records.has(file)) return records.get(file);
    if (visiting.has(file)) return null;
    visiting.add(file);
    const link = parents.get(file);
    const parent = link ? resolve(link.path, visiting) : null;
    const measured = stats.get(file) ?? null;
    const kept = measured ? null : previous.get(file);
    const resolved = resolveRecord(provenance, file, { measured, kept, parent, link, recorded: recorded.get(file), upstream: upstream.get(file) ?? kept?.upstream ?? null });
    records.set(file, resolved);
    return resolved;
  };
  for (const file of known) resolve(file);

  // Usage flows from what the game loads back to every file it was made from.
  for (const [file, uses] of usage) {
    for (let current = records.get(file); current; current = current.derivedFrom ? records.get(current.derivedFrom) : null) {
      uses.usedBy.forEach((use) => current.usedBy.add(use));
      uses.biomes.forEach((biome) => current.biomes.add(biome));
      if (uses.anyBiome) current.anyBiome = true;
    }
  }
  for (const record of records.values()) {
    if (record.derivedFrom && records.has(record.derivedFrom)) records.get(record.derivedFrom).outputs.add(record.path);
  }

  const assets = sorted(records.keys()).map((file) => finalise(records.get(file)));
  return { provenance, registry: { version: 1, generator: 'scripts/build-asset-registry.mjs', provenance: 'config/asset-provenance.yaml', assets } };
}

function resolveRecord(provenance, file, { measured, kept, parent, link, recorded, upstream }) {
  const embedded = measured?.embedded ?? null;
  const origin = resolveProvenance(provenance, file, { embedded, recorded, parent });
  const bytes = measured?.bytes ?? kept?.bytes ?? null;
  const policy = commitPolicy(provenance, origin.licence, bytes, COMMIT_LIMIT_BYTES);
  const review = provenance.review.find((item) => item.matches(file));
  const geometry = measured ? withoutEmbedded(measured) : pickGeometry(kept);
  return {
    path: file,
    role: roleOf(file),
    onDisk: Boolean(measured),
    ...origin,
    commit: policy.commit,
    notCommittedBecause: policy.why,
    review: review?.why ?? null,
    derivedFrom: link?.path ?? null,
    upstream,
    madeBy: link?.builder ?? origin.builder ?? null,
    outputs: new Set(),
    usedBy: new Set(),
    biomes: new Set(),
    anyBiome: false,
    ...geometry,
  };
}

const GEOMETRY_KEYS = ['bytes', 'sha256', 'triangles', 'meshes', 'materials', 'animations', 'skinned', 'sizeMeters', 'textures', 'maxTextureSize', 'extensions', 'generator'];

function withoutEmbedded({ embedded, ...measured }) {
  return measured;
}

function pickGeometry(kept) {
  return Object.fromEntries(GEOMETRY_KEYS.map((key) => [key, kept?.[key] ?? null]));
}

function finalise(record) {
  const { builder, ...rest } = record;
  return {
    ...rest,
    outputs: sorted(record.outputs),
    usedBy: sorted(record.usedBy),
    biomes: record.anyBiome ? ['any'] : sorted(record.biomes),
    anyBiome: undefined,
  };
}

const serialise = (value) => `${JSON.stringify(value, null, 1)}\n`;

async function main() {
  const check = process.argv.includes('--check');
  const { provenance, registry } = await buildRegistry();
  const registryText = serialise(registry);
  const noticesPath = path.join(root, NOTICES);
  const notices = fs.readFileSync(noticesPath, 'utf8');
  const noticesText = withCredits(notices, creditsMarkdown(registry.assets, provenance.licences));
  const registryPath = path.join(root, REGISTRY_FILE);
  const current = fs.existsSync(registryPath) ? fs.readFileSync(registryPath, 'utf8') : '';
  const stale = [current !== registryText && REGISTRY_FILE, notices !== noticesText && NOTICES].filter(Boolean);
  if (check) {
    if (stale.length) {
      console.error(`stale: ${stale.join(', ')} — run npm run assets:registry`);
      process.exit(1);
    }
    console.log(`asset registry is current (${registry.assets.length} GLBs)`);
    return;
  }
  fs.writeFileSync(registryPath, registryText);
  fs.writeFileSync(noticesPath, noticesText);
  const counts = {};
  for (const record of registry.assets) counts[record.licence] = (counts[record.licence] ?? 0) + 1;
  console.log(`registered ${registry.assets.length} GLBs; committable ${registry.assets.filter((record) => record.commit).length}`, counts);
}

await main();
