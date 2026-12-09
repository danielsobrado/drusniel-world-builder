import * as THREE from 'three/webgpu';
import { attribute, mix, positionWorld, sin, texture, time, uv, vec3 } from 'three/tsl';
import { getForgedIronPbrMaps } from '../../../../assets/detailPbrMaps.js';
import { gradeTownMaterial } from '../../../../../render/materials/townGrade.js';
import { settlementDusk } from '../SettlementDusk.js';

/** What a room is never darker than: the little light that finds its way in anywhere. */
const AMBIENT = vec3(0.035, 0.033, 0.042);
/** Daylight through a window or a door, by day and once the sun is gone. */
const DAY = vec3(0.95, 1.0, 1.08);
const NIGHT = vec3(0.02, 0.03, 0.06);
/** Which of a town's surface sets each textured interior material wears. */
const SURFACE_ROLE = Object.freeze({ wood: 'timber', plaster: 'plaster', stone: 'stone', props: 'props' });

/**
 * Firelight is never still: two slow, unrelated beats, a little out of step
 * from one room to the next.
 */
function flicker() {
  const phase = positionWorld.x.mul(0.37).add(positionWorld.z.mul(0.53)).floor();
  return sin(time.mul(7.3).add(phase)).mul(sin(time.mul(11.9).add(phase.mul(1.7)))).mul(0.09).add(0.93);
}

/**
 * A room surface. Unlit by the scene — the sun does not reach indoors — and lit
 * instead by what was baked into its vertices (InteriorBuilder): the fire and
 * candles, and the daylight of its openings, which goes with the day.
 */
function litMaterial(set) {
  const material = new THREE.MeshBasicNodeMaterial();
  const tint = attribute('color', 'vec3');
  const base = set ? texture(set.color, uv()).rgb.mul(tint) : tint;
  const daylight = mix(DAY, NIGHT, settlementDusk).mul(attribute('sky', 'float'));
  material.colorNode = base.mul(AMBIENT.add(attribute('fire', 'vec3').mul(flicker())).add(daylight));
  return material;
}

function glowMaterial() {
  const material = new THREE.MeshBasicNodeMaterial();
  const baseColor = attribute('color', 'vec3');
  const wave = sin(positionWorld.y.mul(16.0).sub(time.mul(11.5)).add(positionWorld.x.mul(4.7)).add(positionWorld.z.mul(3.9)))
    .mul(0.085)
    .add(1.04);
  material.colorNode = baseColor.mul(flicker()).mul(wave);
  return material;
}

function skyMaterial() {
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = attribute('color', 'vec3').mul(mix(vec3(1, 1, 1), vec3(0.03, 0.045, 0.09), settlementDusk));
  return material;
}

function exteriorTexturedMaterial(set, slot) {
  const material = new THREE.MeshStandardNodeMaterial({
    color: '#ffffff',
    map: set?.color ?? null,
    normalMap: set?.normal ?? null,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: set?.arm ?? null,
    aoMap: set?.arm ?? null,
    vertexColors: true,
    roughness: set ? 1 : 0.9,
    metalness: 0,
    envMapIntensity: 0.82,
  });
  material.userData.workshopSlot = slot;
  gradeTownMaterial(material, slot, { plastered: false });
  return material;
}

function materialFor(key, surfaces) {
  if (key === 'glow') return glowMaterial();
  if (key === 'sky') return skyMaterial();
  // The doorway seen from the street stands in the sun like the house round it.
  if (key === 'exterior') return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  if (key === 'exteriorWood') return exteriorTexturedMaterial(surfaces?.timber ?? null, 'wood');
  if (key === 'exteriorStone') return exteriorTexturedMaterial(surfaces?.stone ?? null, 'stone');
  if (key === 'exteriorIron') {
    const ironPbr = getForgedIronPbrMaps();
    return new THREE.MeshStandardNodeMaterial({
      color: '#ffffff',
      normalMap: ironPbr.normal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: ironPbr.arm,
      metalnessMap: ironPbr.arm,
      aoMap: ironPbr.arm,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.88,
      envMapIntensity: 1.05,
    });
  }
  return litMaterial(SURFACE_ROLE[key] ? surfaces?.[SURFACE_ROLE[key]] ?? null : null);
}

/**
 * Spatial batches share one material per role across the town. Their positions
 * stay in the original settlement frame, including the world-position flicker.
 *
 * @param {object[]} batches from `settlementInteriorArrays`
 * @param {?object} surfaces the town's surface sets, by role
 * @param {Map<string, THREE.Material>} materials shared across installation slices
 */
export function createInteriorMeshes(batches, surfaces, materials = new Map()) {
  return batches.map(group => {
    const key = group.materialKey;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(group.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(group.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(group.colors, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(group.uvs, 2));
    geometry.setAttribute('fire', new THREE.BufferAttribute(group.fire, 3));
    geometry.setAttribute('sky', new THREE.BufferAttribute(group.sky, 1));
    geometry.setIndex(new THREE.BufferAttribute(group.indices, 1));
    if (group.boundingSphere) geometry.boundingSphere = group.boundingSphere;
    else geometry.computeBoundingSphere();
    let material = materials.get(key);
    if (!material) {
      material = materialFor(key, surfaces);
      material.name = `settlement-interior-${key}`;
      materials.set(key, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${material.name}-${group.cellX}:${group.cellZ}-${group.part}`;
    mesh.userData.interiorKey = key;
    // Static local identity; the site's paving root follows the floating origin.
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = key.startsWith('exterior');
    mesh.castShadow = key === 'exteriorWood' || key === 'exteriorIron';
    // Whole-scene warmup excludes these; the site's explicit publication prepares
    // each bounded batch before revealing the complete town.
    mesh.userData.skipWarmup = true;
    return mesh;
  });
}
