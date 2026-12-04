export function applyWorldOverlay(config, mapping, manifest, { candidate, detail = 'lod0' }) {
  if (mapping?.version !== 1 || !['lod0', 'lod1', 'lod2', 'adaptive'].includes(detail)) throw new Error('Invalid EZ-Tree preview mapping.');
  const result = structuredClone(config);
  const surface = result.stylizedSurface;
  // Both comparison modes use the same proxy fallback; existing atlases cannot represent new geometry.
  surface.lod.impostor.enabled = false;
  if (detail === 'adaptive') {
    const tree = surface.lod.tree;
    tree.proxyRadius = Math.min(tree.impostorRadius, Math.max(tree.proxyRadius, tree.meshRadius + 1));
  }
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
      const nearDetail = detail === 'adaptive' ? 'lod0' : detail;
      const output = record?.outputs.find(o => o.id === nearDetail);
      if (indices.length !== 1 || !output || (kind === 'bushes') !== (record.species === 'shrub')) throw new Error('Missing or incompatible preview substitution: ' + item.scene);
      const index = indices[0];
      const old = variants[index];
      const bundle = kind === 'bushes' && detail === 'adaptive';
      const scene = `/assets/${kind}/ez-tree-candidate/${record.id}-${bundle ? 'adaptive' : nearDetail}.glb`;
      if (routes.has(scene)) throw new Error('Duplicate preview asset URL.');
      const next = { ...old, id: old.id ?? old.scene, scene, scale: 1 };
      if (bundle) {
        const proxy = record.outputs.find(o => o.id === 'lod1');
        if (!proxy) throw new Error('Missing authored shrub proxy: ' + record.id);
        routes.set(scene, {bundle: [output, proxy]});
        next.authoredBushLods = true;
      } else routes.set(scene, output);
      if (kind === 'trees') {
        delete next.prototypeGroups;
        next.trunkMaterial = 'EZ bark';
        next.leafMaterial = 'EZ leaves';
        next.pivot = 'trunk';
        if (detail === 'adaptive') {
          next.authoredLods = {};
          for (const [band, level] of [['proxy', 'lod1'], ['fallback', 'lod2']]) {
            const reduced = record.outputs.find(o => o.id === level);
            if (!reduced) throw new Error('Missing authored detail: ' + record.id + '/' + level);
            const url = `/assets/${kind}/ez-tree-candidate/${record.id}-${level}.glb`;
            if (routes.has(url)) throw new Error('Duplicate preview asset URL.');
            routes.set(url, reduced);
            next.authoredLods[band] = url;
          }
        }
      }
      variants[index] = next;
    }
  }
  return { config: result, routes };
}
