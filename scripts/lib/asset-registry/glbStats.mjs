import { createHash } from 'node:crypto';
import { inspectGlbJson, readGlbJson } from '../glb-inspection.mjs';

/** Width and height from an embedded image's header, or null when the format is not recognised. */
export function imageSize(bytes) {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { format: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes);
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return webpSize(bytes);
  }
  if (bytes.length >= 28 && bytes.toString('ascii', 1, 7) === 'KTX 20') {
    return { format: 'ktx2', width: bytes.readUInt32LE(20), height: bytes.readUInt32LE(24) };
  }
  return null;
}

function jpegSize(bytes) {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    const length = bytes.readUInt16BE(offset + 2);
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { format: 'jpeg', width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
    }
    offset += 2 + length;
  }
  return { format: 'jpeg', width: null, height: null };
}

function webpSize(bytes) {
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { format: 'webp', width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { format: 'webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  return { format: 'webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
}

function binaryChunk(bytes) {
  const jsonLength = bytes.readUInt32LE(12);
  const start = 20 + jsonLength;
  if (start + 8 > bytes.length) return null;
  return bytes.subarray(start + 8, start + 8 + bytes.readUInt32LE(start));
}

function textures(json, bin) {
  return (json.images ?? []).map((image) => {
    const view = Number.isInteger(image.bufferView) ? json.bufferViews?.[image.bufferView] : null;
    if (!view || !bin) return { name: image.name ?? null, format: image.uri ? 'external' : (image.mimeType ?? null), width: null, height: null };
    const size = imageSize(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
    return { name: image.name ?? null, format: size?.format ?? image.mimeType ?? null, width: size?.width ?? null, height: size?.height ?? null };
  });
}

/** What a GLB holds and costs: geometry, textures, compression and the metadata its exporter left. */
export function glbStats(bytes, label) {
  const json = readGlbJson(bytes, label);
  const stats = inspectGlbJson(json);
  const images = textures(json, binaryChunk(bytes));
  const extras = json.asset?.extras ?? {};
  const bounds = stats.sceneBounds;
  const size = bounds ? bounds.max.map((value, axis) => value - bounds.min[axis]) : null;
  return {
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    triangles: stats.renderedTriangles,
    meshes: stats.meshes,
    materials: stats.materials,
    animations: stats.animations,
    skinned: stats.skins > 0,
    sizeMeters: size ? size.map((value) => Math.round(value * 1000) / 1000) : null,
    textures: images,
    maxTextureSize: images.reduce((max, image) => Math.max(max, image.width ?? 0, image.height ?? 0), 0) || null,
    extensions: [...(json.extensionsUsed ?? [])].sort(),
    generator: json.asset?.generator ?? null,
    embedded: {
      title: extras.title ?? null,
      author: extras.author ?? null,
      url: extras.source ?? null,
      licence: extras.license ?? null,
      derivedFrom: extras.preparedFrom ?? extras.extractedFrom ?? null,
    },
  };
}
