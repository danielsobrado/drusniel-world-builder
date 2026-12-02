import * as THREE from 'three/webgpu';
import { vegetationVisualTime } from '../VegetationVisualClock.js';

/** Shared by all tree impostor batches drawing from one camera in one pass. */
export class TreeImpostorCamera {
  prepare(camera, timestamp = 0) {
    camera.updateMatrixWorld();
    this.camera = camera;
    const elements = camera.matrixWorld.elements;
    this.right ??= new THREE.Vector3();
    this.up ??= new THREE.Vector3();
    this.right.set(elements[0], elements[1], elements[2]).normalize();
    this.up.set(elements[4], elements[5], elements[6]).normalize();
    this.sphericalBlend = THREE.MathUtils.smoothstep(Math.abs(elements[9]), 0.35, 0.82);
    this.time = vegetationVisualTime(timestamp / 1000);
    this.projectionReady = false;
    this.cpuReady = false;
    this.gpuReady = false;
    return this;
  }

  applyUniforms(uniforms) {
    uniforms.cameraRight.value.copy(this.right);
    uniforms.cameraUp.value.copy(this.up);
    uniforms.sphericalBlend.value = this.sphericalBlend;
    uniforms.time.value = this.time;
  }

  get projectionView() {
    if (!this.projectionReady) {
      this.projected ??= new THREE.Matrix4();
      this.projected.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this.projectionReady = true;
    }
    return this.projected;
  }

  get cpuFrustum() {
    if (!this.cpuReady) {
      this.frustum ??= new THREE.Frustum();
      this.frustum.setFromProjectionMatrix(this.projectionView, this.camera.coordinateSystem);
      this.cpuReady = true;
    }
    return this.frustum;
  }

  get gpuPlaneValues() {
    if (this.gpuReady) return this.planes;
    // Keep the GPU cull's existing projection convention.
    this.gpuFrustum ??= new THREE.Frustum();
    const frustum = this.gpuFrustum.setFromProjectionMatrix(this.projectionView);
    const values = this.planes ??= new Float32Array(6 * 4);
    for (let index = 0; index < 6; index += 1) {
      const { normal, constant } = frustum.planes[index];
      const offset = index * 4;
      normal.toArray(values, offset);
      values[offset + 3] = constant;
    }
    this.gpuReady = true;
    return values;
  }
}
