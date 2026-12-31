import { DoubleSide, FrontSide, Frustum, Matrix4, Plane, Sphere, Vector3 } from 'three/webgpu';
import { frame } from '../../../../config/FrameArchitecture.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';

const limits = frame.street;
const identity = new Matrix4();
const point = new Vector3(), matrix = new Matrix4(), target = new Sphere();

/** Convex shadow volume behind a single actual face, relative to the eye. */
export class StreetCone {
  wall = new Plane();
  edges = [new Plane(), new Plane(), new Plane()];
  corners = [new Vector3(), new Vector3(), new Vector3()];

  set(face, transform, eye, forward, near, side) {
    for (let i = 0; i < 3; i++) {
      const p = this.corners[i].fromArray(face, i * 3).applyMatrix4(transform).sub(eye);
      if (!(p.dot(forward) > near + limits.margin)) return false;
    }
    const [a, b, c] = this.corners;
    this.wall.setFromCoplanarPoints(a, b, c);
    if (this.wall.constant < 0) {
      if (side !== DoubleSide) return false;
      this.wall.negate();
    } else if (side !== FrontSide && side !== DoubleSide) return false;
    if (!(this.wall.constant > limits.margin)) return false;
    for (let i = 0; i < 3; i++) {
      const plane = this.edges[i];
      plane.normal.crossVectors(this.corners[i], this.corners[(i + 1) % 3]).normalize();
      if (plane.normal.dot(this.corners[(i + 2) % 3]) < 0) plane.negate();
    }
    return true;
  }

  hides(center, radius) {
    const margin = radius + limits.margin;
    return this.wall.distanceToPoint(center) < -margin && this.edges[0].normal.dot(center) > margin
      && this.edges[1].normal.dot(center) > margin && this.edges[2].normal.dot(center) > margin;
  }
}

// Bind the shorter list only during the exact main-camera draw. Shadow cameras and reflections keep all rows.
function bindList(mesh, guard) {
  const before = mesh.onBeforeRender, after = mesh.onAfterRender;
  const state = { filtered: [], original: null, epoch: -1 };
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (state.original) { geometry.indirectOffset = state.original; state.original = null; }
    before.call(this, renderer, scene, camera, geometry, material, group);
    if (!this.matrixWorld.equals(identity) || state.epoch !== guard.epoch || camera !== guard.camera || scene.overrideMaterial || renderer.clippingPlanes?.length
        || material !== this.material || !guard.pose.equals(camera.matrixWorld) || !guard.projection.equals(camera.projectionMatrix)) return;
    PerfCounters.inc('streetRemovedOffsets', geometry.indirectOffset.length - state.filtered.length);
    state.original = geometry.indirectOffset;
    geometry.indirectOffset = state.filtered;
  };
  mesh.onAfterRender = function (renderer, scene, camera, geometry, material, group) {
    if (state.original) { geometry.indirectOffset = state.original; state.original = null; }
    after.call(this, renderer, scene, camera, geometry, material, group);
  };
  return state;
}

export class StreetOcclusion {
  constructor(now = () => performance.now()) {
    this.now = now;
  }

  scratch = [];
  epoch = 0;
  pose = new Matrix4();
  projection = new Matrix4();
  frustum = new Frustum();
  eye = new Vector3();
  forward = new Vector3();
  lists = new WeakMap();
  cones = Array.from({ length: limits.maxBlockers }, () => new StreetCone());

  update(groups, camera) {
    this.epoch++;
    if (!camera?.isPerspectiveCamera || camera.isArrayCamera || !groups.size || camera.view?.enabled) return;
    const start = this.now(), deadline = start + limits.budgetMs;
    const collectionEnd = start + limits.budgetMs * limits.collectionShare;
    this.camera = camera;
    this.pose.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
    this.frustum.setFromProjectionMatrix(matrix.multiplyMatrices(this.projection, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    this.eye.setFromMatrixPosition(this.pose);
    this.forward.setFromMatrixColumn(this.pose, 2).negate().normalize();
    this.count = 0;
    let skipped = 0, examined = 0;
    for (const group of groups.values()) {
      if (this.now() >= collectionEnd || this.count === this.cones.length) break;
      if (!group.hasStreetFaces || !group.castShadow || !group.mesh?.visible || !camera.layers.test(group.mesh.layers)) continue;
      this.collect(group, collectionEnd);
    }
    for (const group of groups.values()) {
      const mesh = group.mesh;
      if (this.now() >= deadline) break;
      if (!mesh?.visible || !mesh.matrixWorld.equals(identity) || mesh.material.positionNode || mesh.material.displacementMap) continue;
      let state = this.lists.get(mesh);
      const offsets = mesh.geometry.indirectOffset, kept = state?.filtered ?? this.scratch;
      kept.length = 0;
      for (let i = 0; i < offsets.length; i++) {
        const offset = offsets[i], slot = group.members[offset / (4 * group.stride)];
        if ((i & 7) === 0 && this.now() >= deadline) break;
        examined++;
        if (!this.hidden(mesh, slot, deadline)) kept.push(offset);
        if (i === offsets.length - 1 && kept.length < offsets.length) {
          skipped += offsets.length - kept.length;
          if (frame.streetProbe) break;
          if (!state) {
            state = bindList(mesh, this);
            this.lists.set(mesh, state);
            this.scratch = state.filtered;
            state.filtered = kept;
          }
          state.epoch = this.epoch;
        }
      }
    }
    PerfCounters.inc('streetVisibleBlockers', this.count);
    PerfCounters.inc('streetCandidateDraws', examined);
    PerfCounters.inc('streetRejectedDraws', skipped);
    PerfCounters.inc('streetCullCpuMs', this.now() - start);
  }

  collect(group, deadline) {
    const mesh = group.mesh, material = mesh.material;
    if (!mesh.matrixWorld.equals(identity) || !material.visible || !material.colorWrite || material.clippingPlanes?.length || material.wireframe || !material.depthWrite
        || material.transparent || material.maskNode || material.positionNode || material.displacementMap) return;
    const fade = mesh.geometry.attributes.instanceDither;
    if (!fade) return;
    for (const slot of group.members) {
      const faces = slot.mesh?.userData?.streetFaces;
      if (!faces?.length || !(slot.count > 0) || slot.placedIn !== mesh) continue;
      for (let i = 0; i < slot.count; i++) {
        if (this.now() >= deadline) return;
        const row = slot.placement.instanceStart + i;
        if (fade.getX(row) !== 1) continue;
        mesh.getMatrixAt(row, matrix);
        point.setFromMatrixPosition(matrix).sub(this.eye);
        if (point.lengthSq() > limits.maxDistance ** 2 || point.dot(this.forward) <= 0) continue;
        for (const face of faces) {
          if (this.cones[this.count].set(face, matrix, this.eye, this.forward, this.camera.near, material.side)) this.count++;
          if (this.count === this.cones.length) return;
        }
      }
    }
  }

  hidden(mesh, slot, deadline) {
    const bounds = slot?.mesh?.geometry.boundingSphere;
    if (!bounds || bounds.isEmpty() || !(slot.count > 0) || slot.placedIn !== mesh) return false;
    for (let i = 0; i < slot.count; i++) {
      if (i && (i & 15) === 0 && this.now() >= deadline) return false;
      mesh.getMatrixAt(slot.placement.instanceStart + i, matrix);
      target.copy(bounds).applyMatrix4(matrix);
      if (!this.frustum.intersectsSphere(target)) continue;
      target.center.sub(this.eye);
      let hidden = false;
      for (let j = 0; j < this.count; j++) {
        if (this.cones[j].hides(target.center, target.radius)) { hidden = true; break; }
      }
      if (!hidden) return false;
    }
    return true;
  }
}
