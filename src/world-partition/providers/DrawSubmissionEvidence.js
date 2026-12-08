function combine(values) {
  if (values.includes(false)) return false;
  return values.length && values.every(value => value === true) ? true : null;
}

/** Read only the pinned renderer's direct buffers; wrapped attributes are unknown. */
export function directAttributeSubmission(renderer, attribute) {
  const backend = renderer?.backend;
  const manager = renderer?._attributes;
  if (!attribute?.isBufferAttribute || attribute.isInterleavedBufferAttribute
      || !backend?.isWebGPUBackend || typeof backend.getBufferAttribute !== 'function'
      || typeof manager?.has !== 'function' || typeof backend.has !== 'function') return null;
  if (backend.getBufferAttribute(attribute) !== attribute) return null;
  if (!manager.has(attribute) || !backend.has(attribute)) return false;
  return Boolean(backend.get(attribute)?.buffer
    && manager.get(attribute)?.version === attribute.version
    && !attribute.updateRanges?.length);
}

function materialSubmission(view, mesh) {
  const prep = view?.drawPreparation;
  if (!prep?.settings?.enabled || prep.disposed || !mesh.material) return null;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return combine(materials.map(material => {
    if (prep.bypassedVariants?.get(mesh)?.has(material)) return null;
    return prep.isMaterialReady(mesh, material);
  }));
}

/** Shared draws are inspected without compiling, uploading or changing scene state. */
export function drawSubmissionEvidence(view, meshes) {
  const draws = [...new Set(meshes.filter(Boolean))];
  const materials = [], instances = [];
  for (const mesh of draws) {
    materials.push(materialSubmission(view, mesh));
    const attributes = Object.values(mesh.geometry?.attributes ?? {}).filter(attribute =>
      attribute.isInstancedBufferAttribute || attribute.isStorageInstancedBufferAttribute
      || attribute.isStorageBufferAttribute);
    if (mesh.instanceMatrix) attributes.push(mesh.instanceMatrix);
    if (mesh.instanceColor) attributes.push(mesh.instanceColor);
    instances.push(combine(attributes.map(attribute => {
      // Three may generate separate binding attributes for ordinary InstancedMesh matrices/colors.
      if ((attribute === mesh.instanceMatrix || attribute === mesh.instanceColor)
          && !attribute.isStorageInstancedBufferAttribute) return null;
      return directAttributeSubmission(view?.renderer, attribute);
    })));
  }
  return { draws: draws.length, materialsPrepared: combine(materials), instanceBuffersSubmitted: combine(instances) };
}
