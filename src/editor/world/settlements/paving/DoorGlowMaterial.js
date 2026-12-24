import * as THREE from 'three/webgpu';
import { attribute, color } from 'three/tsl';
import { settlementDusk } from '../view/SettlementDusk.js';

const FIRELIGHT = color('#ffc46a');
/** How many times brighter than the night the ground is on the threshold. */
const GAIN = 11;

/**
 * Light from an open door, laid over whatever ground is there. It multiplies the ground already
 * drawn (`ground × (1 + light)`), so setts stay setts and by day it adds nothing. No scene light:
 * a town has hundreds of doors.
 */
export function createDoorGlowMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12,
  });
  material.colorNode = FIRELIGHT.mul(attribute('pavingEdge', 'float').oneMinus().mul(settlementDusk).mul(GAIN));
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.DstColorFactor;
  material.blendDst = THREE.OneFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  material.name = 'settlement-door-glow';
  return material;
}
