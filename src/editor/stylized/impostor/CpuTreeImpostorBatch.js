import * as THREE from 'three/webgpu';
import { markAttributeSubrangeUpdated } from '../attributeUpload.js';
import { writeImpostorAttribute } from './ImpostorAttributeUpdates.js';
import {
  IMPOSTOR_BATCH_KEY,
  buildImpostorBatchMaterialData,
  createCpuTreeImpostorMaterial,
  createImpostorCameraUniforms,
} from './TreeImpostorMaterial.js';
import { TreeImpostorCamera } from './TreeImpostorCamera.js';

const DEFAULT_APPEARANCE = Object.freeze([1, 1, 1, 1]);

function createGeometry(capacity) {
  const positions = new Float32Array([
    -0.5, -0.5, 0,
    0.5, -0.5, 0,
    -0.5, 0.5, 0,
    -0.5, 0.5, 0,
    0.5, -0.5, 0,
    0.5, 0.5, 0,
  ]);
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    0, 1,
    0, 1,
    1, 0,
    1, 1,
  ]);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute(
    'instanceTransform',
    new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4),
  );
  geometry.setAttribute(
    'instanceImpostorParams',
    new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4),
  );
  geometry.setAttribute(
    'instanceImpostorAppearance',
    new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4).fill(1), 4),
  );
  geometry.instanceCount = 0;
  return geometry;
}

export class CpuTreeImpostorBatch {
  constructor({ scene, atlas, capacity, name, ambientEffects = null, sharedMaterial = null }) {
    this.atlas = atlas;
    this.capacity = capacity;
    this.records = [];
    this.geometry = createGeometry(capacity);
    const built = sharedMaterial ?? createCpuTreeImpostorMaterial(atlas, ambientEffects);
    this.ownsMaterial = !sharedMaterial;
    this.material = built.material;
    const cameraUniforms = sharedMaterial ? createImpostorCameraUniforms() : null;
    this.uniforms = sharedMaterial
      ? { ...cameraUniforms, windStrength: built.uniforms.windStrength }
      : built.uniforms;
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.name = name;
    mesh.userData[IMPOSTOR_BATCH_KEY] = buildImpostorBatchMaterialData(atlas, cameraUniforms ? { cameraUniforms } : null);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.mesh = mesh;
    scene.add(this.mesh);
    this.scene = scene;
    this.lastProjectionView = new THREE.Matrix4();
    this.lastOriginX = Number.NaN;
    this.lastOriginZ = Number.NaN;
    this.lastCoordinateSystem = null;
    this.recordsDirty = true;
    this.sphere = new THREE.Sphere();
    this.lastCullRecordCount = 0;
    this.lastCullReused = false;
  }

  setRecords(records) {
    this.records = records.slice(0, this.capacity);
    this.recordsDirty = true;
    return this.records.length;
  }

  update(camera, origin, timestamp = 0, cameraView = null) {
    this.lastCullRecordCount = 0;
    this.lastCullReused = false;
    cameraView ??= (this.cameraView ??= new TreeImpostorCamera()).prepare(camera, timestamp);
    cameraView.applyUniforms(this.uniforms);
    const projectionView = cameraView.projectionView;
    if (!this.recordsDirty && projectionView.equals(this.lastProjectionView)
        && origin.x === this.lastOriginX && origin.z === this.lastOriginZ
        && camera.coordinateSystem === this.lastCoordinateSystem) {
      this.lastCullReused = true;
      this.mesh.visible = this.geometry.instanceCount > 0;
      return this.geometry.instanceCount;
    }
    this.lastProjectionView.copy(projectionView);
    this.lastOriginX = origin.x;
    this.lastOriginZ = origin.z;
    this.lastCoordinateSystem = camera.coordinateSystem;
    this.recordsDirty = false;
    const frustum = cameraView.cpuFrustum;
    const transforms = this.geometry.getAttribute('instanceTransform');
    const parameters = this.geometry.getAttribute('instanceImpostorParams');
    const appearances = this.geometry.getAttribute('instanceImpostorAppearance');
    const transformRange = { min: Infinity, max: -1 };
    const parameterRange = { min: Infinity, max: -1 };
    const appearanceRange = { min: Infinity, max: -1 };
    let count = 0;
    this.lastCullRecordCount = this.records.length;

    for (const record of this.records) {
      this.sphere.center.set(
        record.x - origin.x,
        record.y,
        record.z - origin.z,
      );
      this.sphere.radius = record.radius;
      if (!frustum.intersectsSphere(this.sphere)) continue;
      writeImpostorAttribute(transforms, count,
        record.x - origin.x, record.y, record.z - origin.z, record.scale, transformRange);
      writeImpostorAttribute(parameters, count,
        record.yaw, record.fade, record.seed, record.radius, parameterRange);
      const appearance = record.appearance ?? DEFAULT_APPEARANCE;
      writeImpostorAttribute(appearances, count,
        appearance[0], appearance[1], appearance[2], appearance[3], appearanceRange);
      count += 1;
    }

    this.geometry.instanceCount = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      markAttributeSubrangeUpdated(transforms, transformRange.min, transformRange.max,
        { counter: 'treeImpostorAttributeBytesUploaded' });
      markAttributeSubrangeUpdated(parameters, parameterRange.min, parameterRange.max,
        { counter: 'treeImpostorAttributeBytesUploaded' });
      markAttributeSubrangeUpdated(appearances, appearanceRange.min, appearanceRange.max,
        { counter: 'treeImpostorAttributeBytesUploaded' });
    }
    return count;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    if (this.ownsMaterial) this.material.dispose();
    this.records.length = 0;
  }
}
