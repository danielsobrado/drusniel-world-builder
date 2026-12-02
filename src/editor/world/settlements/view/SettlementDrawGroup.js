import * as THREE from 'three/webgpu';
import { stagedDrawPublication } from '../../../../render/preparation/StagedDrawPublication.js';

/** A member drawn through its group is kept off every camera on this layer. */
export const GROUPED_LAYER = 31;
/**
 * Indirect arguments per member. Indexed: indexCount, instanceCount, firstIndex,
 * baseVertex, firstInstance. Workshop meshes are plain triangle lists:
 * vertexCount, instanceCount, firstVertex, firstInstance.
 */
const INDEXED_ARGS = 5, LIST_ARGS = 4;
const IDENTITY_TRANSLATION = 12;
const sphere = new THREE.Sphere();
const EMPTY = new Uint32Array(INDEXED_ARGS);

/** Power-of-two capacity with 1.5x headroom; shrinks on rebuild when demand drops below 25%. */
function sizeCapacity(needed, current) {
  let target = 64;
  while (target < needed * 1.5) target *= 2;
  if (current > target && needed * 4 >= current) return current;
  return target;
}

function vertexAttributes(geometry) {
  return Object.entries(geometry.attributes).filter(([, attribute]) => !attribute.isInstancedBufferAttribute);
}

function instanceAttributes(mesh) {
  return [['instanceMatrix', mesh.instanceMatrix], ...Object.entries(mesh.geometry.attributes)
    .filter(([, attribute]) => attribute.isInstancedBufferAttribute)];
}

function markRange(attribute, start, count) {
  if (count <= 0) return;
  attribute.addUpdateRange(start * attribute.itemSize, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

/**
 * Every pooled settlement mesh of one material, drawn as one mesh.
 *
 * Each member keeps its own instanced mesh, which selection and publication
 * write exactly as before. The group mirrors them: their geometry appended to
 * one vertex buffer, their instance rows copied to their own range of one
 * instance buffer, and one indirect draw per member, all in a single draw
 * call. three refreshes a node material in full on every draw (~0.025 ms), and
 * a town drew each of its variants' four to seven materials separately.
 *
 * Indirect draws with a non-zero first instance need WebGPU's
 * `indirect-first-instance`; the owner checks it (SettlementDrawGroups).
 */
export class SettlementDrawGroup {
  /** `material`: the instance material every member draws with; its owner disposes it. */
  constructor({ parent, renderer, material, castShadow, receiveShadow, indexed, getPreparation = () => null }) {
    Object.assign(this, { parent, renderer, material, castShadow, receiveShadow, indexed, getPreparation });
    this.stride = indexed ? INDEXED_ARGS : LIST_ARGS;
    this.members = [];
    this.mesh = null;
    this.building = null;
    this.vertexUsed = 0;
    this.indexUsed = 0;
    this.instanceUsed = 0;
    this.dead = 0;
    this.deadInstances = 0;
    this.boundsDirty = true;
  }

  /** Room for `member` in the live mesh; false when it needs a rebuild. */
  fits(member) {
    const mesh = this.mesh;
    if (!mesh || this.building) return false;
    const geometry = mesh.geometry;
    return this.vertexUsed + member.geometry.attributes.position.count <= geometry.attributes.position.count
      && (!this.indexed || this.indexUsed + member.geometry.index.count <= geometry.index.count)
      && this.instanceUsed + member.instanceMatrix.count <= mesh.instanceMatrix.count
      && this.members.length < geometry.indirect.count;
  }

  /** Appends `member`: drawn by the group from the next frame, or once a rebuild compiles. */
  admit(member, camera, scene) {
    const slot = { mesh: member, placedIn: null, placement: null, claimed: false, versions: null, matrix: null, count: -1, copied: -1, alive: true };
    if (this.fits(member)) {
      slot.placement = this.placeInto(slot, this.mesh, this);
      slot.placedIn = this.mesh;
      this.members.push(slot);
      this.claim(slot);
    } else {
      this.members.push(slot);
      this.rebuild(camera, scene);
    }
  }

  /** Copies a member's vertices and indices into `mesh` at the next free range in `usage`. */
  placeInto(slot, mesh, usage) {
    const { geometry } = slot.mesh;
    const target = mesh.geometry;
    const vertexStart = usage.vertexUsed;
    const indexStart = usage.indexUsed;
    const instanceStart = usage.instanceUsed;
    const capacity = slot.mesh.instanceMatrix.count;
    // What one draw covers: its indices, or for a triangle list its vertices.
    const drawCount = this.indexed ? geometry.index.count : geometry.attributes.position.count;
    for (const [name, attribute] of vertexAttributes(geometry)) {
      const into = target.attributes[name];
      into.array.set(attribute.array, vertexStart * attribute.itemSize);
      markRange(into, vertexStart, attribute.count);
    }
    if (this.indexed) {
      target.index.array.set(geometry.index.array, indexStart);
      markRange(target.index, indexStart, drawCount);
      usage.indexUsed += drawCount;
    }
    usage.vertexUsed += geometry.attributes.position.count;
    usage.instanceUsed += capacity;
    return { vertexStart, indexStart, instanceStart, capacity, drawCount };
  }

  claim(slot) {
    slot.claimed = true;
    slot.mesh.layers.set(GROUPED_LAYER);
  }

  /** A mesh sized for every live member and more, compiled before it replaces the live one. */
  rebuild(camera, scene) {
    if (this.building) { this.building.stale = true; return; }
    const live = this.members.filter(slot => slot.alive);
    const first = live[0]?.mesh;
    if (!first) return;
    const vertices = live.reduce((sum, slot) => sum + slot.mesh.geometry.attributes.position.count, 0);
    const instances = live.reduce((sum, slot) => sum + slot.mesh.instanceMatrix.count, 0);
    const vertexCapacity = sizeCapacity(vertices, this.mesh ? this.mesh.geometry.attributes.position.count : 0);
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of vertexAttributes(first.geometry)) {
      const Type = attribute.array.constructor;
      geometry.setAttribute(name, new THREE.BufferAttribute(new Type(vertexCapacity * attribute.itemSize), attribute.itemSize, attribute.normalized));
    }
    if (this.indexed) {
      const indices = live.reduce((sum, slot) => sum + slot.mesh.geometry.index.count, 0);
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(sizeCapacity(indices, this.mesh?.geometry.index.count ?? 0)), 1));
    }
    const instanceCapacity = sizeCapacity(instances, this.mesh?.instanceMatrix.count ?? 0);
    for (const [name, attribute] of instanceAttributes(first)) {
      if (name === 'instanceMatrix') continue;
      geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(instanceCapacity * attribute.itemSize), attribute.itemSize));
    }
    const slots = sizeCapacity(live.length + 1, this.mesh?.geometry.indirect.count ?? 0);
    geometry.setIndirect(new THREE.IndirectStorageBufferAttribute(new Uint32Array(slots * this.stride), this.stride), []);
    const mesh = new THREE.InstancedMesh(geometry, this.material, instanceCapacity);
    mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
    Object.assign(mesh, { count: instanceCapacity, castShadow: this.castShadow, receiveShadow: this.receiveShadow, matrixAutoUpdate: false,
      name: `settlement-group-${this.material.userData?.workshopSlot ?? 'part'}` });
    mesh.userData.skipWarmup = true;
    const staged = { mesh, stale: false, vertexUsed: 0, indexUsed: 0, instanceUsed: 0, placements: new Map(), job: null };
    for (const slot of live) staged.placements.set(slot, this.placeInto(slot, mesh, staged));
    this.building = staged;
    this.compile(mesh, camera, scene);
  }

  /**
   * Readies a built mesh off the frame. A rebuild re-uploads the whole merged
   * geometry, which in one frame cost up to 83 ms (2026-12-02), so the
   * draw-preparation queue uploads it in slices while the old mesh, and members
   * admitted since, still draw (`advance`). Without the queue it compiles async.
   */
  compile(mesh, camera, scene) {
    const preparation = this.getPreparation();
    if (preparation?.settings.enabled) {
      this.building.job = stagedDrawPublication(this.parent, [mesh], preparation);
      this.advance(camera, scene);
      return;
    }
    const done = () => this.finish(mesh, camera, scene);
    mesh.visible = false;
    this.parent.add(mesh);
    if (!camera || !scene || typeof this.renderer?.compileAsync !== 'function') { done(); return; }
    mesh.visible = true;
    let compiling;
    try { compiling = this.renderer.compileAsync(mesh, camera, scene); } catch { compiling = null; } finally { mesh.visible = false; }
    Promise.resolve(compiling).then(done, done);
  }

  /** Steps a staged rebuild; the mesh replaces the live one once prepared. */
  advance(camera, scene) {
    const building = this.building;
    if (!building?.job || !building.job.next().done) return;
    this.parent.add(building.mesh);
    this.finish(building.mesh, camera, scene);
  }

  finish(mesh, camera, scene) {
    const building = this.building;
    if (building?.mesh !== mesh) return;
    const stale = building.stale;
    const previous = this.mesh;
    this.building = null;
    this.mesh = mesh;
    this.vertexUsed = building.vertexUsed;
    this.indexUsed = building.indexUsed;
    this.instanceUsed = building.instanceUsed;
    this.dead = 0;
    this.deadInstances = 0;
    mesh.visible = true;
    if (previous) {
      previous.removeFromParent();
      previous.geometry.dispose();
      previous.dispose();
    }
    for (const [slot, placement] of building.placements) {
      if (!slot.alive) {
        this.dead += placement.drawCount;
        this.deadInstances += placement.capacity;
      }
    }
    this.members = this.members.filter(slot => slot.alive);
    // Members admitted while this mesh compiled are not in it: they wait for the next rebuild.
    for (const slot of this.members) {
      const placement = building.placements.get(slot) ?? null;
      slot.placement = placement;
      slot.placedIn = placement ? mesh : null;
      slot.versions = null;
      slot.copied = -1;
      if (placement) this.claim(slot);
    }
    this.boundsDirty = true;
    if (stale && this.members.length > 0) this.rebuild(camera, scene);
  }

  /** Mirrors every claimed member's instance rows and counts. Returns whether the group is empty. */
  sync(root, camera, scene) {
    for (const slot of this.members) {
      if (slot.alive && slot.mesh.parent !== root) {
        slot.alive = false;
        this.dead += slot.placement?.drawCount ?? 0;
        this.deadInstances += slot.placement?.capacity ?? 0;
        slot.mesh = null;
        slot.matrix = null;
        slot.versions = null;
      }
    }
    if (!this.members.some(slot => slot.alive)) { this.dispose(); return true; }
    const used = this.indexed ? this.indexUsed : this.vertexUsed;
    if (!this.building && (this.dead > used / 2 || this.deadInstances > this.instanceUsed / 2)) this.rebuild(camera, scene);
    this.advance(camera, scene);
    const mesh = this.mesh;
    if (!mesh) return false;
    const args = mesh.geometry.indirect.array;
    let argsChanged = false;
    this.members.forEach((slot, index) => {
      const offset = index * this.stride;
      // Admitted during a rebuild, past this mesh's draws: the next rebuild sizes for it.
      if (offset + this.stride > args.length) return;
      const placement = slot.placedIn === mesh ? slot.placement : null;
      const placed = placement !== null;
      const count = placed && slot.alive && slot.claimed && slot.mesh.visible ? slot.mesh.count : 0;
      if (count > 0) this.copyInstances(slot, mesh);
      const row = !placed ? EMPTY.subarray(0, this.stride) : this.indexed
        ? [placement.drawCount, count, placement.indexStart, placement.vertexStart, placement.instanceStart]
        : [placement.drawCount, count, placement.vertexStart, placement.instanceStart];
      if (row.some((value, at) => args[offset + at] !== value)) {
        args.set(row, offset);
        argsChanged = true;
      }
      if (slot.count !== count) { slot.count = count; this.boundsDirty = true; }
    });
    if (argsChanged) mesh.geometry.indirect.needsUpdate = true;
    // One encoded draw per member slot this mesh holds, none for its spare capacity.
    const draws = Math.min(this.members.length, mesh.geometry.indirect.count);
    if (mesh.geometry.indirectOffset.length !== draws) {
      mesh.geometry.indirectOffset = Array.from({ length: draws }, (_, index) => index * this.stride * 4);
    }
    if (this.boundsDirty) this.updateBounds(mesh);
    return false;
  }

  copyInstances(slot, mesh) {
    const member = slot.mesh;
    const { instanceStart } = slot.placement;
    const attributes = instanceAttributes(member);
    const versions = attributes.map(([, attribute]) => attribute.version);
    const groupRevision = member.userData?.groupRevision ?? 0;
    const moved = !slot.matrix || !slot.matrix.equals(member.matrix);
    if (!moved && slot.versions && slot.groupRevision === groupRevision
        && versions.every((version, index) => version === slot.versions[index]) && slot.copied === member.count) return;
    const count = member.count;
    for (const [name, attribute] of attributes) {
      const into = name === 'instanceMatrix' ? mesh.instanceMatrix : mesh.geometry.attributes[name];
      const size = attribute.itemSize;
      into.array.set(attribute.array.subarray(0, count * size), instanceStart * size);
      if (name === 'instanceMatrix') this.transform(into.array, instanceStart, count, member.matrix);
      markRange(into, instanceStart, count);
      // The member is never drawn, so nothing else consumes the ranges its writers marked.
      attribute.clearUpdateRanges();
    }
    slot.versions = versions;
    slot.groupRevision = groupRevision;
    slot.copied = count;
    (slot.matrix ??= new THREE.Matrix4()).copy(member.matrix);
    this.boundsDirty = true;
  }

  /** Members sit at their anchor (InstanceAnchor); the group sits at the root's origin. */
  transform(array, start, count, matrix) {
    const e = matrix.elements;
    const translationOnly = e[0] === 1 && e[5] === 1 && e[10] === 1 && e[1] === 0 && e[2] === 0 && e[4] === 0
      && e[6] === 0 && e[8] === 0 && e[9] === 0;
    if (translationOnly) {
      for (let index = start; index < start + count; index += 1) {
        const offset = index * 16 + IDENTITY_TRANSLATION;
        array[offset] += e[12]; array[offset + 1] += e[13]; array[offset + 2] += e[14];
      }
      return;
    }
    const instance = new THREE.Matrix4();
    for (let index = start; index < start + count; index += 1) {
      instance.fromArray(array, index * 16).premultiply(matrix).toArray(array, index * 16);
    }
  }

  updateBounds(mesh) {
    const bounds = (mesh.boundingSphere ??= new THREE.Sphere()).makeEmpty();
    for (const slot of this.members) {
      if (!(slot.count > 0) || !slot.mesh) continue;
      if (!slot.mesh.boundingSphere) slot.mesh.computeBoundingSphere();
      if (slot.mesh.boundingSphere.isEmpty()) continue;
      bounds.union(sphere.copy(slot.mesh.boundingSphere).applyMatrix4(slot.mesh.matrix));
    }
    mesh.visible = !bounds.isEmpty();
    this.boundsDirty = false;
  }

  dispose() {
    this.building?.job?.return();
    this.building?.placements?.clear();
    for (const mesh of [this.mesh, this.building?.mesh]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.mesh = null;
    this.building = null;
    this.members = [];
  }
}
