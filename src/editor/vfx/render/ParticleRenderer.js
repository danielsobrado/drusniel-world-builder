import * as THREE from 'three';
import { createParticleBufferWriter, PARTICLE_STREAMS } from '../particles/ParticleBufferWriter.js';
import { createParticleMaterial } from './ParticleMaterial.js';
import { createParticleUploadTracker } from './ParticleUploadTracker.js';
import { updateParticleCamera } from './ParticleCameraState.js';
import { estimateParticleScreenCoverage } from './ParticleScreenCoverage.js';
import { particleUploadBytes, recordParticleWork } from '../../performance/qa/ParticleWorkTelemetry.js';

const RENDER_ORDER = 4500;

/**
 * Owns the instanced quad mesh that draws the simulator's particles and
 * keeps the shared camera uniforms current.
 */
export function createParticleRenderer({ scene, atlas, lighting, capacity, telemetry = false, coverageTelemetry = false, sharedLighting = false, conditionalNoise = false, conditionalAtlas = false, conditionalLighting = false, dirtyUploads = false, conditionalOrientation = false }) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  const writer = createParticleBufferWriter(capacity, telemetry);
  const attributes = PARTICLE_STREAMS.map((name) => {
    const attribute = new THREE.InstancedBufferAttribute(writer.streams[name], 4);
    // r187 forces uploads for DynamicDrawUsage even without a new version.
    attribute.setUsage(dirtyUploads ? THREE.StreamDrawUsage : THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  });
  const uploads = dirtyUploads ? createParticleUploadTracker(attributes) : null;
  geometry.instanceCount = 0;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

  const material = createParticleMaterial({ atlas, lighting, sharedLighting, conditionalNoise, conditionalAtlas, conditionalLighting, conditionalOrientation });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'vfx-particles';
  mesh.frustumCulled = false;
  mesh.renderOrder = RENDER_ORDER;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  mesh.userData.skipWarmup = true;
  scene.add(mesh);

  const forward = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  const coverageMatrix = coverageTelemetry ? new THREE.Matrix4() : null;

  return {
    mesh,
    /** Writes this frame's particles; returns the instance count drawn. */
    update(simulator, camera) {
      updateParticleCamera(camera, lighting, cameraPosition, forward);
      const written = writer.write(simulator, cameraPosition, forward);
      geometry.instanceCount = written;
      mesh.visible = written > 0;
      const fullBytes = particleUploadBytes(written, attributes.length);
      const uploadStarted = telemetry && uploads ? performance.now() : 0;
      let offeredBytes = fullBytes;
      if (uploads) {
        offeredBytes = uploads.publish(written);
      } else if (written > 0) {
        for (const attribute of attributes) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, written * 4);
          attribute.needsUpdate = true;
        }
      }
      if (telemetry) recordParticleWork('vfx', {
        updates: 1, offeredInstances: written, logicalUploadBytes: fullBytes,
        offeredUploadBytes: offeredBytes, dirtyUploadCpuMs: uploads ? performance.now() - uploadStarted : 0,
      });
      if (coverageMatrix) {
        const started = performance.now();
        coverageMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        const coverage = estimateParticleScreenCoverage(writer.streams, written, coverageMatrix);
        recordParticleWork('vfx', { ...coverage, coverageCpuMs: performance.now() - started });
      }
      return written;
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}
