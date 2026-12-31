import { frame } from '../../../../config/FrameArchitecture.js';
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
/** Most vertices, or indices, a rebuilt buffer leaves spare (12 MB of the widest layout): a city's spare room was 370 MB when it was a share. */
const MAX_SPARE = 2 ** 18;

/** Power-of-two capacity with 1.5x headroom; shrinks on rebuild when demand drops below 25%. */
function sizeCapacity(needed, current) {
  let target = 64;
  while (target < needed * 1.5) target *= 2;
  if (current > target && needed * 4 >= current) return current;
  return target;
}

/** Room for what a group holds and half as much again, up to `MAX_SPARE`. Growing copies on the card, so it need not be rare. */
const withSpare = used => used + Math.min(Math.ceil(used / 2), MAX_SPARE);

export function vertexAttributes(geometry) {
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
 * write exactly as before. The group mirrors their instance rows into ranges of
 * one instance buffer, and takes their geometry over: a member's vertices move
 * into the group's buffers, on the card alone (GpuOnlyAttributes), and the member
 * lets its own go once the group draws it. One indirect draw per member, all in a
 * single draw call. three refreshes a node material in full on every draw (~0.025 ms), and
 * a town drew each of its variants' four to seven materials separately.
 *
 * Indirect draws with a non-zero first instance need WebGPU's
 * `indirect-first-instance`; the owner checks it (SettlementDrawGroups).
 */
export class SettlementDrawGroup {
  /** `material`: the instance material every member draws with; its owner disposes it. */
  constructor({ parent, renderer, material, castShadow, receiveShadow, indexed, vertexStore, getPreparation = () => null }) {
    Object.assign(this, { parent, renderer, material, castShadow, receiveShadow, indexed, vertexStore, getPreparation });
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
      && this.members.length < mesh.userData.memberSlots;
  }

  /** Appends `member`: drawn by the group from the next frame, or once a rebuild compiles. */
  admit(member, camera, scene) {
    if (member.userData?.streetFaces?.length) this.hasStreetFaces = true;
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
    this.vertexStore.fill(this.geometryRanges(slot).map(({ name, from, fromStart, count }) => ({ from, fromStart, count,
      into: name === 'index' ? target.index : target.attributes[name],
      intoStart: name === 'index' ? indexStart : vertexStart })));
    if (this.indexed) usage.indexUsed += drawCount;
    usage.vertexUsed += geometry.attributes.position.count;
    usage.instanceUsed += capacity;
    return { vertexStart, indexStart, instanceStart, capacity, drawCount };
  }

  /** Where a member's vertices and indices are now: in the live mesh once claimed, its own attributes before. */
  geometryRanges(slot) {
    const { geometry } = slot.mesh;
    const held = slot.claimed ? this.mesh.geometry : null;
    const ranges = vertexAttributes(geometry).map(([name, attribute]) => ({ name, count: attribute.count,
      from: held ? held.attributes[name] : attribute, fromStart: held ? slot.placement.vertexStart : 0 }));
    if (this.indexed) ranges.push({ name: 'index', count: geometry.index.count,
      from: held ? held.index : geometry.index, fromStart: held ? slot.placement.indexStart : 0 });
    return ranges;
  }

  /** From here the group draws the member, and holds the only copy of its geometry. */
  claim(slot) {
    if (slot.claimed) return;
    const { geometry, layers } = slot.mesh;
    slot.claimed = true;
    layers.set(GROUPED_LAYER);
    // Its instances are bounded by it for as long as it lives (InstanceBoundsUpdate).
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    // StreetOcclusion tests houses by it, once the vertices are on the card alone.
    if (frame.streetCull && !geometry.boundingBox) geometry.computeBoundingBox();
    for (const [, attribute] of vertexAttributes(geometry)) this.vertexStore.release(attribute);
    if (this.indexed) this.vertexStore.release(geometry.index);
  }

  /** Gives `replacement`, a larger mesh made from claimed `member`, geometry of its own again. False if `member` still has its own. */
  returnGeometry(member, replacement) {
    const slot = this.members.find(({ mesh, claimed }) => mesh === member && claimed);
    if (!slot) return false;
    const { attributes, index } = replacement.geometry;
    this.vertexStore.fill(this.geometryRanges(slot).map(({ name, from, fromStart, count }) => {
      const into = name === 'index' ? index : attributes[name];
      // The group widened its index.
      into.array = new from.array.constructor(0);
      this.vertexStore.allocate(replacement.geometry, name, count);
      return { from, fromStart, into, intoStart: 0, count };
    }));
    return true;
  }

  /** A mesh sized for every live member and more, compiled before it replaces the live one. */
  rebuild(camera, scene) {
    if (this.building) { this.building.stale = true; return; }
    const live = this.members.filter(slot => slot.alive);
    const first = live[0]?.mesh;
    if (!first) return;
    const vertices = live.reduce((sum, slot) => sum + slot.mesh.geometry.attributes.position.count, 0);
    const instances = live.reduce((sum, slot) => sum + slot.mesh.instanceMatrix.count, 0);
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of vertexAttributes(first.geometry)) {
      const Type = attribute.array.constructor;
      geometry.setAttribute(name, new THREE.BufferAttribute(new Type(0), attribute.itemSize, attribute.normalized));
      this.vertexStore.allocate(geometry, name, withSpare(vertices));
    }
    if (this.indexed) {
      const indices = live.reduce((sum, slot) => sum + slot.mesh.geometry.index.count, 0);
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(0), 1));
      this.vertexStore.allocate(geometry, 'index', withSpare(indices));
    }
    const instanceCapacity = sizeCapacity(instances, this.mesh?.instanceMatrix.count ?? 0);
    for (const [name, attribute] of instanceAttributes(first)) {
      if (name === 'instanceMatrix') continue;
      geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(instanceCapacity * attribute.itemSize), attribute.itemSize));
    }
    const slots = sizeCapacity(live.length + 1, this.mesh?.userData.memberSlots ?? 0);
    // Behind the members' own records, as many spare ones for the runs of rows StreetOcclusion leaves in view.
    const records = frame.streetCull ? slots * 2 : slots;
    geometry.setIndirect(new THREE.IndirectStorageBufferAttribute(new Uint32Array(records * this.stride), this.stride), []);
    const mesh = new THREE.InstancedMesh(geometry, this.material, instanceCapacity);
    mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
    Object.assign(mesh, { count: instanceCapacity, castShadow: this.castShadow, receiveShadow: this.receiveShadow, matrixAutoUpdate: false,
      name: `settlement-group-${this.material.userData?.workshopSlot ?? 'part'}` });
    mesh.userData.skipWarmup = true;
    mesh.userData.memberSlots = slots;
    // three culls by the mesh's sphere, which its members set (`updateBounds`), and sorts by the geometry's.
    // Without them it would measure vertices that are not in memory.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    geometry.boundingSphere = mesh.boundingSphere.clone();
    const staged = { mesh, stale: false, vertexUsed: 0, indexUsed: 0, instanceUsed: 0, placements: new Map(), job: null };
    for (const slot of live) staged.placements.set(slot, this.placeInto(slot, mesh, staged));
    this.building = staged;
    this.compile(mesh, camera, scene);
  }

  /**
   * Readies a built mesh off the frame: the draw-preparation queue builds its shaders
   * while the old mesh, and members admitted since, still draw (`advance`). Without the
   * queue it compiles async.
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
        slot.streams = null;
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
    const drawn = frame.reuseDraws ? (this.scratchOffsets ??= []) : [];
    drawn.length = 0;
    let argsChanged = false;
    this.members.forEach((slot, index) => {
      const offset = index * this.stride;
      // Admitted during a rebuild, past this mesh's draws: the next rebuild sizes for it.
      if (index >= mesh.userData.memberSlots) return;
      const placement = slot.placedIn === mesh ? slot.placement : null;
      const placed = placement !== null;
      const count = placed && slot.alive && slot.claimed && slot.mesh.visible ? slot.mesh.count : 0;
      if (count > 0) {
        this.copyInstances(slot, mesh);
        drawn.push(offset * 4);
      }
      const size = placement?.drawCount ?? 0;
      const start = (this.indexed ? placement?.indexStart : placement?.vertexStart) ?? 0;
      const base = placement?.instanceStart ?? 0;
      const vertex = placement?.vertexStart ?? 0;
      if (args[offset] !== size || args[offset + 1] !== count || args[offset + 2] !== start
          || (this.indexed && args[offset + 3] !== vertex) || args[offset + this.stride - 1] !== base) {
        args[offset] = size;
        args[offset + 1] = count;
        args[offset + 2] = start;
        if (this.indexed) args[offset + 3] = vertex;
        args[offset + this.stride - 1] = base;
        argsChanged = true;
      }
      if (slot.count !== count) { slot.count = count; this.boundsDirty = true; }
    });
    if (argsChanged) mesh.geometry.indirect.needsUpdate = true;
    // Members in view only: an indirect draw of nothing still costs the browser its encoding and checking, in every pass.
    const offsets = mesh.geometry.indirectOffset;
    if (offsets.length !== drawn.length || drawn.some((offset, index) => offset !== offsets[index])) {
      mesh.geometry.indirectOffset = drawn;
      if (frame.reuseDraws) this.scratchOffsets = offsets;
    }
    if (this.boundsDirty) this.updateBounds(mesh);
    return false;
  }

  copyInstances(slot, mesh) {
    const member = slot.mesh;
    const { instanceStart } = slot.placement;
    const attributes = frame.reuseDraws ? (slot.streams ??= instanceAttributes(member)) : instanceAttributes(member);
    const groupRevision = member.userData?.groupRevision ?? 0;
    const moved = !slot.matrix || !slot.matrix.equals(member.matrix);
    const count = member.count;
    const reset = !slot.versions || slot.groupRevision !== groupRevision || slot.copied !== count;
    let copied = false;
    for (let i = 0; i < attributes.length; i++) {
      const [name, original] = attributes[i];
      const matrix = name === 'instanceMatrix';
      const attribute = matrix ? member.instanceMatrix : member.geometry.attributes[name];
      const replaced = attribute !== original;
      if (replaced) attributes[i][1] = attribute;
      const changed = reset || replaced || slot.versions[i] !== attribute.version;
      if (!changed && !(matrix && moved)) continue;
      const into = matrix ? mesh.instanceMatrix : mesh.geometry.attributes[name];
      const size = attribute.itemSize;
      let first = 0, end = count;
      if (frame.reuseDraws && !reset && !replaced && !moved && attribute.updateRanges?.length) {
        first = count;
        end = 0;
        for (const range of attribute.updateRanges) {
          first = Math.min(first, Math.floor(range.start / size));
          end = Math.max(end, Math.ceil((range.start + range.count) / size));
        }
        if (end <= first || end > count) { first = 0; end = count; }
      }
      into.array.set(attribute.array.subarray(first * size, end * size), (instanceStart + first) * size);
      if (matrix) this.transform(into.array, instanceStart + first, end - first, member.matrix);
      markRange(into, instanceStart + first, end - first);
      attribute.clearUpdateRanges();
      (slot.versions ??= [])[i] = attribute.version;
      copied = true;
    }
    if (!copied) return;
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
