const STATE = '__vegetationExactCache';
const STRIDE = 16384;

export function encodeVisualBytes(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += STRIDE) binary += String.fromCharCode(...bytes.subarray(i, i + STRIDE));
  return btoa(binary);
}

export function decodeVisualBytes(value, Type, length) {
  const size = length * Type.BYTES_PER_ELEMENT;
  if (typeof value !== 'string' || value.length !== Math.ceil(size / 3) * 4) throw new Error('Invalid cached array size.');
  const binary = atob(value);
  if (binary.length !== size) throw new Error('Invalid cached array bytes.');
  return new Type(Uint8Array.from(binary, char => char.charCodeAt(0)).buffer);
}

function canonical(value) {
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) return ['typed', value.constructor.name, encodeVisualBytes(value)];
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return [typeof value, value];
  if (value === undefined) return ['undefined'];
  if (typeof value === 'number' && Number.isFinite(value)) return ['number', Object.is(value, -0) ? '-0' : value];
  if (Array.isArray(value)) return ['array', value.map(canonical)];
  if (value && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return ['object', Object.keys(value).sort().map(key => [key, canonical(value[key])])];
  }
  throw new Error('Unsupported visual cache dependency.');
}

export function exactVisualKey(kind, inputs) {
  return JSON.stringify([kind, canonical(inputs)]);
}

export class ExactVisualCache {
  constructor({ entries = [], maxEntries, maxBytes }) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.entries = new Map();
    this.bytes = 0;
    this.stats = { hits: 0, misses: 0, stores: 0, rejected: 0, evictions: 0 };
    for (const pair of entries) if (Array.isArray(pair) && pair.length === 2) this.put(...pair);
    this.stats.stores = 0;
    this.stats.evictions = 0;
  }

  get(key) {
    const entry = this.entries.get(key);
    if (!entry) { this.stats.misses++; return null; }
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.stats.hits++;
    return entry.value;
  }

  put(key, value) {
    if (typeof key !== 'string' || typeof value !== 'string') return false;
    // Conservative UTF-16 and JSON escaping bound, including key storage.
    const bytes = 2 * (JSON.stringify([key, value]).length + 1);
    if (bytes > this.maxBytes) return false;
    this.remove(key);
    this.entries.set(key, { value, bytes });
    this.bytes += bytes;
    while (this.bytes > this.maxBytes || this.entries.size > this.maxEntries) {
      this.remove(this.entries.keys().next().value);
      this.stats.evictions++;
    }
    this.stats.stores++;
    return true;
  }

  remove(key) {
    const entry = this.entries.get(key);
    if (entry) { this.bytes -= entry.bytes; this.entries.delete(key); }
  }

  reject(key) { this.remove(key); this.stats.rejected++; }

  export() {
    return { entries: [...this.entries].map(([key, entry]) => [key, entry.value]),
      stats: { ...this.stats }, encodedBudgetBytes: this.bytes };
  }
}

export function activeExactVisualCache(kind) {
  const state = globalThis[STATE]?.[kind];
  if (!state) return null;
  if (!state.cache) {
    state.cache = new ExactVisualCache(state);
    delete state.entries;
  }
  return state.cache;
}
