import { PACK_VERSION } from './closeFoliageSettings.js';

export function* foliageSources(surface) {
  const views = [['tree', surface.treeView], ['shrub', surface.bushView],
    ...[surface.groundDetailView, surface.tropicalKitView].map(view => ['ground', view])];
  for (const [tier, view] of views) {
    if (!view?.prototypes) continue;
    for (const [index, entry] of view.prototypes.entries()) {
      if (!entry) continue;
      const parts = Array.isArray(entry) ? entry : [entry];
      for (const [slot, part] of parts.entries()) {
        if (tier === 'tree' && part.kind !== 'leaf') continue;
        if (tier === 'ground' && (!part.closeSource || ![undefined, 'auto', 'leaf', 'foliage'].includes(part.closeRole))) continue;
        if (tier === 'shrub' && !part.prototypeId) continue;
        const id = part.prototypeId ?? part.closeSource;
        if (!id || !part.geometry?.attributes.normal || !part.material) continue;
        const key = [tier, id, tier === 'tree' ? index : part.closeIndex ?? 0, slot].join('|');
        const mesh = (view.renderers ?? view.meshes)?.[index]?.[slot];
        yield { key, tier, part, mesh, view, family: part.proxyProfile ?? part.closeFamily ?? 'default' };
      }
    }
  }
}

export function sourceData({ key, tier, part, family }) {
  const { geometry, material } = part;
  const attributes = {};
  for (const name of Object.keys(geometry.attributes).sort()) {
    const attr = geometry.attributes[name];
    if (attr.isInstancedBufferAttribute || name.startsWith('instance')) continue;
    const values = [];
    for (let i = 0; i < attr.count; ++i) {
      for (let j = 0; j < attr.itemSize; ++j) values.push(Math.fround(attr.getComponent(i, j)));
    }
    attributes[name] = { size: attr.itemSize, values };
  }
  return {
    version: PACK_VERSION, key, tier, family, attributes, source: part.scenePath ?? part.closeSource ?? key,
    index: geometry.index ? Array.from(geometry.index.array) : Array.from({ length: geometry.attributes.position.count }, (_, i) => i),
    lobes: geometry.userData.closeLobes ?? [], tips: geometry.userData.closeTips ?? [],
    fit: part.proxyLobes ?? [], cut: material.alphaTest, mapped: !!material.map,
    role: part.closeRole ?? (tier === 'tree' ? 'leaf' : 'auto'),
  };
}

export async function digestBytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
