import { candidateSourceDependency } from './vegetation-candidate-dependencies.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA = 1;
const FILENAME = 'tree-candidates-v1.json';
const sha256 = value => createHash('sha256').update(value).digest('hex');

export function candidateCacheNamespace(source, identity, reuseShaderRevisions = false) {
  const dependency = candidateSourceDependency(source, reuseShaderRevisions);
  if (!dependency || typeof identity !== 'string' || !identity) return null;
  // Retain the existing strict namespace for already populated caches.
  if (dependency.mode === 'strict') {
    return sha256(JSON.stringify([SCHEMA, source.sourceSha, source.sourceSnapshot.sha256, identity]));
  }
  return sha256(JSON.stringify([SCHEMA, dependency.mode, dependency.key, identity]));
}

export async function readCandidateCache(directory, namespace, budget, filename = FILENAME) {
  const file = path.join(directory, filename);
  try {
    if ((await stat(file)).size > budget.maxBytes) return { entries: [], status: 'oversize' };
    const raw = await readFile(file);
    if (raw.length > budget.maxBytes) return { entries: [], status: 'oversize' };
    const envelope = JSON.parse(raw);
    if (envelope.schema !== SCHEMA || !envelope.payload ||
        sha256(JSON.stringify(envelope.payload)) !== envelope.sha256) return { entries: [], status: 'corrupt' };
    if (envelope.payload.namespace !== namespace) return { entries: [], status: 'dependency-miss' };
    if (!Array.isArray(envelope.payload.entries) || envelope.payload.entries.length > budget.maxEntries) {
      return { entries: [], status: 'invalid-entries' };
    }
    return { entries: envelope.payload.entries, status: 'loaded' };
  } catch (error) {
    return { entries: [], status: error.code === 'ENOENT' ? 'missing' : 'read-failed', error: error.code === 'ENOENT' ? undefined : error.message };
  }
}

function encode(namespace, entries) {
  const payload = { namespace, entries };
  return JSON.stringify({ schema: SCHEMA, sha256: sha256(JSON.stringify(payload)), payload });
}

export async function writeCandidateCache(directory, namespace, entries, budget, filename = FILENAME) {
  let retained = entries.slice(-budget.maxEntries);
  let raw = encode(namespace, retained);
  // Drop older entries first without quadratic per-entry reserialization.
  while (Buffer.byteLength(raw) > budget.maxBytes && retained.length) {
    retained = retained.slice(Math.max(1, Math.ceil(retained.length / 4)));
    raw = encode(namespace, retained);
  }
  if (Buffer.byteLength(raw) > budget.maxBytes) throw new Error('Cache byte budget too small.');
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, filename);
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, raw, { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
  return { entries: retained.length, bytes: Buffer.byteLength(raw), dropped: entries.length - retained.length };
}

export async function prepareCandidateCache(page, source, directory, budget) {
  if (!directory) return { status: 'disabled' };
  if (!source?.sourceSnapshot?.frozen) return { status: 'live-source-disabled' };
  try {
    return await attachCandidateCache(page, source, directory, budget);
  } catch (error) {
    return { status: 'attach-failed', error: error.message };
  }
}

async function attachCandidateCache(page, source, directory, budget) {
  const identity = await page.evaluate(() => window.__editor.stylizedSurface.treeView?.manifestStore?.candidateLabIdentity?.() ?? null);
  const dependency = candidateSourceDependency(source, budget.reuseShaderRevisions);
  const namespace = candidateCacheNamespace(source, identity, budget.reuseShaderRevisions);
  if (!namespace) return { status: 'unsupported-world' };
  const loaded = await readCandidateCache(directory, namespace, budget);
  const attached = await page.evaluate(({ identity, entries, maxEntries, maxBytes }) =>
    window.__editor.stylizedSurface.treeView?.manifestStore?.configureCandidateLabCache(identity, { entries, maxEntries, maxBytes }) ?? false,
  { identity, entries: loaded.entries, maxEntries: budget.maxEntries, maxBytes: budget.maxBytes });
  if (!attached) return { status: 'identity-changed' };
  return { status: loaded.status, namespace, dependency, loadedEntries: loaded.entries.length, readError: loaded.error };
}

export async function finishCandidateCache(page, directory, budget, cache) {
  if (!cache?.namespace) return cache;
  let result;
  try {
    result = await page.evaluate(() => window.__editor.stylizedSurface.treeView?.manifestStore?.candidateLabCache?.export() ?? null);
    if (!result?.stats.valid) return { ...cache, stats: result?.stats, saved: false };
    return { ...cache, stats: result.stats, saved: true,
      disk: await writeCandidateCache(directory, cache.namespace, result.entries, budget) };
  } catch (error) {
    return { ...cache, stats: result?.stats, saved: false, writeError: error.message };
  }
}
