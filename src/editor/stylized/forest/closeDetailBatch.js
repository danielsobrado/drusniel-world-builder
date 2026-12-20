import { InstancedBufferAttribute, InstancedMesh } from 'three';
import { attribute, modelWorldMatrix, positionLocal, sin, vec3, vec4 } from 'three/tsl';
import { sampleWorldWind } from '../../weather/wind/worldWindState.js';
import { decodeDetail } from './closePack.js';

function upload(attr, offset, count) {
  attr.addUpdateRange(offset, count);
  attr.needsUpdate = true;
}

export function detailBytes(source, record, capacity) {
  const instanced = Object.values(source.geometry.attributes).filter(a => a.isInstancedBufferAttribute);
  return record.bytes + capacity * (64 + instanced.reduce((n,a) => n + a.itemSize * a.array.BYTES_PER_ELEMENT, 0));
}

/** The base renderer owns placement, material inputs and the shadow caster. */
export function createDetailBatch(source, record, buffer, capacity, preparation, renderer) {
  const geometry = decodeDetail(buffer, record);
  const fields = [];
  for (const [name, attr] of Object.entries(source.geometry.attributes)) {
    if (!attr.isInstancedBufferAttribute) continue;
    const target = new InstancedBufferAttribute(new attr.array.constructor(capacity * attr.itemSize), attr.itemSize, attr.normalized);
    geometry.setAttribute(name, target);
    fields.push([attr, target]);
  }
  const limits = renderer?.backend?.device?.limits;
  if (fields.length + 4 > (limits?.maxVertexBuffers ?? 8)
    || Object.keys(geometry.attributes).length + 4 > (limits?.maxVertexAttributes ?? 16)) {
    geometry.dispose();
    throw new Error('Insufficient detail vertex bindings');
  }
  const material = source.material.clone();
  // Preserve the morphology wrapper assigned to the live LOD material.
  if (Object.hasOwn(source.material, 'setupPosition')) material.setupPosition = source.material.setupPosition;
  if (material.positionNode) {
    const motion = attribute('foliageMotion', 'vec4');
    const wind = sampleWorldWind(modelWorldMatrix.mul(vec4(positionLocal, 1)).xz);
    const wave = sin(motion.x.mul(2 * Math.PI).add(wind.gust.mul(2)));
    const tip = wind.direction.mul(wave.mul(motion.y.pow(2)).mul(wind.envelope.clamp(0, 2)).mul(0.006));
    material.positionNode = material.positionNode.add(vec3(tip.x, 0, tip.y));
  }
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = source.name + '-close-' + record.variant;
  mesh.layers.mask = source.layers.mask;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(source.matrix);
  mesh.visible = false;
  mesh.count = 0;
  mesh.castShadow = false;
  mesh.receiveShadow = source.receiveShadow;
  mesh.frustumCulled = false;
  mesh.renderOrder = source.renderOrder;
  mesh.userData.closeFoliage = true;
  fields.push([source.instanceMatrix, mesh.instanceMatrix]);
  source.parent.add(mesh);
  try { preparation?.register(mesh); }
  catch (error) { mesh.removeFromParent(); mesh.dispose(); geometry.dispose(); material.dispose(); throw error; }
  const patches = [];
  const dither = source.geometry.attributes.instanceDither;
  return {
    mesh, source, record, capacity, patches,
    ready: () => !preparation?.pending?.has(mesh),
    restore() {
      for (const { slot, signed, written, seed } of patches) {
        if (dither.getY(slot) === seed && dither.getX(slot) === written) {
          dither.setX(slot, signed);
          upload(dither, slot * dither.itemSize, 1);
        }
      }
      patches.length = 0;
      mesh.visible = false;
      mesh.count = 0;
    },
    append(slot, progress) {
      if (mesh.count >= capacity || !source.visible || slot >= source.count || progress <= 0) return false;
      const signed = dither.getX(slot);
      if (Math.abs(signed) !== 1) return false;
      const target = mesh.count++;
      for (const [a,b] of fields) {
        b.array.set(a.array.subarray(slot*a.itemSize, (slot+1)*a.itemSize), target*b.itemSize);
      }
      const fade = Math.sign(signed) * (1-progress);
      mesh.geometry.attributes.instanceDither.setX(target, -Math.sign(signed)*progress);
      dither.setX(slot, fade);
      patches.push({ slot, signed, written: dither.getX(slot), seed: dither.getY(slot) });
      upload(dither, slot*dither.itemSize, 1);
      return true;
    },
    publish() {
      if (!mesh.count) return;
      for (const [,attr] of fields) upload(attr, 0, mesh.count * attr.itemSize);
      mesh.matrix.copy(source.matrix);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.visible = true;
    },
    dispose() {
      this.restore();
      preparation?.cancel?.(mesh);
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
