const COUNTERS = ['evaluated', 'rejectedHabitat', 'rejectedEdits'];
const NUMBERS = ['x', 'z', 'height', 'scale', 'rotationY', 'radius', 'priority'];

function jsonSafe(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (Array.isArray(value)) return value.every(jsonSafe);
  return value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
    Object.values(value).every(jsonSafe);
}

function freezeRecord(value) {
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) freezeRecord(item);
    Object.freeze(value);
  }
  return value;
}

function validEntry(entry, chunkX, chunkZ, prototypeCount, candidateBudget) {
  if (!entry || !Array.isArray(entry.generated) || entry.generated.length > candidateBudget ||
      !COUNTERS.every(key => Number.isSafeInteger(entry.counters?.[key]) && entry.counters[key] >= 0)) return false;
  const ids = new Set();
  for (const candidate of entry.generated) {
    if (!candidate || candidate.ownerChunkX !== chunkX || candidate.ownerChunkZ !== chunkZ ||
        !Number.isSafeInteger(candidate.index) || candidate.index < 0 || candidate.index >= candidateBudget ||
        candidate.stableId !== 'tree:' + chunkX + ':' + chunkZ + ':' + candidate.index ||
        ids.has(candidate.stableId) || !NUMBERS.every(key => Number.isFinite(candidate[key])) ||
        candidate.scale <= 0 || candidate.radius < 0 || !Number.isInteger(candidate.prototypeIndex) ||
        candidate.prototypeIndex < 0 || candidate.prototypeIndex >= prototypeCount || !jsonSafe(candidate)) return false;
    ids.add(candidate.stableId);
  }
  return true;
}

function revisionState(store) {
  const world = store.terrainView.worldStore;
  return [world, world.generator, world.revision, world.forestEdits,
    store.revisionTracker.revision, store.objectMap?.revision, store.editStore.revision,
    store.speciesRegistry.signature, store.forestField?.signature, store.pathClearance.signature,
    store.prototypeCount];
}

export function treeCandidateCacheIdentity(store) {
  const world = store.terrainView.worldStore;
  const worldDocument = { ...world.toDocument() };
  delete worldDocument.savedAt;
  // Only the default procedural generator is supported; imported/base terrain is excluded.
  if (worldDocument.world?.baseTerrain || !Number.isFinite(worldDocument.world?.generator?.seed) ||
      world.generator?.constructor?.name !== 'ProceduralWorldGenerator' ||
      (store.objectMap && typeof store.objectMap.toDocument !== 'function')) return null;
  return JSON.stringify({ world: worldDocument, objects: store.objectMap?.toDocument() ?? [],
    config: store.config, species: store.speciesRegistry.signature,
    habitat: store.forestField?.signature ?? null, path: store.pathClearance.signature,
    prototypeCount: store.prototypeCount });
}

function entryKey(chunkX, chunkZ, context) {
  // The engine's placement signature is quantized; exact blocker positions are needed on disk.
  return JSON.stringify([chunkX, chunkZ, context.signature,
    context.blockers.map(({ x, z, radius }) => [x, z, radius ?? 0])]);
}

const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

export class TreeCandidateLabCache {
  constructor(store, { entries, maxEntries, maxBytes = DEFAULT_MAX_BYTES }) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1 || !Array.isArray(entries) ||
        entries.length > maxEntries || !Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('Invalid tree candidate cache budget.');
    this.store = store;
    this.revisions = revisionState(store);
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.entries = new Map();
    this.stats = { hits: 0, misses: 0, stored: 0, rejected: 0, evictions: 0, invalidated: false };
    for (const pair of entries) {
      if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string') {
        this.put(pair[0], pair[1]);
      }
    }
    this.stats.stored = 0;
  }

  remove(key) {
    const item = this.entries.get(key);
    if (!item) return false;
    this.bytes -= item.bytes;
    this.entries.delete(key);
    return true;
  }

  put(key, entry) {
    // Account for keys and escaped JSON in conservative UTF-16 encoded bytes.
    const encoded = JSON.stringify([key, entry]);
    const bytes = 2 * (encoded.length + 1);
    if (bytes > this.maxBytes) { this.stats.rejected++; return false; }
    const detached = freezeRecord(JSON.parse(encoded)[1]);
    this.remove(key);
    this.entries.set(key, { entry: detached, bytes });
    this.bytes += bytes;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      this.remove(this.entries.keys().next().value);
      this.stats.evictions++;
    }
    this.stats.stored++;
    return true;
  }

  valid() {
    if (!this.stats.invalidated && revisionState(this.store).some((value, i) => value !== this.revisions[i])) {
      this.stats.invalidated = true;
      this.entries.clear();
      this.bytes = 0;
    }
    return !this.stats.invalidated;
  }

  get(chunkX, chunkZ, context, budget) {
    if (!this.valid()) return null;
    const key = entryKey(chunkX, chunkZ, context);
    const item = this.entries.get(key);
    const entry = item?.entry;
    if (!validEntry(entry, chunkX, chunkZ, this.store.prototypeCount, budget)) {
      if (this.remove(key)) this.stats.rejected++;
      this.stats.misses++;
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, item);
    this.stats.hits++;
    return entry;
  }

  remember(chunkX, chunkZ, context, budget, generated, counters) {
    if (!this.valid()) return;
    const entry = { generated, counters: { ...counters } };
    if (!validEntry(entry, chunkX, chunkZ, this.store.prototypeCount, budget)) {
      this.stats.rejected++;
      return;
    }
    const key = entryKey(chunkX, chunkZ, context);
    this.put(key, entry);
  }

  export() {
    const valid = this.valid();
    return { stats: { ...this.stats, valid, encodedBudgetBytes: this.bytes },
      entries: [...this.entries].map(([key, item]) => [key, item.entry]) };
  }
}
