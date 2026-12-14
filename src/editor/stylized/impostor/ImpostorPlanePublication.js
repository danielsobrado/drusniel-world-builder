import { markAttributeRangeUpdated } from '../attributeUpload.js';

/** The cull may be dirty because records changed, even while the planes are identical. */
export function publishImpostorPlanes(attribute, planes, force = false) {
  const values = attribute.array;
  if (!force) {
    let changed = false;
    for (let index = 0; index < values.length; index += 1) {
      if (values[index] === planes[index]) continue;
      changed = true;
      break;
    }
    if (!changed) return 0;
  }
  values.set(planes);
  return markAttributeRangeUpdated(attribute, 6, { counter: 'treeImpostorAttributeBytesUploaded' });
}
