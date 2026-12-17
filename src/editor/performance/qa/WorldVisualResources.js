import { instancePatchPagePool } from '../../stylized/lod/InstancePatchPagePool.js';

/** Bounded, on-demand accounting. This is tracked resources, not driver GPU memory. */
export function trackedWorldResources(editor) {
  const geometries = new Set(), arrays = new Set(), textures = new Set(), buffers = new Set();
  let geometryBytes = 0, textureBytes = 0, instanceBytes = 0;
  let waterTextureBytes = 0;
  const waterSlots = editor.stylizedSurface.waterSlots ?? [];
  const waterFields = { field: 0, flow: 0, appearance: 0, obstacle: 0 };
  const countArray = array => {
    if (!array || arrays.has(array)) return 0;
    arrays.add(array);
    const buffer = array.buffer;
    if (!buffer) return array.byteLength ?? 0;
    if (buffers.has(buffer)) return 0;
    buffers.add(buffer);
    return buffer.byteLength;
  };
  for (const slot of waterSlots) for (const [kind, texture] of [
    ['field', slot.waterFieldTexture], ['flow', slot.waterFlowTexture],
    ['appearance', slot.waterAppearanceTexture], ['obstacle', slot.waterObstacleTexture],
  ]) {
    if (!texture || textures.has(texture)) continue;
    textures.add(texture);
    const bytes = countArray(texture.image?.data);
    waterTextureBytes += bytes;
    waterFields[kind] += bytes;
  }
  editor.terrainView.scene.traverse(object => {
    const geometry = object.geometry;
    if (geometry && !geometries.has(geometry)) {
      geometries.add(geometry);
      geometryBytes += countArray(geometry.index?.array);
      for (const attribute of Object.values(geometry.attributes)) geometryBytes += countArray(attribute.array ?? attribute.data?.array);
    }
    const bytes = countArray(object.instanceMatrix?.array) + countArray(object.instanceColor?.array);
    instanceBytes += bytes;
    geometryBytes += bytes;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!material) continue;
      for (const value of [...Object.values(material), ...(material.resourceTextures ?? [])]) {
        if (!value?.isTexture || textures.has(value)) continue;
        textures.add(value);
        textureBytes += value.mipmaps?.length
          ? value.mipmaps.reduce((sum,mip) => sum + countArray(mip.data),0)
          : value.image?.data ? countArray(value.image.data)
            : (value.image?.width ?? 0)*(value.image?.height ?? 0)*4;
      }
    }
  });
  const voxel = { slots: editor.voxelPrototype?.slots?.length ?? 0, storageBytes: 0, additionalBytes: 0 };
  const voxelAttributes = new Set();
  for (const slot of editor.voxelPrototype?.slots ?? []) {
    const chunk = slot.chunk;
    if (!chunk) continue;
    for (const attribute of [chunk.densityBuffer, chunk.smoothedDensityBuffer, chunk.classificationBuffer,
      chunk.positionBuffer, chunk.normalBuffer, chunk.drawBuffer, chunk.stampShapeBuffer,
      chunk.stampControlBuffer, ...(chunk.lookupAttributes ?? [])]) {
      if (!attribute || voxelAttributes.has(attribute)) continue;
      voxelAttributes.add(attribute);
      voxel.storageBytes += attribute.array?.byteLength ?? 0;
      voxel.additionalBytes += countArray(attribute.array);
    }
  }
  const farTerrain = editor.terrainView.macroFarTerrain;
  const farTerrainCacheBytes = farTerrain?.sampleCache?.byteLength ?? 0;
  const farTerrainStagingBytes = ['pendingPositions', 'pendingColors', 'pendingSnow', 'pendingIce',
    'pendingLift', 'pendingNormals', 'pendingHeights', 'pendingTileIds', 'pendingForest', 'radii', 'normalEdges']
    .reduce((bytes, name) => bytes + countArray(farTerrain?.[name]), farTerrain?.vista?.stagingBytes ?? 0);
  const sceneryPatchPoolBytes = instancePatchPagePool.retainedBytes;
  const placementBytes = editor.stylizedSurface.preparedPlacement?.arrayBytes ?? 0;
  const interactionBytes = [editor.stylizedSurface.meadowGrass?.interaction,editor.stylizedSurface.meadowGrass?.spellGround]
    .reduce((bytes,map)=>bytes+[map?.pixels,map?.scratch,map?.press,map?.pressScratch].reduce((n,array)=>n+countArray(array),0),0);
  const workers = editor.terrainView.worldStore.chunkWorker;
  const settlements = { main: editor.terrainView.worldStore.generator.settlementField?.planCache?.getStatus() ?? null,
    terrainWorkers: [...(workers?.settlementCacheStatuses?.values() ?? [])],
    authority: [...(workers?.settlementWorker?.settlementCacheStatuses?.values() ?? [])] };
  let settlementSkylineBytes = 0;
  for (const [entry] of editor.terrainView.worldStore.generator.settlementField?.planCache?.entries ?? []) {
    for (const name of ['positions', 'normals', 'colors', 'indices']) settlementSkylineBytes += countArray(entry.skyline?.[name]);
  }
  const info = editor.terrainView.renderer?.info;
  const rendererAccountedBytes = Number.isFinite(info?.memory?.total) ? info.memory.total : null;
  let accountedTextureBytes = 0, accountedGeometryBytes = 0, unknownTextures = 0, unknownGeometries = 0;
  for (const texture of textures) {
    const bytes = info?.memoryMap?.get?.(texture);
    if (Number.isFinite(bytes) && bytes >= 0) accountedTextureBytes += bytes;
    else unknownTextures++;
  }
  for (const geometry of geometries) {
    const bytes = info?.memoryMap?.get?.(geometry);
    if (Number.isFinite(bytes) && bytes >= 0) accountedGeometryBytes += bytes;
    else unknownGeometries++;
  }
  const rendererAccounting = { totalBytes: rendererAccountedBytes, accountedTextureBytes,
    accountedGeometryBytes, unknownTextures, unknownGeometries };
  return { label:'tracked resource bytes', accountingVersion: 4, rendererAccounting, geometryBytes, instanceBytes, textureBytes, waterTextureBytes, waterFields,
    counts: { geometries: geometries.size, textures: textures.size, arrays: arrays.size, buffers: buffers.size }, waterSlots: waterSlots.length, placementBytes, interactionBytes,
    settlements, settlementSkylineBytes, voxel, sceneryPatchPoolBytes, farTerrainCacheBytes, farTerrainStagingBytes,
    total:geometryBytes+textureBytes+waterTextureBytes+placementBytes+interactionBytes+settlementSkylineBytes+voxel.additionalBytes+sceneryPatchPoolBytes+farTerrainCacheBytes+farTerrainStagingBytes,
    included:['scene geometry attributes','instance matrices/colors','material texture sources/mips','water field texture arrays','prepared placement arrays','interaction pixels, scroll scratch and float press buffers','voxel storage arrays','retained scenery patch pages','far terrain staging and origin cache'] };
}
