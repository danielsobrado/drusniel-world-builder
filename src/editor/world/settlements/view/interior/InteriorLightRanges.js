import { scalePhase, SHARE_MAX } from './FireTransfer.js';
import { usesOpeningBake } from './OpeningBake.js';
import { frameRole } from './InteriorRoomIndex.js';

/** Each building appends a contiguous run of vertices to each touched batch. */
export function lightRanges(batches, ends) {
  const ranges = [];
  for (let slot = 0; slot < batches.length; slot++) {
    const { materialKey, vertexCount } = batches[slot];
    if (!usesOpeningBake(materialKey) && materialKey !== 'flame' && materialKey !== 'sparks') continue;
    const start = ends[slot] ?? 0;
    if (vertexCount > start) ranges.push({ slot, start, count: vertexCount - start });
    ends[slot] = vertexCount;
  }
  return ranges;
}

/** Transfer only changed channels. Flame glow and animation seeds have separate meanings. */
export function lightChannels(groups) {
  return groups.flatMap(({ materialKey, colors, fire, sky, hearth, direction }) => {
    if (materialKey === 'flame') return [{ materialKey, hearth, color: colors }];
    if (!usesOpeningBake(materialKey)) return [];
    return [{ materialKey, hearth, fire, ...(direction ? { direction } : {}), sky: new Uint8Array(sky.buffer, sky.byteOffset, sky.byteLength) }];
  });
}

function span(attribute, start, count, source, offset) {
  const first = start * attribute.itemSize, size = count * attribute.itemSize;
  const from = attribute.array.subarray(first, first + size);
  const to = source.subarray(offset * attribute.itemSize, (offset + count) * attribute.itemSize);
  if (from.length !== size || to.length !== size || from.constructor !== to.constructor) {
    throw new Error('Invalid room light span');
  }
  return { attribute, first, from, to };
}

/** Validate every range before touching shared buffers. A batch split may divide a role. */
export function lightPatch(room, channels, lightOnly, limit, atlas = null) {
  const spans = [], heat = [], phases = [];
  let bytes = 0;
  const byRole = new Map(channels.map(channel => [channel.materialKey, { channel, offset: 0 }]));
  for (const { slot, start, count } of room.lightRanges) {
    const mesh = room.meshes[slot], key = mesh.userData.interiorKey;
    if (!lightOnly && frameRole(key)) continue;
    const level = mesh.geometry.attributes.hearthLevel;
    if (level) heat.push({ level, start, count });
    if (key === 'sparks') continue;
    const phase = mesh.geometry.attributes.firePhase;
    if (phase && key !== 'flame') {
      const first = start * 4;
      const saved = phase.array.slice(first, first + count * 4);
      if (saved.length !== count * 4) throw new Error('Invalid emitter phase span');
      phases.push({ attribute: phase, first, saved });
      bytes += saved.byteLength;
    }
    const source = byRole.get(key);
    if (!source) throw new Error('Missing room lighting for ' + key);
    const initial = spans.length;
    for (const name of key === 'flame' ? ['color'] : ['fire', 'sky']) {
      const field = span(mesh.geometry.attributes[name], start, count, source.channel[name], source.offset);
      if (name !== 'sky' && source.channel.hearth) {
        field.hearth = source.channel.hearth.subarray(source.offset * 3, (source.offset + count) * 3);
        if (field.hearth.length !== field.to.length) throw new Error('Invalid emitter span');
        field.flame = name === 'color';
        bytes += field.hearth.byteLength;
      }
      bytes += field.from.byteLength + field.to.byteLength;
      spans.push(field);
    }
    if (atlas && key !== 'flame' && key !== 'ember') {
      const fire = spans.at(-2), sky = spans.at(-1);
      const direction = source.channel.direction?.subarray(source.offset * 4, (source.offset + count) * 4);
      if (direction) bytes += direction.byteLength;
      if (atlas.stage(mesh, start, count, fire.to, sky.to, direction, fire.hearth)) {
        bytes -= fire.from.byteLength + sky.from.byteLength;
        spans.length = initial;
      }
    }
    // Only CPU spans mutate the shared geometry and need restoration copies.
    for (let i = initial; i < spans.length; i++) spans[i].from = spans[i].from.slice();
    source.offset += count;
  }
  for (const { channel, offset } of byRole.values()) {
    if (!offset || (channel.color ?? channel.fire).length !== offset * 3 || (channel.sky && channel.sky.length !== offset * 4)) {
      throw new Error('Unexpected room light vertex count');
    }
  }
  if ((!bytes && lightOnly) || bytes > limit || channels.length !== byRole.size) throw new Error('Invalid room light payload');
  let previousHeat = 1;
  let last = 0, hearth = 1, candles = 1;
  function setEmitters(h, c) {
    if (h === hearth && c === candles) return;
    atlas?.setEmitters(h, c);
    hearth = h;
    candles = c;
    apply(last, true);
    const coverage = last;
    last = -1;
    apply(coverage);
  }
  function attach(attribute, contribution, phase) {
    if (!contribution) return;
    if (phase) phases.push({ attribute: phase, first: 0, saved: phase.array.slice(), detail: true });
    spans.push({ attribute, first: 0, to: attribute.array.slice(), hearth: contribution, detail: true });
  }
  let previousCandles = 1;
  function apply(weight, force = false) {
    if (!force && weight === last) return;
    last = weight;
    if (atlas) atlas.weight.value = weight;
    const intensity = 1 + weight * (hearth - 1);
    const candleLevel = 1 + weight * (candles - 1);
    const changed = previousHeat !== intensity || previousCandles !== candleLevel;
    if (changed || force) {
      for (const phase of phases) {
        if (phase.detail) {
          if (force) scalePhase(phase, hearth, candles);
        } else if (changed) scalePhase(phase, intensity, candleLevel);
      }
      previousCandles = candleLevel;
    }
    if (previousHeat !== intensity) {
      previousHeat = intensity;
      for (const { level, start, count } of heat) {
        level.array.fill(intensity, start, start + count);
        if (!level.updateRanges.some(r => r.start === start && r.count === count)) level.addUpdateRange(start, count);
        level.needsUpdate = true;
      }
    }
    for (const { attribute, first, from, to, hearth: part, flame, detail } of spans) {
      if ((detail && !force) || (force && !part)) continue;
      const { array, updateRanges } = attribute;
      if (part && (detail || weight > 0) && (hearth !== 1 || candles !== 1)) {
        const fractional = part instanceof Uint16Array;
        for (let i = 0; i < to.length; i++) {
          const hot = fractional ? part[i] * to[i] / SHARE_MAX : flame ? part[i] * to[i] : part[i];
          const target = hot * hearth + Math.max(0, to[i] - hot) * candles;
          array[first + i] = detail ? target : from[i] + weight * (target - from[i]);
        }
      } else if (detail || weight === 0 || weight === 1) array.set(detail || weight ? to : from, first);
      else if (array instanceof Uint8Array) {
        // Only the three opening coefficients fade. The last byte encodes yaw.
        for (let i = 0; i < from.length; i++) {
          if (i % 4 !== 3) array[first + i] = Math.round(from[i] + weight * (to[i] - from[i]));
        }
      } else {
        for (let i = 0; i < from.length; i++) array[first + i] = from[i] + weight * (to[i] - from[i]);
      }
      if (!updateRanges.some(r => r.start === first && r.count === to.length)) attribute.addUpdateRange(first, to.length);
      attribute.needsUpdate = true;
    }
  }
  return { bytes, apply, attach, setEmitters, restore: () => apply(0) };
}
