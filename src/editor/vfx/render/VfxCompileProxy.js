import * as THREE from 'three';
import { PARTICLE_STREAMS } from '../particles/ParticleBufferWriter.js';

function compactParticleGeometry(source) {
  const names = Object.keys(source.attributes);
  if (!source.isInstancedBufferGeometry || source.groups.length || Object.keys(source.morphAttributes).length
      || names.length !== PARTICLE_STREAMS.length + 2 || !source.index
      || !source.attributes.position || !source.attributes.uv
      || !PARTICLE_STREAMS.every(name => {
        const a = source.attributes[name];
        return a?.isInstancedBufferAttribute && a.array instanceof Float32Array
          && a.itemSize === 4 && a.count > 0 && a.meshPerAttribute === 1;
      })) return null;
  const geometry = new THREE.InstancedBufferGeometry();
  try {
    geometry.setIndex(source.index.clone());
    geometry.setAttribute('position', source.attributes.position.clone());
    geometry.setAttribute('uv', source.attributes.uv.clone());
    for (const name of PARTICLE_STREAMS) {
      const a = source.attributes[name];
      const compact = new THREE.InstancedBufferAttribute(a.array.slice(0, a.itemSize), a.itemSize, a.normalized, a.meshPerAttribute);
      compact.name = a.name;
      compact.gpuType = a.gpuType;
      compact.setUsage(a.usage);
      geometry.setAttribute(name, compact);
    }
    return geometry;
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}

/** Private geometry with the live vertex layout, never shared mutable attributes. */
export function createVfxCompileProxy(mesh, compact = false) {
  const geometry = (compact && compactParticleGeometry(mesh.geometry)) || mesh.geometry.clone();
  try {
    if (geometry.isInstancedBufferGeometry) geometry.instanceCount = 1;
    geometry.setDrawRange(0, Infinity);
    const proxy = new THREE.Mesh(geometry, mesh.material);
    proxy.frustumCulled = false;
    proxy.name = mesh.name;
    return proxy;
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}
