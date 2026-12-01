const CHANNELS = Object.freeze({
  macroTint: [Uint8Array, 4], terrainShape: [Uint16Array, 2],
  materialWeights: [Uint8Array, 4], wetnessShoreline: [Uint8Array, 2],
  farColor: [Uint8Array, 4], farNormal: [Int8Array, 2], canopyWater: [Uint8Array, 2],
});
const HASH = /^[a-f0-9]{64}$/;
const CHUNK = 16384;

async function digest(bytes) {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function canonical(value) {
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return ['typed', value.constructor.name, value.length,
      await digest(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))];
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return [typeof value, value];
  if (typeof value === 'number' && Number.isFinite(value)) return ['number', Object.is(value, -0) ? '-0' : value];
  if (value === undefined) return ['undefined'];
  if (Array.isArray(value)) return ['array', await Promise.all(value.map(canonical))];
  if (value && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return ['object', await Promise.all(Object.keys(value).sort().map(async key => [key, await canonical(value[key])]))];
  }
  throw new Error('Unsupported terrain bake dependency.');
}

export async function terrainBakeLabKey(request) {
  return digest(new TextEncoder().encode(JSON.stringify(await canonical(request))));
}

function encodeBytes(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export function encodeTerrainBake(result, resolution) {
  if (result.value.resolution !== resolution) throw new Error('Unexpected terrain bake resolution.');
  const entries = Object.entries(CHANNELS).map(([name, [Type, stride]]) => {
    const view = result.value.channels[name];
    if (!(view instanceof Type) || view.length !== resolution ** 2 * stride) throw new Error('Unexpected terrain bake channel.');
    return [name, encodeBytes(view)];
  });
  return Object.fromEntries(entries);
}

export function decodeTerrainBake(record, request) {
  const resolution = request.config.qualityTiers[request.descriptor.quality].resolution;
  if (!record || Object.keys(record).length !== Object.keys(CHANNELS).length) throw new Error('Invalid cached terrain channels.');
  let byteLength = 0;
  const channels = Object.fromEntries(Object.entries(CHANNELS).map(([name, [Type, stride]]) => {
    const size = resolution ** 2 * stride * Type.BYTES_PER_ELEMENT;
    if (typeof record[name] !== 'string' || record[name].length !== Math.ceil(size / 3) * 4) throw new Error('Invalid cached terrain channel size.');
    const binary = atob(record[name]);
    if (binary.length !== size) throw new Error('Invalid cached terrain channel bytes.');
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    byteLength += size;
    return [name, new Type(bytes.buffer)];
  }));
  return { value: { descriptor: request.descriptor, resolution, channels, durationMs: 0 }, byteLength };
}

export class TerrainBakeLabCache {
  constructor(transport) {
    this.transport = transport;
    this.stats = { hits: 0, misses: 0, rejected: 0, stored: 0, errors: 0 };
    this.active = true;
  }

  async build(request, fallback) {
    let key;
    try {
      key = await terrainBakeLabKey(request);
      if (!HASH.test(key) || !this.active) return fallback();
      const record = await this.transport({ operation: 'get', key });
      if (record && this.active) {
        try {
          const result = decodeTerrainBake(record, request);
          this.stats.hits++;
          return result;
        } catch { this.stats.rejected++; }
      }
      this.stats.misses++;
    } catch { this.stats.errors++; }
    const result = await fallback();
    if (key && this.active) {
      try {
        const resolution = request.config.qualityTiers[request.descriptor.quality].resolution;
        const stored = await this.transport({ operation: 'put', key, record: encodeTerrainBake(result, resolution) });
        if (stored) this.stats.stored++;
      } catch { this.stats.errors++; }
    }
    return result;
  }

  dispose() { this.active = false; }
}
