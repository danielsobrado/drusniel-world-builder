import * as THREE from 'three/webgpu';
import { resolveAssetUrl } from '../../../assets/assetUrl.js';
import { authoredVariant } from '../SettlementAuthoredKinds.js';

/**
 * One pooled authored prop (SettlementAuthoredKinds) as parts the instanced
 * renderers can draw: each mesh of its scene with its transform baked in, in a
 * node material carrying the scene's own maps. The pool grades and snows the
 * material as the town's `family` of material, so a haystack under snow takes
 * the snow the thatch does.
 *
 * @param {{ load(url: string): Promise<{ scene: THREE.Object3D }> }} loader a GLTF loader (createStylizedSceneLoader)
 * @param {string} baseUrl the app's base URL
 * @param {{ kind: string, variant: number }} entry
 * @returns {Promise<{ parts: Array<{ geometry: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4 }>, family: string }>}
 */
export async function loadSettlementAuthoredParts(loader, baseUrl, entry) {
  const { scene: url, family } = authoredVariant(entry.kind, entry.variant);
  const gltf = await loader.loadAsync(resolveAssetUrl(baseUrl, url));
  return { parts: authoredParts(gltf.scene, family), family };
}

/** The meshes of a loaded scene as instanced-renderer parts, its source geometry and materials released. */
export function authoredParts(scene, family) {
  scene.updateMatrixWorld(true);
  const parts = [];
  const materials = new Map();
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const geometry = new THREE.BufferGeometry();
    // Only what the settlement materials read: shape, shading and one UV set.
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = object.geometry.getAttribute(name);
      if (attribute) geometry.setAttribute(name, attribute.clone());
    }
    if (object.geometry.index) geometry.setIndex(object.geometry.index.clone());
    geometry.applyMatrix4(object.matrixWorld);
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!materials.has(source)) materials.set(source, nodeMaterial(source, family));
    parts.push({ geometry, material: materials.get(source), matrix: new THREE.Matrix4() });
  });
  scene.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    // Maps move to the node materials; only the loader's own material objects go.
    for (const material of [object.material].flat()) material.dispose();
  });
  if (!parts.length) throw new Error('An authored settlement prop has no meshes.');
  return parts;
}

/** The loader's material as a standard node material with the same maps and response. */
function nodeMaterial(source, family) {
  const material = new THREE.MeshStandardNodeMaterial({
    color: source.color?.clone() ?? new THREE.Color(1, 1, 1),
    map: source.map ?? null,
    normalMap: source.normalMap ?? null,
    roughnessMap: source.roughnessMap ?? null,
    metalnessMap: source.metalnessMap ?? null,
    aoMap: source.aoMap ?? null,
    roughness: source.roughness ?? 0.85,
    metalness: source.metalness ?? 0,
    envMapIntensity: 0.6,
    alphaTest: source.alphaTest ?? 0,
    transparent: false,
    side: source.side ?? THREE.FrontSide,
  });
  if (source.normalScale) material.normalScale.copy(source.normalScale);
  material.userData.workshopSlot = family;
  return material;
}
