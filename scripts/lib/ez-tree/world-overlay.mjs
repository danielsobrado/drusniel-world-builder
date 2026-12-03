export function applyWorldOverlay(config, mapping, manifest, { candidate, detail = 'lod0' }) {
  if (mapping?.version !== 1 || !['lod0', 'lod1', 'lod2'].includes(detail)) throw new Error('Invalid EZ-Tree preview mapping.');
  const result = structuredClone(config);
  const surface = result.stylizedSurface;
  // Both comparison modes use the same proxy fallback; existing atlases cannot represent new geometry.
  surface.lod.impostor.enabled = false;
  if (!candidate) return { config: result, routes: new Map() };
  const routes = new Map();
  const byId = new Map(manifest.records.map(r => [r.id, r]));
  for (const [kind, list, variants] of [
    ['trees', mapping.trees, surface.assets.treeVariants],
    ['bushes', mapping.bushes, surface.assets.bushVariants],
  ]) {
    if (!Array.isArray(list) || !Array.isArray(variants)) throw new Error('Invalid preview variants.');
    const scenes = new Set();
    for (const item of list) {
      if (scenes.has(item.scene)) throw new Error('Duplicate preview substitution.');
      scenes.add(item.scene);
      const indices = variants.map((v, i) => v.scene === item.scene ? i : -1).filter(i => i >= 0);
      const record = byId.get(item.candidate);
      const output = record?.outputs.find(o => o.id === detail);
      if (indices.length !== 1 || !output || (kind === 'bushes') !== (record.species === 'shrub')) throw new Error('Missing or incompatible preview substitution: ' + item.scene);
      const index = indices[0];
      const old = variants[index];
      const scene = `/assets/${kind}/ez-tree-candidate/${record.id}-${detail}.glb`;
      if (routes.has(scene)) throw new Error('Duplicate preview asset URL.');
      routes.set(scene, output);
      const next = { ...old, scene, scale: 1 };
      if (kind === 'trees') {
        delete next.prototypeGroups;
        next.trunkMaterial = 'EZ bark';
        next.leafMaterial = 'EZ leaves';
        next.pivot = 'trunk';
      }
      variants[index] = next;
    }
  }
  return { config: result, routes };
}
