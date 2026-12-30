import * as THREE from 'three/webgpu';

/**
 * What a loose stone is drawn with: the same neutral stone surface set as the town's masonry, under the vertex colours
 * of SettlementStoneMesh. A boulder by the wall is the wall's stone.
 */
export function createSettlementStoneMaterial(surfaces) {
  const set = surfaces?.stone ?? null;
  const material = new THREE.MeshStandardNodeMaterial({
    color: '#ffffff',
    map: set?.color ?? null,
    normalMap: set?.normal ?? null,
    roughnessMap: set?.arm ?? null,
    vertexColors: true,
    roughness: set ? 1 : 0.92,
    metalness: 0,
    envMapIntensity: 0.6,
  });
  material.userData.workshopSlot = 'stone';
  return material;
}
