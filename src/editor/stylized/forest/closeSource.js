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
        if (tier === 'ground' && (part.closeFamily === 'grass-tuft' || !part.closeSource || ![undefined, 'auto', 'leaf', 'foliage'].includes(part.closeRole))) continue;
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

/** Digest typed buffers directly so checking a donor never serializes a mesh on the render thread. */
export async function prototypeDigest({ key, tier, part, family }) {
  const { geometry, material } = part;
  const attributes = Object.entries(geometry.attributes).filter(([name,a]) =>
    !name.startsWith('instance') && !a.isInstancedBufferAttribute).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  if (geometry.index) attributes.push(['index', geometry.index]);
  const hashes = await Promise.all(attributes.map(async ([name, a]) => [
    name, a.itemSize, a.count, a.normalized, a.offset, a.data?.stride, a.array.constructor.name, await digestBytes(a.array),
  ]));
  const signature = [PACK_VERSION, key, tier, family, hashes, material.alphaTest, Boolean(material.map),
    part.closeRole, part.proxyLobes, geometry.userData.closeLobes, geometry.userData.closeTips];
  return digestBytes(new TextEncoder().encode(JSON.stringify(signature)));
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

/** Require three interior foliage samples before reshaping a triangle in a mixed atlas. */
export function mixedLeafTriangles(source, pixels, width, height, flipY) {
  const { uv } = source.attributes;
  if (!uv || uv.size !== 2) return [];
  const linear = channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const mask = (u, v) => {
    const x = Math.floor(u * width), y = Math.floor((flipY ? 1 - v : v) * height);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = 4 * (y * width + x);
    if (pixels[i+3] < source.cut * 255) return false;
    const r = linear(pixels[i]), g = linear(pixels[i+1]), b = linear(pixels[i+2]);
    const lead = (g - Math.max(r * 0.9, b * 1.25)) / Math.max(g, 0.001);
    const t = Math.min(1, Math.max(0, (lead - 0.02) / 0.13));
    return t * t * (3 - 2 * t) >= 0.9;
  };
  const result = [];
  for (let i = 0; i < source.index.length; i += 3) {
    const ids = source.index.slice(i, i + 3);
    const sample = (axis, k) => ids.reduce((v, id, j) => v + uv.values[id*2+axis] * (j === k ? 0.5 : 0.25), 0);
    if (ids.every((_, k) => mask(sample(0,k), sample(1,k)))) result.push(i / 3);
  }
  return result;
}

export async function digestBytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
