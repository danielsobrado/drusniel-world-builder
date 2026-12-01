import { createHash } from 'node:crypto';

const POLICY_VERSION = 1;
const HASH = /^[a-f0-9]{64}$/;
const SHA = /^[a-f0-9]{40}$/;
const SHADER_ONLY = new Set([
  'src/editor/stylized/forest/foliageLight.js',
  'src/editor/stylized/forest/FoliageNodeMaterial.js',
  'src/editor/stylized/forest/TreeFoliageSurface.js',
]);
const REQUIRED = [
  'editor.config.yaml',
  'package.json',
  'package-lock.json',
  'assets/runtime-asset-manifest.json',
  'src/editor/stylized/TreeManifestStore.js',
  'src/editor/stylized/StableScatterManifest.js',
  'src/editor/stylized/forest/TreeCandidateLabCache.js',
  'src/editor/world/ProceduralWorldGenerator.js',
  ...SHADER_ONLY,
];

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function candidateSourceDependency(source, reuseShaderRevisions = false) {
  const snapshot = source?.sourceSnapshot;
  if (!snapshot?.frozen || !HASH.test(snapshot.sha256 ?? '') || !SHA.test(source.sourceSha ?? '')) return null;
  const strict = { mode: 'strict', key: hash([POLICY_VERSION, source.sourceSha, snapshot.sha256]) };
  if (!reuseShaderRevisions) return strict;
  const files = snapshot.files;
  if (snapshot.schemaVersion !== 1 || snapshot.sourceSha !== source.sourceSha ||
      !HASH.test(snapshot.candidateCacheEnvironment ?? '') || !files || typeof files !== 'object' ||
      Array.isArray(files) || !REQUIRED.every(name => Object.hasOwn(files, name) && HASH.test(files[name]))) {
    return { ...strict, fallback: 'incomplete-dependency-provenance' };
  }
  const paths = Object.keys(files).sort();
  if (!paths.every(name => HASH.test(files[name]) && !name.includes('\\') &&
      !name.startsWith('/') && !name.split('/').some(part => !part || part === '.' || part === '..'))) {
    return { ...strict, fallback: 'invalid-file-manifest' };
  }
  // Keep path identity even for excluded modules: additions and removals invalidate.
  const dependencies = paths.map(name => [name, SHADER_ONLY.has(name) ? 'shader-only' : files[name]]);
  return {
    mode: 'shader-only',
    key: hash([POLICY_VERSION, snapshot.candidateCacheEnvironment, dependencies]),
    excludedFiles: paths.filter(name => SHADER_ONLY.has(name)),
    dependencyCount: paths.length - SHADER_ONLY.size,
  };
}
