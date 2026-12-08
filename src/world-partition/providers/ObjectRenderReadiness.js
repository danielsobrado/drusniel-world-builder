function containsObject(mesh, id) {
  if (!mesh?.visible || !(mesh.count > 0)) return false;
  const row = mesh.userData?.objectIds?.indexOf(id) ?? -1;
  return row >= 0 && row < mesh.count;
}

function materialEvidence(meshes, preparation) {
  if (!preparation?.settings?.enabled || preparation.disposed) return null;
  let verified = true;
  for (const mesh of meshes) {
    if (!mesh.material || !preparation.isMaterialReady(mesh, mesh.material)) return false;
    if (preparation.bypassedVariants?.get(mesh)?.has(mesh.material)) verified = false;
  }
  return verified ? true : null;
}

function instanceUploadEvidence(meshes, renderer) {
  const attributes = renderer?._attributes;
  if (!renderer?.backend?.isWebGPUBackend || !attributes?.has || !attributes?.get) return null;
  let verified = true;
  for (const mesh of meshes) {
    const matrix = mesh.instanceMatrix;
    // Three may wrap ordinary instancing attributes in node-owned buffers.
    if (!matrix?.isStorageInstancedBufferAttribute) { verified = false; continue; }
    if (!attributes.has(matrix) || attributes.get(matrix)?.version !== matrix.version) return false;
  }
  return verified ? true : null;
}

/** Check published instance membership and draw preparation, not GPU execution. */
export function objectRenderReadiness(view, objects) {
  if (!view || view.disposed) return { ready: null, reason: 'object-view-unverified' };
  if (objects.length === 0) return { ready: true, reason: 'no-placed-objects' };
  const preparation = view.terrainView?.drawPreparation;
  let verified = true;
  let matricesSubmitted = true;
  for (const object of objects) {
    const renderer = view.renderers.get(object.definitionKey);
    if (!renderer?.parts?.length) return { ready: false, reason: 'object-model-pending' };
    const record = renderer.placementRecords?.get(object.id);
    if (!record || record.signature !== JSON.stringify(object)
        || view.allPlacementsDirty || view.dirtyPlacements?.has(object.id)) {
      return { ready: false, reason: 'object-placement-pending' };
    }
    const bands = renderer.lodMeshes ? Object.values(renderer.lodMeshes) : [renderer.meshes];
    const published = bands.find(meshes => meshes.length && meshes.every(mesh => containsObject(mesh, object.id)));
    if (!published) return { ready: false, reason: 'object-instances-pending' };
    const meshes = [...published];
    if (record.foundationMatrix) {
      if (!containsObject(renderer.foundationMesh, object.id)) return { ready: false, reason: 'object-foundation-pending' };
      meshes.push(renderer.foundationMesh);
    }
    const ready = materialEvidence(meshes, preparation);
    if (ready === false) return { ready: false, reason: 'object-material-pending' };
    if (ready === null) verified = false;
    const uploaded = instanceUploadEvidence(meshes, view.terrainView?.renderer);
    if (uploaded === false) return { ready: false, reason: 'object-matrix-upload-pending' };
    if (uploaded === null) matricesSubmitted = false;
  }
  // Other attributes and textures may be renderer-owned wrappers; do not certify all uploads.
  return { ready: null, reason: verified ? 'object-draw-prepared-upload-unverified' : 'object-material-unverified',
    published: true, materialsPrepared: verified, matricesSubmitted: matricesSubmitted ? true : null };
}
