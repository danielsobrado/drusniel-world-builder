function shadowOwners(editor) {
  const sky = editor.stylizedSurface?.skyView;
  const cascades = sky?.cascades?.node?.lights;
  const lights = cascades?.length ? cascades : [sky?.directional];
  return lights.filter(light => light?.castShadow && light.shadow).map(light => light.shadow);
}

export function refreshVegetationLabShadows(editor) {
  const owners = shadowOwners(editor);
  for (const shadow of owners) shadow.needsUpdate = true;
  return owners.length;
}

export function vegetationLabRenderState(editor) {
  const terrain = editor.terrainView;
  const post = terrain.postProcessing;
  const history = post?.history;
  const active = terrain.activeRenderPath === 'post-processing';
  return {
    path: terrain.activeRenderPath,
    topology: active ? post?.topologySignature ?? null : null,
    temporal: active && history ? {
      resetCount: history.resetCount,
      resetReason: history.lastResetReason,
      jitterIndex: history.jitterIndex,
      taaEnabled: post.frameState.temporalEnabled,
      taaValid: history.taaColourValid && history.taaDepthValid,
      ssrEnabled: Boolean(post.graph?.ssr),
      ssrValid: history.ssrValid,
      reactive: post.invalidation.isReactive(),
      atmosphereQuality: post.atmosphericAdmission?.qualityKey ?? null,
    } : null,
    shadows: shadowOwners(editor).map(shadow => ({
      dirty: Boolean(shadow.needsUpdate),
      allocated: Boolean(shadow.map),
      width: shadow.map?.width ?? null,
      height: shadow.map?.height ?? null,
    })),
  };
}

export function resetVegetationLabHistory(editor) {
  const terrain = editor.terrainView;
  if (terrain.activeRenderPath !== 'post-processing') return null;
  const post = terrain.postProcessing;
  if (!post?.history || post.disposed || typeof post.invalidation?.invalidate !== 'function') {
    throw new Error('Active post-processing history is unavailable.');
  }
  post.invalidation.invalidate('MANUAL_RESET');
  return post.history.resetCount;
}
