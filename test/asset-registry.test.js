import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { AssetRegistry, REGISTRY_FILE, registryPath, roleOf } from '../src/editor/assets/registry/AssetRegistry.js';
import { globPattern } from '../scripts/lib/asset-registry/provenance.mjs';
import { repoPath } from '../scripts/lib/asset-registry/lineage.mjs';
import { imageSize } from '../scripts/lib/asset-registry/glbStats.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const document = JSON.parse(fs.readFileSync(path.join(ROOT, REGISTRY_FILE), 'utf8'));
const registry = new AssetRegistry(document);
const provenance = yaml.load(fs.readFileSync(path.join(ROOT, 'config/asset-provenance.yaml'), 'utf8'));
const tracked = execFileSync('git', ['ls-files', '-z', '--', '*.glb'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);

function glbsOnDisk(directory, found = []) {
  if (!fs.existsSync(directory)) return found;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!['node_modules', '.git', 'tmp', 'dist'].includes(entry.name)) glbsOnDisk(path.join(directory, entry.name), found);
    } else if (entry.name.toLowerCase().endsWith('.glb')) {
      found.push(path.relative(ROOT, path.join(directory, entry.name)).replaceAll('\\', '/'));
    }
  }
  return found;
}

test('every GLB here, committed or local, has a registry record (npm run assets:registry)', () => {
  const missing = ['public', 'assets', 'assets-src'].flatMap((directory) => glbsOnDisk(path.join(ROOT, directory)))
    .filter((file) => !registry.get(file));
  assert.deepEqual(missing, []);
});

test('a committed GLB is one the registry allows, or one held for a named review', () => {
  const refused = tracked.filter((file) => !registry.get(file)?.commit && !registry.get(file)?.review)
    .map((file) => `${file}: ${registry.get(file)?.notCommittedBecause ?? 'unregistered'}`);
  assert.deepEqual(refused, []);
});

test('every record names a known licence, and only licences that allow it are committable', () => {
  for (const record of registry.all()) {
    const terms = provenance.licences[record.licence];
    assert.ok(terms, `${record.path}: unknown licence ${record.licence}`);
    if (record.commit) assert.equal(terms.commit, true, record.path);
    assert.ok(record.commit || record.notCommittedBecause, `${record.path} says why it stays out`);
  }
});

test('the credits name every committed file whose licence asks for attribution', () => {
  const notices = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  for (const record of registry.committable()) {
    if (!provenance.licences[record.licence].attribution) continue;
    assert.ok(record.author || record.title, `${record.path}: an attributed file needs an author or title`);
    if (record.url) assert.ok(notices.includes(record.url), `${record.path}: ${record.url} missing from THIRD_PARTY_NOTICES.md`);
  }
});

test('every review entry still holds back a file, so none outlives its decision', () => {
  const files = registry.all().map((record) => record.path);
  for (const { match } of provenance.review) {
    for (const glob of match) assert.ok(files.some((file) => globPattern(glob).test(file)), `stale review glob ${glob}`);
  }
});

test('lineage leads from a published file back to a registered source', () => {
  for (const record of registry.all()) {
    if (record.derivedFrom) assert.ok(registry.get(record.derivedFrom), `${record.path}: parent ${record.derivedFrom} unregistered`);
  }
  const chain = registry.lineage('/assets/rocks/donor/rocks.glb').map((record) => record.path);
  assert.equal(chain[0], 'public/assets/rocks/donor/rocks.glb');
  assert.ok(chain.length >= 2);
});

test('a path from this checkout at another place is still inside it', () => {
  assert.equal(repoPath('F:/work/game', 'C:\\old\\game\\public\\a.glb'), 'public/a.glb');
  assert.equal(repoPath('F:/work/game', 'C:/old/donor/public/a.glb'), 'C:/old/donor/public/a.glb');
});

test('paths, roles, globs and image headers resolve as the registry expects', () => {
  assert.equal(registryPath('/assets/trees/oak.glb'), 'public/assets/trees/oak.glb');
  assert.equal(registryPath('./assets/rocks/rock.glb'), 'assets/rocks/rock.glb');
  assert.deepEqual(['public/x.glb', 'assets/extracted/x.glb', 'assets/runtime-sources/x.glb', 'assets/rocks/x.glb', 'assets-src/x.glb'].map(roleOf),
    ['runtime', 'extracted', 'runtime source', 'download', 'project source']);
  assert.ok(globPattern('a/{b,c}/*.glb').test('a/c/d.glb'));
  assert.ok(!globPattern('a/*.glb').test('a/b/c.glb'));
  assert.ok(globPattern('a/**').test('a/b/c.glb'));
  const png = Buffer.alloc(24); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(640, 16); png.writeUInt32BE(320, 20);
  assert.deepEqual(imageSize(png), { format: 'png', width: 640, height: 320 });
});
