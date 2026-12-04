import * as THREE from 'three';

const positive = n => Number.isFinite(n) && n > 0;
const integer = n => Number.isSafeInteger(n) && n > 0;
export function makeOptions(TreeOptions, preset, recipe, seed, limits) {
  const o = new TreeOptions();
  o.copy(structuredClone(preset));
  o.copy(recipe.overrides ?? {});
  o.seed = seed;
  o.trellis.enabled = false;
  if (recipe.species === 'shrub') o.bark.textureScale.x = 0.1;
  const b = o.branch;
  if (!integer(b.levels) || b.levels > 3 || !integer(o.leaves.count) || !positive(o.leaves.size)) throw new Error('Invalid growth parameters.');
  let branches = 1, generation = 1;
  for (let i = 0; i <= b.levels; i++) {
    if (!integer(b.sections[i]) || b.sections[i] > 32 || !integer(b.segments[i]) || b.segments[i] > 24 ||
        !positive(b.length[i]) || !positive(b.radius[i])) throw new Error('Invalid branch dimensions.');
    if (i === b.levels) break;
    if (!integer(b.children[i])) throw new Error('Invalid child count.');
    generation *= b.children[i] + (o.type === 'deciduous' ? 1 : 0);
    branches += generation;
    if (branches > limits.branches) throw new Error('Branch budget exceeded.');
  }
  if (generation * (o.leaves.count + (o.type === 'deciduous' ? 1 : 0)) * 2 > limits.leafCards) throw new Error('Leaf card budget exceeded.');
  return o;
}

export function validateGeometry(g, limit) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  if (!p?.count || p.count > limit || n?.count !== p.count || uv?.count !== p.count ||
      !g.index?.count || g.index.count % 3) throw new Error('Invalid geometry layout.');
  for (const attr of [p, n, uv]) if (!attr.array.every(Number.isFinite)) throw new Error('Non-finite geometry.');
  if (!g.index.array.every(i => i < p.count)) throw new Error('Invalid index.');
  return g.index.count / 3;
}

function blendNormals(g, center, extent, weight) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const radial = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    radial.fromBufferAttribute(p, i).sub(center).divide(extent).normalize();
    normal.fromBufferAttribute(n, i).normalize().lerp(radial, weight).normalize();
    if (normal.lengthSq() < 1e-8) normal.set(0, 1, 0);
    n.setXYZ(i, normal.x, normal.y, normal.z);
  }
}

export function disposePrototype(records) {
  for (const record of records) {
    record.branches.dispose();
    record.leaves.dispose();
  }
}

export function generatePrototype(Tree, options, recipe, config) {
  const tree = new Tree(options);
  const records = [];
  try {
    let scale, ground, center, extent;
    let previous = Infinity;
    for (const lod of config.lods) {
      const parts = tree.createGeometry(lod.detail);
      const record = { id: lod.id, ...parts };
      records.push(record);
      const triangles = validateGeometry(parts.branches, config.limits.vertices) + validateGeometry(parts.leaves, config.limits.vertices);
      if (triangles > lod.maxTriangles || triangles >= previous) throw new Error(`LOD triangle budget failed for ${recipe.id}/${lod.id}: ${triangles}`);
      previous = triangles;
      parts.branches.computeBoundingBox();
      parts.leaves.computeBoundingBox();
      if (scale === undefined) {
        const bounds = parts.branches.boundingBox.clone().union(parts.leaves.boundingBox);
        ground = recipe.species === 'shrub' ? bounds.min.y : parts.branches.boundingBox.min.y;
        scale = recipe.height / (bounds.max.y - ground);
        if (!positive(scale)) throw new Error('Invalid prototype height.');
        center = parts.leaves.boundingBox.getCenter(new THREE.Vector3());
        extent = parts.leaves.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(1e-4, 1e-4, 1e-4));
      }
      blendNormals(parts.leaves, center, extent, recipe.normalBlend);
      for (const g of [parts.branches, parts.leaves]) {
        const uv = g.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
        g.translate(0, -ground, 0);
        g.scale(scale, scale, scale);
        g.computeBoundingBox();
        g.computeBoundingSphere();
      }
      record.triangles = triangles;
    }
    return records;
  } catch (error) {
    disposePrototype(records);
    throw error;
  } finally {
    for (const mesh of [tree.branchesMesh, tree.leavesMesh]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
