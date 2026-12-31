export const frameRole = key => key === 'wood' || key === 'plaster' || key === 'stone';

export function indexedRoom(building, shell, ranges) {
  const radius = Math.hypot(Math.max(Math.abs(shell.x0), Math.abs(shell.x1)),
    Math.max(Math.abs(shell.back), Math.abs(shell.front)));
  return { building, shell, radius, cos: Math.cos(building.yaw), sin: Math.sin(building.yaw), ranges };
}

/** Record complete triangles after each house, including pages split in the middle of a room. */
export class InteriorRoomIndex {
  rooms = [];
  tails = new WeakMap();
  nextSlot = 0;

  record(store, building, shell) {
    // At most one unfinished batch per material in this cell, plus newly allocated batches.
    const active = this.tails.get(store.cell) ?? [];
    while (this.nextSlot < store.batches.length) {
      const slot = this.nextSlot++;
      if (frameRole(store.batches[slot].materialKey)) active.push({ slot, start: 0 });
    }
    const ranges = [], next = [];
    for (const { slot, start } of active) {
      const batch = store.batches[slot];
      const end = batch.indices.length;
      if (end > start) ranges.push({ slot, start, count: end - start });
      if (store.cell.materials.get(batch.materialKey) === batch) next.push({ slot, start: end });
    }
    this.tails.set(store.cell, next);
    this.rooms.push(indexedRoom(building, shell, ranges));
  }
}

function dirty(index, start, count) {
  if (!count) return;
  if (!index.updateRanges.some(r => r.start === start && r.count === count)) index.addUpdateRange(start, count);
  index.needsUpdate = true;
}

/** Only opaque frame roles can exchange triangles with the tail of their batch. */
export function excludeRoom(meshes, ranges) {
  const patches = ranges.map(({ slot, start, count }) => {
    const geometry = meshes[slot].geometry;
    const { index, drawRange } = geometry;
    if (start % 3 || count % 3 || start < 0 || count <= 0 || start + count > index.count
      || drawRange.start !== 0 || drawRange.count < index.count) throw new Error('Invalid interior batch range');
    const end = index.count - count;
    const length = Math.min(count, end - start);
    const saved = index.array.slice(start, start + length);
    return { geometry, start, end, saved, previous: drawRange.count };
  });
  let bytes = 0;
  for (const { geometry, start, end, saved } of patches) {
    const { index } = geometry;
    index.array.copyWithin(start, index.count - saved.length);
    dirty(index, start, saved.length);
    geometry.setDrawRange(0, end);
    bytes += saved.byteLength;
  }
  return {
    bytes,
    restore() {
      for (const { geometry, start, saved, previous } of patches) {
        geometry.index.array.set(saved, start);
        dirty(geometry.index, start, saved.length);
        geometry.setDrawRange(0, previous);
      }
      patches.length = 0;
    },
  };
}
