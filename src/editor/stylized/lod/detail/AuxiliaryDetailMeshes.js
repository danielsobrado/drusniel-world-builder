import { Group, InstancedMesh, StorageInstancedBufferAttribute } from 'three/webgpu';
import { InstanceAnchor } from '../InstanceAnchor.js';
import { InstancePublicationPlan } from '../InstancePublicationPlan.js';
import { iterateInstanceWrites } from '../StylizedLodRuntime.js';
import { disposeSharedInstanceGeometry, sharedInstanceGeometry } from './sharedInstanceGeometry.js';

/** Captures come at least twice a second; past this the rows are left stale until one returns. */
const WANTED_MS = 10000;

/**
 * Every resident plant, for cameras other than the player's: a reflection looks where the
 * main selection does not. Built only once a capture asks, and refreshed in slices.
 * Vertex buffers are the main meshes' own; only the rows are extra.
 */
export class AuxiliaryDetailMeshes {
  constructor(view) {
    this.view = view;
    this.meshes = [];
    this.anchor = new InstanceAnchor();
    this.root = new Group();
    this.root.name = `${view.layerName}-auxiliary`;
    this.root.visible = false;
    this.published = null;
    this.job = null;
    this.wantedAt = -Infinity;
  }

  get ready() { return this.published !== null; }

  request(now = performance.now()) { this.wantedAt = now; }

  /** The sync the resident `rows` still need, or null while nothing looks at them. */
  pending(rows, now = performance.now()) {
    if (now - this.wantedAt > WANTED_MS) { this.cancel(); return null; }
    if (this.job?.rows === rows) return this.job.steps;
    this.cancel();
    if (this.published === rows) return null;
    this.job = { rows, steps: this.sync(rows) };
    return this.job.steps;
  }

  createParts(prototype, capacity) {
    const webgl = this.view.terrainView.renderer?.backend?.isWebGLBackend;
    return this.view.meshes[prototype].map(source => {
      const mesh = new InstancedMesh(sharedInstanceGeometry(source.geometry, capacity), source.material, capacity);
      if (!webgl) mesh.instanceMatrix = new StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
      mesh.count = 0;
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = source.receiveShadow;
      mesh.layers.mask = source.layers.mask;
      mesh.name = `${source.name}-auxiliary`;
      return mesh;
    });
  }

  *sync(rows) {
    const plan = new InstancePublicationPlan();
    const grown = new Map();
    let committed = false;
    try {
      const next = [];
      for (const [prototype, resident] of rows.entries()) {
        const current = this.meshes[prototype];
        const capacity = current?.[0]?.instanceMatrix.count ?? 0;
        if (resident.length <= capacity) { next.push(current ?? []); continue; }
        const parts = this.createParts(prototype, 2 ** Math.ceil(Math.log2(resident.length)));
        grown.set(prototype, parts);
        next.push(parts);
        yield;
      }
      const anchor = this.anchor.proposed(this.view.terrainView.floatingOrigin.getState());
      yield* iterateInstanceWrites(next, rows, anchor, null, plan);
      plan.commit();
      for (const [prototype, parts] of grown) {
        this.disposeParts(this.meshes[prototype]);
        this.root.add(...parts);
      }
      this.meshes = next;
      this.anchor.x = anchor.x;
      this.anchor.z = anchor.z;
      this.published = rows;
      committed = true;
      if (!this.root.parent) this.view.root.add(this.root);
    } finally {
      if (!committed) {
        plan.discard();
        for (const parts of grown.values()) this.disposeParts(parts);
      }
      this.job = null;
    }
  }

  /** The main meshes of `prototype` are being replaced, and their vertex buffers with them. */
  drop(prototype) {
    this.cancel();
    this.disposeParts(this.meshes[prototype]);
    if (this.meshes[prototype]) this.meshes[prototype] = [];
    this.published = null;
  }

  /** Draws each prototype's rows with one level, through the draw range: no indirect draw is needed. */
  setLevels(levelOf) {
    for (const [prototype, parts] of this.meshes.entries()) {
      if (!parts[0]?.count) continue;
      const level = levelOf(prototype);
      for (const { geometry } of parts) {
        const range = geometry.userData.detailLevels?.[level];
        if (range) geometry.setDrawRange(range.start, range.count);
      }
    }
  }

  /** Shows these in place of the main meshes while `operation` renders. */
  draw(operation) {
    const { view } = this;
    // The rows keep their own anchor: the two sets rebase at different times.
    this.root.position.set(this.anchor.x - view.instanceAnchor.x, 0, this.anchor.z - view.instanceAnchor.z);
    const hidden = view.meshes.flat().filter(mesh => mesh.visible);
    for (const mesh of hidden) mesh.visible = false;
    this.root.visible = true;
    try { return operation(); } finally {
      this.root.visible = false;
      for (const mesh of hidden) mesh.visible = true;
    }
  }

  cancel() {
    const job = this.job;
    this.job = null;
    job?.steps.return();
  }

  disposeParts(parts) {
    for (const mesh of parts ?? []) {
      mesh.removeFromParent();
      disposeSharedInstanceGeometry(mesh.geometry);
      mesh.dispose();
    }
  }

  /** Before the main meshes go: the vertex buffers are theirs. */
  dispose() {
    this.cancel();
    for (const parts of this.meshes) this.disposeParts(parts);
    this.meshes = [];
    this.published = null;
    this.root.removeFromParent();
  }
}
