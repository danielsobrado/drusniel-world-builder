import { GpuStreetRows } from './GpuStreetRows.js';
import { BackSide, DoubleSide, Matrix4, Vector3 } from 'three/webgpu';
import { frame } from '../../../../config/FrameArchitecture.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { StreetCoverage } from './StreetCoverage.js';

const limits = frame.street;
/** Least share of the view a wall must fill to be worth a place among the blockers, in steradians. */
const MIN_VIEW = 0.004;
const identity = new Matrix4(), matrix = new Matrix4();
const centre = new Vector3(), across = new Vector3(), up = new Vector3(), corner = new Vector3();

/** How much of the view from `eye` a face fills, roughly; 0 from behind. */
function viewOf(face, transform, eye, side) {
  const last = face.length - 3;
  corner.fromArray(face, 0);
  // A triangle by two of its sides, a quad by its diagonals: both give twice the area.
  const quad = last === 9;
  across.fromArray(face, quad ? 6 : 3).sub(corner);
  up.fromArray(face, last).sub(quad ? centre.fromArray(face, 3) : corner);
  centre.fromArray(face, quad ? 6 : 3).add(corner).multiplyScalar(0.5).applyMatrix4(transform).sub(eye);
  const twiceArea = across.cross(up).length();
  let facing = -across.transformDirection(transform).dot(centre) * twiceArea;
  if (side === DoubleSide) facing = Math.abs(facing);
  else if (side === BackSide) facing = -facing;
  return facing > 0 ? facing / 2 / centre.length() ** 3 : 0;
}

/**
 * Lets the exact main-camera draw use the shorter list, or leave the mesh out when nothing of it is in view.
 * Shadow cameras and reflections have layers of their own and keep every row.
 */
function bindList(mesh, guard) {
  const before = mesh.onBeforeRender, after = mesh.onAfterRender, { layers } = mesh;
  const state = { filtered: [], original: null, epoch: -1 };
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (state.original) { geometry.indirectOffset = state.original; state.original = null; }
    before.call(this, renderer, scene, camera, geometry, material, group);
    if (state.epoch !== guard.epoch || !guard.matches(camera) || material !== this.material
        || scene.overrideMaterial || renderer.clippingPlanes?.length || !this.matrixWorld.equals(identity)) return;
    state.original = geometry.indirectOffset;
    geometry.indirectOffset = state.filtered;
  };
  mesh.onAfterRender = function (renderer, scene, camera, geometry, material, group) {
    if (state.original) { geometry.indirectOffset = state.original; state.original = null; }
    after.call(this, renderer, scene, camera, geometry, material, group);
  };
  // three asks this before it queues a mesh: a draw of nothing would still refresh its whole material.
  layers.test = function (asked) {
    if (state.epoch === guard.epoch && state.filtered.length === 0 && asked === guard.camera.layers && guard.matches(guard.camera)) return false;
    return Object.getPrototypeOf(this).test.call(this, asked);
  };
  return state;
}

/**
 * Leaves out of the main view the houses of the draw groups that are off the screen or behind solid walls, one by
 * one: a design with some of its houses in view is drawn as runs of visible rows, from spare indirect records behind
 * the group's own (`SettlementDrawGroup`). The result holds for one camera pose and one update.
 */
export class StreetOcclusion {
  constructor(now = () => performance.now(), renderer = null) {
    if (renderer && frame.gpuTownRows && !frame.streetProbe) this.gpu = new GpuStreetRows(renderer, this.coverage);
    this.now = now;
  }

  epoch = 0;
  camera = null;
  pose = new Matrix4();
  projection = new Matrix4();
  eye = new Vector3();
  coverage = new StreetCoverage();
  lists = new WeakMap();
  /** Walls found this update, best first after sorting; the objects are used again. */
  walls = [];
  found = 0;
  kept = [];

  matches(camera) {
    return camera === this.camera && this.pose.equals(camera.matrixWorld) && this.projection.equals(camera.projectionMatrix);
  }

  update(groups, camera, clipped = false) {
    this.epoch++;
    if (clipped || !camera?.isPerspectiveCamera || camera.isArrayCamera || !groups.size || camera.view?.enabled) return;
    const start = this.now(), deadline = start + limits.budgetMs;
    this.camera = camera;
    this.pose.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
    this.eye.setFromMatrixPosition(this.pose);
    this.coverage.begin(camera);
    this.coverage.raster = this.gpu?.beginGrid() ?? null;
    let blockers;
    try { blockers = this.raise(groups, start + limits.budgetMs * limits.collectionShare); }
    finally { this.coverage.raster = null; }
    if (this.gpu?.update(groups, this.coverage,
      mesh => mesh?.visible && mesh.matrixWorld.equals(identity) && !mesh.material.positionNode && !mesh.material.displacementMap,
      (mesh, offsets) => {
        let state = this.lists.get(mesh);
        if (!state) this.lists.set(mesh, state = bindList(mesh, this));
        state.filtered = offsets;
        state.epoch = this.epoch;
      })) {
      PerfCounters.inc('streetVisibleBlockers', blockers);
      PerfCounters.inc('streetCullCpuMs', this.now() - start);
      return;
    }
    const seen = { draws: 0, rejected: 0, houses: 0, groups: 0 };
    for (const group of groups.values()) {
      if (this.now() >= deadline) break;
      this.filter(group, deadline, seen);
    }
    PerfCounters.inc('streetVisibleBlockers', blockers);
    PerfCounters.inc('streetCandidateDraws', seen.draws);
    PerfCounters.inc('streetRejectedDraws', seen.rejected);
    PerfCounters.inc('streetHiddenInstances', seen.houses);
    PerfCounters.inc('streetSkippedGroups', seen.groups);
    PerfCounters.inc('streetCullCpuMs', this.now() - start);
  }

  /** Puts the walls that fill most of the view into the coverage. Returns how many cover something. */
  raise(groups, deadline) {
    this.found = 0;
    for (const group of groups.values()) {
      if (this.now() >= deadline) break;
      if (group.hasStreetFaces && group.castShadow && group.mesh?.visible) this.collect(group, deadline);
    }
    const walls = this.walls.slice(0, this.found).sort((left, right) => right.view - left.view);
    let blockers = 0;
    for (let i = 0; i < walls.length && i < limits.maxBlockers; i++) {
      const { face, mesh, row } = walls[i];
      mesh.getMatrixAt(row, matrix);
      if (this.coverage.add(face, matrix, mesh.material.side)) blockers++;
    }
    for (const wall of walls) { wall.face = null; wall.mesh = null; }
    return blockers;
  }

  collect(group, deadline) {
    const mesh = group.mesh, material = mesh.material;
    if (!mesh.matrixWorld.equals(identity) || !material.visible || !material.colorWrite || material.clippingPlanes?.length || material.wireframe || !material.depthWrite
        || material.transparent || material.positionNode || material.displacementMap) return;
    // The fade gives every one of these materials a mask and an alpha test; the pool gave faces to solid ones alone.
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
        if (centre.setFromMatrixPosition(matrix).distanceToSquared(this.eye) > limits.maxDistance ** 2) continue;
        const box = slot.mesh.geometry.boundingBox;
        if (box && this.coverage.hides(box, matrix)) continue;
        for (const face of faces) {
          const view = viewOf(face, matrix, this.eye, material.side);
          if (view < MIN_VIEW) continue;
          Object.assign(this.walls[this.found] ??= {}, { face, mesh, row, view });
          this.found++;
        }
      }
    }
  }

  filter(group, deadline, seen) {
    const { mesh, members, stride } = group;
    if (!mesh?.visible || !mesh.matrixWorld.equals(identity) || mesh.material.positionNode || mesh.material.displacementMap) return;
    const { indirect, indirectOffset: offsets } = mesh.geometry, { kept } = this;
    const first = mesh.userData.memberSlots * stride;
    const runs = { args: indirect?.array, at: first > 0 ? first : Infinity, changed: false };
    let hidden = 0, i = 0;
    kept.length = 0;
    for (; i < offsets.length && !((i & 3) === 0 && this.now() >= deadline); i++) {
      const before = kept.length, gone = this.split(mesh, members[offsets[i] / (4 * stride)], offsets[i], stride, runs, deadline);
      hidden += gone;
      if (kept.length === before) seen.rejected++;
    }
    seen.draws += i;
    // Out of time: the rest is drawn whole.
    for (; i < offsets.length; i++) kept.push(offsets[i]);
    if (runs.changed) indirect.needsUpdate = true;
    if (!hidden) return;
    seen.houses += hidden;
    if (!kept.length) seen.groups++;
    if (frame.streetProbe) return;
    let state = this.lists.get(mesh);
    if (!state) this.lists.set(mesh, state = bindList(mesh, this));
    this.kept = state.filtered;
    state.filtered = kept;
    state.epoch = this.epoch;
  }

  /** Adds to `kept` what draws the visible rows of one member. Returns how many rows it leaves out. */
  split(mesh, slot, offset, stride, runs, deadline) {
    const { kept } = this, box = slot?.mesh?.geometry.boundingBox;
    if (!box || box.isEmpty() || !(slot.count > 0) || slot.placedIn !== mesh) { kept.push(offset); return 0; }
    const { args } = runs, base = slot.placement.instanceStart, drawn = kept.length, record = runs.at;
    if (args?.[offset / 4] * slot.count < limits.minRunTriangles * 3) { kept.push(offset); return 0; }
    // Rows out of view between two in view are drawn along where they save less than another command costs.
    const bridge = limits.minRunTriangles * 3 / (args?.[offset / 4] || 1);
    let from = -1, end = 0, shown = 0;
    const close = () => {
      if (!(runs.at + stride <= args?.length)) return false;
      this.write(args, runs, offset / 4, stride, end - from, base + from);
      kept.push(runs.at * 4);
      runs.at += stride;
      shown += end - from;
      return true;
    };
    for (let i = 0; i < slot.count; i++) {
      if ((i & 7) === 7 && this.now() >= deadline) { from = -2; break; }
      mesh.getMatrixAt(base + i, matrix);
      if (this.coverage.hides(box, matrix)) continue;
      if (from < 0) from = i;
      else if (i - end > 0 && i - end >= bridge) {
        if (!close()) { from = -2; break; }
        from = i;
      }
      end = i + 1;
    }
    if (from === -1) return slot.count;
    const whole = from === 0 && end === slot.count && kept.length === drawn;
    if (!whole && from >= 0 && close()) return slot.count - shown;
    // All of it in view, or no records or time left for its runs: the member's own record.
    kept.length = drawn;
    kept.push(offset);
    runs.at = record;
    return 0;
  }

  /** The member's own record, for `count` rows from `first`. */
  write(args, runs, source, stride, count, first) {
    for (let i = 0; i < stride; i++) {
      const value = i === 1 ? count : i === stride - 1 ? first : args[source + i];
      if (args[runs.at + i] !== value) { args[runs.at + i] = value; runs.changed = true; }
    }
  }
}
