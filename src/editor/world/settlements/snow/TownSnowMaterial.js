import * as THREE from 'three/webgpu';
import { attribute, float, normalGeometry, normalWorldGeometry, positionGeometry, positionLocal, smoothstep, varying, vec3 } from 'three/tsl';
import { buildingShadeEmission, pavingBounceGain, pavingFillGain } from '../../../stylized/forest/foliageLight.js';
import { snowCoat } from '../../../stylized/surfaceCoatings/SnowCoat.js';
import { townSnowAmount, townSnowColour } from '../view/SettlementSnow.js';

/** Snow of a town from which its roofs carry a blanket rather than the film of SettlementSnow, and at which it lies whole. */
const LIES = Object.freeze([0.45, 0.95]);

/**
 * The blanket on a town's roofs (`roofSnowBlanket`). It grows out of the slates as the town's snow does, and a town
 * without snow folds it to nothing in the vertex stage.
 */
export function createTownSnowMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
  const lying = smoothstep(...LIES, townSnowAmount(attribute('instanceBiomeLook', 'vec4').w));
  const sunk = attribute('snowDepth', 'float').add(0.04).mul(lying.oneMinus());
  // Instancing has run by now: this is the mesh's own space, upright as the building is.
  material.positionNode = positionLocal.sub(vec3(0, sunk, 0)).mul(lying.greaterThan(0).select(1, 0));
  const coat = snowCoat(positionGeometry, normalGeometry, varying(float(1)));
  material.colorNode = townSnowColour(smoothstep(0.1, 0.75, normalWorldGeometry.y)).mul(coat?.tint ?? vec3(1));
  // The sky's light on it, as on the snow of the street below.
  material.emissiveNode = buildingShadeEmission(material.colorNode, { fill: pavingFillGain(), bounce: pavingBounceGain() });
  const normal = coat?.normal();
  if (normal) material.normalNode = normal;
  material.name = 'town-roof-snow';
  return material;
}
