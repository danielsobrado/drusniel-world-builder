import { bakeWorldGeometry, ensureVertexNormals } from '../StylizedPrototypeBake.js';

export function* iterateAuthoredBushLods(scene, scale = 1) {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid authored shrub scale.');
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse(node => { if (node.isMesh && node.geometry) meshes.push(node); });
  const near = meshes.find(node => node.name === 'ez-shrub-lod0');
  const proxy = meshes.find(node => node.name === 'ez-shrub-lod1');
  if (meshes.length !== 2 || !near || !proxy) throw new Error('Expected two named shrub LOD meshes.');
  const geometry = bakeWorldGeometry(near);
  yield geometry;
  const proxyGeometry = bakeWorldGeometry(proxy);
  yield proxyGeometry;
  geometry.scale(scale, scale, scale);
  proxyGeometry.scale(scale, scale, scale);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const x = -(min.x + max.x) / 2, y = -min.y, z = -(min.z + max.z) / 2;
  for (const part of [geometry, proxyGeometry]) {
    part.translate(x, y, z);
    part.computeBoundingBox();
    part.computeBoundingSphere();
    ensureVertexNormals(part);
  }
  return [{geometry, source: near, authoredProxy: {geometry: proxyGeometry, source: proxy}}];
}
