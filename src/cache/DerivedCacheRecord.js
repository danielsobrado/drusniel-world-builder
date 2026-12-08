import {
  CacheCorruptionError,
  CacheValidationError,
  CacheVersionError,
} from './DerivedCacheErrors.js';
import { bytesEqual, sha256Bytes } from './DerivedCacheKey.js';

export const RECORD_MAGIC = Object.freeze([0x44, 0x52, 0x53, 0x4e, 0x44, 0x44, 0x43, 0x00]); // "DRSNDDC\0"
export const ENVELOPE_VERSION = 1;
export const RECORD_HEADER_BYTES = 104;
export const RECORD_CODEC_RAW = 0;
export const RECORD_CODEC_GZIP = 1;
export const DEFAULT_MAX_RECORD_BYTES = 64 * 1024 * 1024;
const MIN_COMPRESS_BYTES = 1024;
const MIN_COMPRESSION_SAVINGS_RATIO = 0.9;

// Header layout (little-endian, 104 bytes, 8-byte aligned):
//   0..7   magic (8 bytes: "DRSNDDC\0")
//   8..9   envelopeVersion (u16)
//  10..11  artifactType (u16)
//  12      codec (u8: 0 = raw, 1 = gzip)
//  13      flags (u8)
//  14..15  reserved0 (u16)
//  16..19  headerBytes (u32)
//  20..23  generatorSchema (u32)
//  24..31  payloadBytes (u64 — stored byte length after codec)
//  32..39  createdEpochMs (u64)
//  40..71  recipeHash (32 bytes)
//  72..103 payloadHash (32 bytes — SHA-256 of stored payload bytes)

function supportsGzipStreams() {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

async function readStreamBounded(readable, maxBytes) {
  const reader = readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new CacheCorruptionError(
          `Decompressed derived cache payload exceeds maxRecordBytes (${maxBytes}).`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return out;
}

async function gzipCompress(bytes, maxBytes) {
  const stream = new CompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  const [result] = await Promise.all([
    readStreamBounded(stream.readable, maxBytes),
    writePromise,
  ]);
  return result;
}

async function gzipDecompress(bytes, maxBytes) {
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close()).catch(() => {});
  const result = await readStreamBounded(stream.readable, maxBytes);
  await writePromise;
  return result;
}

export async function encodeDerivedRecord({
  artifactType,
  codec = RECORD_CODEC_RAW,
  compression = 'none',
  flags = 0,
  generatorSchema,
  recipeHashBytes,
  payload,
  createdEpochMs = Date.now(),
  maxRecordBytes = DEFAULT_MAX_RECORD_BYTES,
}) {
  if (!Number.isInteger(artifactType) || artifactType < 0 || artifactType > 0xffff) {
    throw new CacheValidationError('Invalid derived record artifactType.');
  }
  if (!Number.isInteger(generatorSchema) || generatorSchema < 1 || generatorSchema > 0xffffffff) {
    throw new CacheValidationError('Invalid derived record generatorSchema.');
  }
  if (!(recipeHashBytes instanceof Uint8Array) || recipeHashBytes.byteLength !== 32) {
    throw new CacheValidationError('Derived record requires a 32-byte recipeHash.');
  }
  const rawPayload = payload instanceof Uint8Array
    ? payload
    : payload instanceof ArrayBuffer
      ? new Uint8Array(payload)
      : null;
  if (!rawPayload) {
    throw new CacheValidationError('Derived record payload must be a Uint8Array or ArrayBuffer.');
  }

  let effectiveCodec = codec;
  let storedPayload = rawPayload;
  const shouldTryGzip = (compression === 'auto' || codec === RECORD_CODEC_GZIP)
    && rawPayload.byteLength >= MIN_COMPRESS_BYTES
    && supportsGzipStreams();

  if (shouldTryGzip) {
    try {
      const compressed = await gzipCompress(rawPayload, maxRecordBytes);
      if (compressed.byteLength < rawPayload.byteLength * MIN_COMPRESSION_SAVINGS_RATIO) {
        storedPayload = compressed;
        effectiveCodec = RECORD_CODEC_GZIP;
      } else {
        effectiveCodec = RECORD_CODEC_RAW;
      }
    } catch {
      effectiveCodec = RECORD_CODEC_RAW;
      storedPayload = rawPayload;
    }
  } else if (codec === RECORD_CODEC_GZIP) {
    effectiveCodec = RECORD_CODEC_RAW;
  }

  const totalBytes = RECORD_HEADER_BYTES + storedPayload.byteLength;
  if (totalBytes > maxRecordBytes) {
    throw new CacheValidationError(
      `Derived record size (${totalBytes} bytes) exceeds maxRecordBytes (${maxRecordBytes}).`,
    );
  }

  const payloadHashBytes = await sha256Bytes(storedPayload);
  const buffer = new ArrayBuffer(totalBytes);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);

  for (let i = 0; i < RECORD_MAGIC.length; i += 1) {
    out[i] = RECORD_MAGIC[i];
  }
  view.setUint16(8, ENVELOPE_VERSION, true);
  view.setUint16(10, artifactType, true);
  view.setUint8(12, effectiveCodec & 0xff);
  view.setUint8(13, flags & 0xff);
  view.setUint16(14, 0, true);
  view.setUint32(16, RECORD_HEADER_BYTES, true);
  view.setUint32(20, generatorSchema, true);
  view.setBigUint64(24, BigInt(storedPayload.byteLength), true);
  view.setBigUint64(32, BigInt(Math.max(0, Math.floor(createdEpochMs))), true);
  out.set(recipeHashBytes, 40);
  out.set(payloadHashBytes, 72);
  out.set(storedPayload, RECORD_HEADER_BYTES);

  return out;
}

export async function decodeDerivedRecord(raw, {
  expectedRecipeHashBytes = null,
  expectedArtifactType = null,
  expectedSchema = null,
  maxRecordBytes = DEFAULT_MAX_RECORD_BYTES,
} = {}) {
  const bytes = raw instanceof Uint8Array
    ? raw
    : raw instanceof ArrayBuffer
      ? new Uint8Array(raw)
      : null;
  if (!bytes) {
    throw new CacheCorruptionError('Derived cache record is not a binary buffer.');
  }
  if (bytes.byteLength < RECORD_HEADER_BYTES) {
    throw new CacheCorruptionError('Derived cache record is truncated below header size.');
  }
  if (bytes.byteLength > maxRecordBytes) {
    throw new CacheCorruptionError(
      `Derived cache record (${bytes.byteLength} bytes) exceeds maxRecordBytes (${maxRecordBytes}).`,
    );
  }
  for (let i = 0; i < RECORD_MAGIC.length; i += 1) {
    if (bytes[i] !== RECORD_MAGIC[i]) {
      throw new CacheCorruptionError('Derived cache record has invalid magic bytes.');
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const envelopeVersion = view.getUint16(8, true);
  if (envelopeVersion !== ENVELOPE_VERSION) {
    throw new CacheVersionError(
      `Unsupported derived cache envelope version ${envelopeVersion} (expected ${ENVELOPE_VERSION}).`,
    );
  }

  const artifactType = view.getUint16(10, true);
  const codec = view.getUint8(12);
  const flags = view.getUint8(13);
  const headerBytes = view.getUint32(16, true);
  const generatorSchema = view.getUint32(20, true);
  const declaredPayloadBytes = Number(view.getBigUint64(24, true));
  const createdEpochMs = Number(view.getBigUint64(32, true));

  if (headerBytes !== RECORD_HEADER_BYTES) {
    throw new CacheCorruptionError(`Unexpected derived cache headerBytes ${headerBytes}.`);
  }
  if (codec !== RECORD_CODEC_RAW && codec !== RECORD_CODEC_GZIP) {
    throw new CacheVersionError(`Unsupported derived cache record codec ${codec}.`);
  }
  if (!Number.isSafeInteger(declaredPayloadBytes)
      || headerBytes + declaredPayloadBytes !== bytes.byteLength) {
    throw new CacheCorruptionError('Derived cache record payload length does not match buffer size.');
  }
  if (expectedArtifactType !== null && artifactType !== expectedArtifactType) {
    throw new CacheCorruptionError(
      `Derived cache artifactType mismatch: got ${artifactType}, expected ${expectedArtifactType}.`,
    );
  }
  if (expectedSchema !== null && generatorSchema !== expectedSchema) {
    throw new CacheVersionError(
      `Derived cache schema mismatch: got ${generatorSchema}, expected ${expectedSchema}.`,
    );
  }

  const recipeHash = bytes.subarray(40, 72);
  if (expectedRecipeHashBytes && !bytesEqual(recipeHash, expectedRecipeHashBytes)) {
    throw new CacheCorruptionError('Derived cache recipeHash mismatch.');
  }

  const storedPayloadHash = bytes.subarray(72, 104);
  const storedPayload = bytes.subarray(headerBytes, headerBytes + declaredPayloadBytes);
  const computedPayloadHash = await sha256Bytes(storedPayload);
  if (!bytesEqual(storedPayloadHash, computedPayloadHash)) {
    throw new CacheCorruptionError('Derived cache payload SHA-256 checksum mismatch.');
  }

  let payload = storedPayload;
  if (codec === RECORD_CODEC_GZIP) {
    if (!supportsGzipStreams()) {
      throw new CacheVersionError('Gzip decompression is unavailable in this runtime.');
    }
    try {
      payload = await gzipDecompress(storedPayload, maxRecordBytes);
    } catch (error) {
      if (error instanceof CacheCorruptionError) throw error;
      throw new CacheCorruptionError('Derived cache gzip decompression failed.', { cause: error });
    }
  }

  return {
    envelopeVersion,
    artifactType,
    codec,
    flags,
    generatorSchema,
    createdEpochMs,
    recipeHash,
    payloadHash: storedPayloadHash,
    payload,
  };
}
