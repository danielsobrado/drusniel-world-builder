import { usesOpeningBake } from './OpeningBake.js';
import { frameRole } from './InteriorRoomIndex.js';

/** Each building appends a contiguous run of vertices to each touched batch. */
export function lightRanges(batches, ends) {
  const ranges = [];
  for (let slot = 0; slot < batches.length; slot++) {
    const { materialKey, vertexCount } = batches[slot];
    if (!usesOpeningBake(materialKey) && materialKey !== 'flame') continue;
    const start = ends[slot] ?? 0;
    if (vertexCount > start) ranges.push({ slot, start, count: vertexCount - start });
    ends[slot] = vertexCount;
  }
  return ranges;
}

/** Transfer only changed channels. Flame glow and animation seeds have separate meanings. */
export function lightChannels(groups) {
  return groups.flatMap(({ materialKey, colors, fire, sky }) => {
    if (materialKey === 'flame') return [{ materialKey, color: colors }];
    if (!usesOpeningBake(materialKey)) return [];
    return [{ materialKey, fire, sky: new Uint8Array(sky.buffer, sky.byteOffset, sky.byteLength) }];
  });
}

function span(attribute, start, count, source, offset) {
  const first = start * attribute.itemSize, size = count * attribute.itemSize;
  const from = attribute.array.slice(first, first + size);
  const to = source.subarray(offset * attribute.itemSize, (offset + count) * attribute.itemSize);
  if (from.length !== size || to.length !== size || from.constructor !== to.constructor) {
    throw new Error('Invalid room light span');
  }
  return { attribute, first, from, to };
}

/** Validate every range before touching shared buffers. A batch split may divide a role. */
export function lightPatch(room, channels, lightOnly, limit) {
  const spans = [];
  let bytes = 0;
  const byRole = new Map(channels.map(channel => [channel.materialKey, { channel, offset: 0 }]));
  for (const { slot, start, count } of room.lightRanges) {
    const mesh = room.meshes[slot], key = mesh.userData.interiorKey;
    if (!lightOnly && frameRole(key)) continue;
    const source = byRole.get(key);
    if (!source) throw new Error('Missing room lighting for ' + key);
    for (const name of key === 'flame' ? ['color'] : ['fire', 'sky']) {
      const field = span(mesh.geometry.attributes[name], start, count, source.channel[name], source.offset);
      bytes += field.from.byteLength + field.to.byteLength;
      spans.push(field);
    }
    source.offset += count;
  }
  for (const { channel, offset } of byRole.values()) {
    if (!offset || (channel.color ?? channel.fire).length !== offset * 3 || (channel.sky && channel.sky.length !== offset * 4)) {
      throw new Error('Unexpected room light vertex count');
    }
  }
  if (!bytes || bytes > limit || channels.length !== byRole.size) throw new Error('Invalid room light payload');
  let last = 0;
  function apply(weight) {
    if (weight === last) return;
    last = weight;
    for (const { attribute, first, from, to } of spans) {
      const { array, updateRanges } = attribute;
      if (weight === 0 || weight === 1) array.set(weight ? to : from, first);
      else if (array instanceof Uint8Array) {
        // Only the three opening coefficients fade. The last byte encodes yaw.
        for (let i = 0; i < from.length; i++) {
          if (i % 4 !== 3) array[first + i] = Math.round(from[i] + weight * (to[i] - from[i]));
        }
      } else {
        for (let i = 0; i < from.length; i++) array[first + i] = from[i] + weight * (to[i] - from[i]);
      }
      if (!updateRanges.some(r => r.start === first && r.count === from.length)) attribute.addUpdateRange(first, from.length);
      attribute.needsUpdate = true;
    }
  }
  return { bytes, apply, restore: () => apply(0) };
}
