import { admitCompute } from '../../performance/gpu/GpuComputeBudget.js';
import { frameUniform } from '../../../render/FrameUniforms.js';
import { trackInitialComputeDraw, cancelInitialInstanceDraw } from '../../../render/preparation/InitialInstancePreparation.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  atomicAdd,
  atomicStore,
  dot,
  float,
  instanceIndex,
  storage,
  struct,
  uint,
  } from 'three/tsl';
import { markAttributeRangeUpdated, markAttributeSubrangeUpdated } from '../attributeUpload.js';
import { completeIterator } from '../ResumableIterator.js';
import { writeImpostorAttribute } from './ImpostorAttributeUpdates.js';
import {
  IMPOSTOR_BATCH_KEY,
  buildImpostorBatchMaterialData,
  createGpuTreeImpostorMaterial,
  createImpostorCameraUniforms,
} from './TreeImpostorMaterial.js';
import { TreeImpostorCamera } from './TreeImpostorCamera.js';

const WORKGROUP_SIZE = 64;
const DEFAULT_APPEARANCE = Object.freeze([1, 1, 1, 1]);
// View matrix, projection matrix, origin x and z.
const VIEW_STATE_SIZE = 34;

function createGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, -0.5, 0,
    0.5, -0.5, 0,
    -0.5, 0.5, 0,
    -0.5, 0.5, 0,
    0.5, -0.5, 0,
    0.5, 0.5, 0,
  ]), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
    0, 0,
    1, 0,
    0, 1,
    0, 1,
    1, 0,
    1, 1,
  ]), 2));
  return geometry;
}

export class GpuTreeImpostorBatch {
  constructor({ renderer, scene, atlas, capacity, name, ambientEffects = null, initialUploadSlicing = false, getSharedMaterial = null }) {
    if (!renderer.backend?.isWebGPUBackend) {
      throw new Error('GPU impostor culling requires the WebGPU backend.');
    }
    this.renderer = renderer;
    this.scene = scene;
    this.atlas = atlas;
    this.capacity = capacity;
    this.recordCount = 0;
    this.computePending = null;
    this.indirectNeedsReset = false;
    this.cullStale = true;
    this.surfaceCullInvalid = false;
    this.surfaceBounds = null;
    this.viewState = new Float64Array(VIEW_STATE_SIZE);
    this.lastCoordinateSystem = null;
    this.disposed = false;

    const geometry = createGeometry();
    const transformBuffer = new THREE.StorageBufferAttribute(new Float32Array(capacity * 4), 4);
    const parameterBuffer = new THREE.StorageBufferAttribute(new Float32Array(capacity * 4), 4);
    const appearanceBuffer = new THREE.StorageBufferAttribute(new Float32Array(capacity * 4).fill(1), 4);
    const visibleBuffer = new THREE.StorageBufferAttribute(new Uint32Array(capacity), 1);
    const planeBuffer = new THREE.StorageBufferAttribute(new Float32Array(6 * 4), 4);
    const drawBuffer = new THREE.IndirectStorageBufferAttribute(new Uint32Array([6, 0, 0, 0, 0]), 5);
    const transformRead = storage(transformBuffer, 'vec4', capacity).toReadOnly();
    const parameterRead = storage(parameterBuffer, 'vec4', capacity).toReadOnly();
    const appearanceRead = storage(appearanceBuffer, 'vec4', capacity).toReadOnly();
    const visibleWrite = storage(visibleBuffer, 'uint', capacity);
    const visibleRead = storage(visibleBuffer, 'uint', capacity).toReadOnly();
    const planeRead = storage(planeBuffer, 'vec4', 6).toReadOnly();
    const drawStruct = struct({
      vertexCount: 'uint',
      instanceCount: { type: 'uint', atomic: true },
      firstVertex: 'uint',
      firstInstance: 'uint',
      offset: 'uint',
    }, 'VegetationDrawBuffer');
    const drawStorage = storage(drawBuffer, drawStruct, drawBuffer.count);
    const countUniform = frameUniform(0, 'uint');
    const originUniform = frameUniform(new THREE.Vector3());

    const computeReset = Fn(() => {
      drawStorage.element(0).get('vertexCount').assign(uint(6));
      atomicStore(drawStorage.element(0).get('instanceCount'), uint(0));
      drawStorage.element(0).get('firstVertex').assign(uint(0));
      drawStorage.element(0).get('firstInstance').assign(uint(0));
      drawStorage.element(0).get('offset').assign(uint(0));
    })().compute(1).setName(`${name} reset indirect draw`);

    const computeCull = Fn(() => {
      const sourceIndex = uint(instanceIndex).toVar('sourceIndex');
      If(sourceIndex.lessThan(countUniform), () => {
        const transform = transformRead.element(sourceIndex);
        const parameters = parameterRead.element(sourceIndex);
        const renderPosition = transform.xyz.sub(originUniform).toVar('renderPosition');
        const visible = float(1).toVar('visible');
        for (let planeIndex = 0; planeIndex < 6; planeIndex += 1) {
          const plane = planeRead.element(planeIndex);
          If(dot(plane.xyz, renderPosition).add(plane.w).lessThan(parameters.w.negate()), () => {
            visible.assign(0);
          });
        }
        If(visible.greaterThan(0.5), () => {
          const outputIndex = atomicAdd(drawStorage.element(0).get('instanceCount'), uint(1));
          visibleWrite.element(outputIndex).assign(sourceIndex);
        });
      });
    })().compute(capacity, [WORKGROUP_SIZE]).setName(`${name} frustum cull`);

    geometry.setIndirect(drawBuffer);
    const sharedBuilt = getSharedMaterial?.({
      transformBuffer,
      parameterBuffer,
      appearanceBuffer,
      visibleBuffer,
      originValue: originUniform.value,
      instanceIndex,
    }) ?? null;
    const built = sharedBuilt ?? createGpuTreeImpostorMaterial({
      atlas,
      transformRead,
      parameterRead,
      appearanceRead,
      visibleRead,
      instanceIndex: uint(instanceIndex),
      originUniform,
      ambientEffects,
    });
    this.ownsMaterial = !sharedBuilt;
    const cameraUniforms = sharedBuilt ? createImpostorCameraUniforms() : null;
    const mesh = new THREE.Mesh(geometry, built.material);
    mesh.name = name;
    mesh.userData[IMPOSTOR_BATCH_KEY] = buildImpostorBatchMaterialData(atlas, {
      transformBuffer,
      parameterBuffer,
      appearanceBuffer,
      visibleBuffer,
      originValue: originUniform.value,
      ...(cameraUniforms ? { cameraUniforms } : null),
    });
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    scene.add(mesh);

    this.geometry = geometry;
    this.material = built.material;
    this.uniforms = sharedBuilt
      ? { ...cameraUniforms, windStrength: built.uniforms.windStrength }
      : built.uniforms;
    this.mesh = mesh;
    this.transformBuffer = transformBuffer;
    this.parameterBuffer = parameterBuffer;
    this.appearanceBuffer = appearanceBuffer;
    this.visibleBuffer = visibleBuffer;
    this.planeBuffer = planeBuffer;
    this.drawBuffer = drawBuffer;
    this.countUniform = countUniform;
    this.originUniform = originUniform;
    this.computeReset = computeReset;
    this.computeCull = computeCull;
    this.cullPass = [computeReset, computeCull];
    this.initialComputePrepared = false;
    if (initialUploadSlicing && typeof renderer.compute === 'function') {
      mesh.visible = false;
      const storageAttributes = [transformBuffer, parameterBuffer, appearanceBuffer, visibleBuffer, planeBuffer];
      trackInitialComputeDraw(mesh, renderer, {
        storageAttributes,
        allAttributes: [...storageAttributes, drawBuffer],
        isDormant: () => !this.disposed && this.recordCount === 0,
        prepare: () => this.prepareInitialCompute(),
      });
    }
  }

  prepareInitialCompute() {
    if (this.disposed || this.initialComputePrepared || this.recordCount !== 0) return;
    // Both pipelines are prepared with zero live records. Never reset a published draw here.
    this.computeCull.dispatchSize = 1;
    admitCompute(this.renderer, this, 'impostor', this.cullPass.length, true);
    this.renderer.compute(this.cullPass);
    this.initialComputePrepared = true;
    this.indirectNeedsReset = false;
    PerfCounters.inc('treeImpostorInitialComputePrepared');
  }

  setRecords(records) {
    return completeIterator(this.iterateRecordPublication(records));
  }

  *iterateRecordPublication(records, stage = null) {
    const previousCount = this.recordCount;
    const count = Math.min(records.length, this.capacity);
    if (stage && count > 0 && previousCount === 0) stage.replacementDraws.add(this.mesh);
    const transforms = { min: Infinity, max: -1 };
    const parameters = { min: Infinity, max: -1 };
    const appearances = { min: Infinity, max: -1 };
    let boundsChanged = count !== previousCount;
    const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    let validBounds = true;
    for (let index = 0; index < count; index += 1) {
      if (stage && index > 0 && index % 64 === 0) yield;
      const record = records[index];
      const x = Math.fround(record.x), z = Math.fround(record.z), radius = Math.fround(record.radius);
      validBounds &&= Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(radius) && radius >= 0;
      bounds.minX = Math.min(bounds.minX, x - radius);
      bounds.minZ = Math.min(bounds.minZ, z - radius);
      bounds.maxX = Math.max(bounds.maxX, x + radius);
      bounds.maxZ = Math.max(bounds.maxZ, z + radius);
      const offset = index * 4;
      const radiusChanged = this.parameterBuffer.array[offset + 3] !== Math.fround(record.radius);
      const transformChanged = writeImpostorAttribute(this.transformBuffer, index,
        record.x, record.y, record.z, record.scale, transforms, stage);
      boundsChanged ||= transformChanged || radiusChanged;
      writeImpostorAttribute(this.parameterBuffer, index,
        record.yaw, record.fade, record.seed, record.radius, parameters, stage);
      const appearance = record.appearance ?? DEFAULT_APPEARANCE;
      writeImpostorAttribute(this.appearanceBuffer, index,
        appearance[0], appearance[1], appearance[2], appearance[3], appearances, stage);
    }
    const finalize = () => {
      this.recordCount = count;
      this.surfaceBounds = count > 0 && validBounds ? bounds : null;
      this.cullStale ||= boundsChanged;
      this.mesh.visible = count > 0 && !this.surfaceCullInvalid;
      this.countUniform.value = count;
      this.indirectNeedsReset ||= previousCount > 0 && count === 0;
    };
    if (count > 0) {
      for (const [attribute, range] of [[this.transformBuffer, transforms], [this.parameterBuffer, parameters], [this.appearanceBuffer, appearances]]) {
        if (stage) stage.span(attribute, range, 'treeImpostorAttributeBytesUploaded');
        else markAttributeSubrangeUpdated(attribute, range.min, range.max, { counter: 'treeImpostorAttributeBytesUploaded' });
      }
    }
    if (stage) stage.finalizers.push(finalize);
    else finalize();
    return count;
  }

  updatePlanes(camera, cameraView = (this.cameraView ??= new TreeImpostorCamera()).prepare(camera)) {
    this.planeBuffer.array.set(cameraView.gpuPlaneValues);
    markAttributeRangeUpdated(
      this.planeBuffer,
      6,
      { counter: 'treeImpostorAttributeBytesUploaded' },
    );
  }

  /** @returns {boolean} false when the work was dropped and must be submitted again */
  submitComputes(nodes, computeQueue) {
    if (computeQueue) {
      admitCompute(this.renderer, this, 'impostor', Array.isArray(nodes) ? nodes.length : 1, true);
      computeQueue.push(...[nodes].flat());
      return true;
    }
    if (typeof this.renderer.compute === 'function') {
      admitCompute(this.renderer, this, 'impostor', Array.isArray(nodes) ? nodes.length : 1, true);
      this.renderer.compute(nodes);
      return true;
    }
    if (this.computePending) return false;
    admitCompute(this.renderer, this, 'impostor', Array.isArray(nodes) ? nodes.length : 1, true);
    this.computePending = this.renderer.computeAsync(nodes).catch((error) => {
      this.cullStale = true;
      console.error('GPU impostor culling failed.', error);
    }).finally(() => {
      this.computePending = null;
    });
    return true;
  }

  /** The last cull stays valid in the indirect buffer until its inputs move. */
  viewChanged(camera, origin) {
    const state = this.viewState;
    const view = camera.matrixWorldInverse.elements;
    const projection = camera.projectionMatrix.elements;
    let changed = false;
    const write = (index, value) => {
      if (state[index] === value) return;
      state[index] = value;
      changed = true;
    };
    for (let index = 0; index < 16; index += 1) {
      write(index, view[index]);
      write(index + 16, projection[index]);
    }
    write(32, origin.x);
    write(33, origin.z);
    if (this.lastCoordinateSystem !== camera.coordinateSystem) {
      this.lastCoordinateSystem = camera.coordinateSystem;
      changed = true;
    }
    return changed;
  }

  /** The indirect count and visible indices are derived GPU state, never authoritative CPU data. */
  invalidateSurfaceCull() {
    this.surfaceCullInvalid = true;
    this.cullStale = true;
    this.initialComputePrepared = false;
    this.indirectNeedsReset = true;
    this.mesh.visible = false;
  }

  regenerateSurfaceCull(camera, origin, cameraView) {
    if (typeof this.renderer.compute !== 'function' || this.computePending) return false;
    this.viewChanged(camera, origin);
    if (this.recordCount > 0) {
      this.updatePlanes(camera, cameraView);
      this.computeCull.dispatchSize = this.recordCount;
    }
    const nodes = this.recordCount > 0 ? this.cullPass : this.computeReset;
    if (!this.submitComputes(nodes, null)) return false;
    this.surfaceCullInvalid = false;
    this.indirectNeedsReset = false;
    this.cullStale = false;
    this.mesh.visible = this.recordCount > 0;
    PerfCounters.inc('locationSurface.impostorRegenerations');
    return true;
  }

  /** @param {?Array} [computeQueue] collects the passes for one shared `renderer.compute` */
  update(camera, origin, timestamp = 0, computeQueue = null, cameraView = null) {
    if (this.disposed) return null;
    cameraView ??= (this.cameraView ??= new TreeImpostorCamera()).prepare(camera, timestamp);
    cameraView.applyUniforms(this.uniforms);
    this.originUniform.value.set(origin.x, 0, origin.z);
    if (this.surfaceCullInvalid) {
      this.regenerateSurfaceCull(camera, origin, cameraView);
      return this.recordCount === 0 ? 0 : null;
    }
    if (this.recordCount === 0) {
      if (this.indirectNeedsReset) {
        this.indirectNeedsReset = !this.submitComputes(this.computeReset, computeQueue);
      }
      return 0;
    }

    if (!this.viewChanged(camera, origin) && !this.cullStale) return null;
    this.updatePlanes(camera, cameraView);
    // One array shares a command encoder; two calls would cost one encoder each.
    this.computeCull.dispatchSize = this.recordCount;
    this.cullStale = !this.submitComputes(this.cullPass, computeQueue);
    return null;
  }

  dispose() {
    if (this.disposed) return;
    cancelInitialInstanceDraw(this.mesh);
    this.disposed = true;
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    if (this.ownsMaterial) this.material.dispose();
    for (const resource of [
      this.transformBuffer,
      this.parameterBuffer,
      this.appearanceBuffer,
      this.visibleBuffer,
      this.planeBuffer,
      this.drawBuffer,
    ]) {
      resource.dispose?.();
    }
  }
}
