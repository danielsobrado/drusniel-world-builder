import { BufferGeometry, InstancedBufferAttribute } from 'three/webgpu';

const isInstanced = attribute => attribute.isInstancedBufferAttribute === true
  || attribute.data?.isInstancedInterleavedBuffer === true;

/**
 * A geometry with its own instance rows and `source`'s vertex attributes themselves, so
 * both draw from one set of GPU vertex buffers. Free it with `disposeSharedInstanceGeometry`,
 * and before `source`: whichever is disposed takes the buffers it still holds.
 */
export function sharedInstanceGeometry(source, capacity) {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    geometry.setAttribute(name, isInstanced(attribute)
      ? new InstancedBufferAttribute(new Float32Array(capacity * attribute.itemSize), attribute.itemSize)
      : attribute);
  }
  geometry.setIndex(source.index);
  geometry.userData = source.userData;
  geometry.morphAttributes = source.morphAttributes;
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  for (const group of source.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.setDrawRange(source.drawRange.start, source.drawRange.count);
  geometry.boundingBox = source.boundingBox?.clone() ?? null;
  geometry.boundingSphere = source.boundingSphere?.clone() ?? null;
  return geometry;
}

/** Three frees every attribute a disposed geometry still holds, so let go of the borrowed ones first. */
export function disposeSharedInstanceGeometry(geometry) {
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (!isInstanced(attribute)) geometry.deleteAttribute(name);
  }
  geometry.setIndex(null);
  geometry.dispose();
}
