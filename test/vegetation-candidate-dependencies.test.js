import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateSourceDependency } from '../scripts/lib/vegetation-candidate-dependencies.mjs';
import { candidateCacheNamespace } from '../scripts/lib/vegetation-lab-candidate-cache.mjs';

const shader = 'src/editor/stylized/forest/foliageLight.js';
const files = [
  'editor.config.yaml', 'package.json', 'package-lock.json',
  'assets/runtime-asset-manifest.json',
  'src/editor/stylized/TreeManifestStore.js',
  'src/editor/stylized/StableScatterManifest.js',
  'src/editor/stylized/forest/TreeCandidateLabCache.js',
  'src/editor/world/ProceduralWorldGenerator.js',
  shader, 'src/editor/stylized/forest/FoliageNodeMaterial.js',
  'src/editor/stylized/forest/TreeFoliageSurface.js',
  'config/biome-looks.yaml', 'src/editor/stylized/forest/ForestSpeciesRegistry.js',
  'public/assets/trees/example.glb',
];

function source(revision = 'a') {
  const sourceSha = revision.repeat(40);
  return { sourceSha, sourceSnapshot: {
    frozen: true, schemaVersion: 1, sourceSha, sha256: revision.repeat(64),
    candidateCacheEnvironment: 'e'.repeat(64),
    files: Object.fromEntries(files.map(name => [name, '1'.repeat(64)])),
  } };
}

test('opt-in shader changes preserve candidate identity while strict mode does not', () => {
  const before = source();
  const after = source('b');
  after.sourceSnapshot.files[shader] = '2'.repeat(64);
  const dependency = candidateSourceDependency(before, true);
  assert.equal(dependency.mode, 'shader-only');
  assert.ok(dependency.excludedFiles.includes(shader));
  assert.equal(candidateCacheNamespace(before, 'world', true), candidateCacheNamespace(after, 'world', true));
  assert.notEqual(candidateCacheNamespace(before, 'world'), candidateCacheNamespace(after, 'world'));
  assert.notEqual(candidateCacheNamespace(before, 'world', true), candidateCacheNamespace(after, 'changed-world', true));
});

test('non-shader files, environment, additions and removals invalidate dependency keys', () => {
  const key = candidateSourceDependency(source(), true).key;
  for (const name of files.filter(name => !/foliageLight|FoliageNodeMaterial|TreeFoliageSurface/.test(name))) {
    const changed = source('b');
    changed.sourceSnapshot.files[name] = '2'.repeat(64);
    assert.notEqual(candidateSourceDependency(changed, true).key, key, name);
  }
  const environment = source();
  environment.sourceSnapshot.candidateCacheEnvironment = 'f'.repeat(64);
  assert.notEqual(candidateSourceDependency(environment, true).key, key);
  const added = source();
  added.sourceSnapshot.files['src/editor/other.js'] = '2'.repeat(64);
  assert.notEqual(candidateSourceDependency(added, true).key, key);
  const removed = source();
  delete removed.sourceSnapshot.files['config/biome-looks.yaml'];
  assert.notEqual(candidateSourceDependency(removed, true).key, key);
});

test('file order is immaterial and incomplete manifests fall back to strict keys', () => {
  const before = source();
  const reordered = source();
  reordered.sourceSnapshot.files = Object.fromEntries(Object.entries(reordered.sourceSnapshot.files).reverse());
  assert.equal(candidateSourceDependency(before, true).key, candidateSourceDependency(reordered, true).key);
  for (const mutate of [
    s => delete s.sourceSnapshot.candidateCacheEnvironment,
    s => delete s.sourceSnapshot.files[shader],
    s => { s.sourceSnapshot.files['../unsafe'] = '1'.repeat(64); },
    s => { s.sourceSnapshot.files['other'] = 'bad'; },
    s => { s.sourceSnapshot.sourceSha = 'b'.repeat(40); },
  ]) {
    const incomplete = source();
    mutate(incomplete);
    assert.equal(candidateSourceDependency(incomplete, true).mode, 'strict');
    assert.equal(candidateCacheNamespace(incomplete, 'world', true), candidateCacheNamespace(incomplete, 'world'));
  }
  assert.equal(candidateSourceDependency({sourceSha:before.sourceSha}, true), null);
});
