import { Group } from 'three/webgpu';
import { SettlementDrawGroup } from './SettlementDrawGroup.js';

function layoutKey(mesh) {
  const describe = ([name, attribute]) => `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}:${Boolean(attribute.isInstancedBufferAttribute)}`;
  return Object.entries(mesh.geometry.attributes).map(describe).sort().join(',');
}

function supportsFirstInstance(renderer) {
  try {
    return renderer.hasFeature('indirect-first-instance') === true;
  } catch {
    return false;
  }
}

/**
 * Merges the pooled settlement meshes that share a material into one draw
 * each (SettlementDrawGroup). Members are registered as the pool builds them
 * and join their group once published, so a town draws its variants' meshes
 * on their own until then, and never shows a gap.
 *
 * Needs WebGPU's `indirect-first-instance`; without it nothing is grouped and
 * every mesh draws itself, as before.
 */
export class SettlementDrawGroups {
  constructor({ root, renderer, enabled = true, getPreparation = () => null }) {
    this.root = root;
    this.getPreparation = getPreparation;
    this.renderer = renderer;
    this.wanted = enabled;
    /** Settled on the first update: the renderer may not be initialised when the view is built. */
    this.enabled = null;
    this.container = new Group();
    this.container.name = 'settlement-draw-groups';
    this.groups = new Map();
    /** Registered, waiting to be published: mesh → group key and source. */
    this.waiting = new Map();
  }

  /** Register a pooled mesh; it groups with those drawn with the same instance material. */
  add(mesh) {
    if (this.enabled === false || !this.wanted) return;
    const key = `${mesh.material.uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${Boolean(mesh.geometry.index)}|${layoutKey(mesh)}`;
    this.waiting.set(mesh, key);
    mesh.addEventListener('dispose', () => this.waiting.delete(mesh));
  }

  /** Once a frame, after the rows are placed: admit published meshes and mirror every member. */
  update(camera, scene) {
    if (this.enabled === null) {
      this.enabled = this.wanted && this.renderer?.backend?.isWebGPUBackend === true && supportsFirstInstance(this.renderer);
      if (this.enabled) this.root.add(this.container);
      else this.waiting.clear();
    }
    if (!this.enabled) return;
    for (const [mesh, key] of this.waiting) {
      if (mesh.parent !== this.root || !mesh.visible) continue;
      this.waiting.delete(mesh);
      let group = this.groups.get(key);
      if (!group) {
        group = new SettlementDrawGroup({ parent: this.container, renderer: this.renderer, material: mesh.material,
          castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow, indexed: Boolean(mesh.geometry.index),
          getPreparation: this.getPreparation });
        this.groups.set(key, group);
      }
      group.admit(mesh, camera, scene);
    }
    for (const [key, group] of this.groups) if (group.sync(this.root, camera, scene)) this.groups.delete(key);
  }

  /** Meshes drawn this frame by the groups: their draw calls, and the members they stand for. */
  stats() {
    let draws = 0, members = 0;
    for (const group of this.groups.values()) {
      if (!group.mesh?.visible) continue;
      draws += 1;
      members += group.members.filter(slot => slot.count > 0).length;
    }
    return { groups: this.groups.size, draws, members };
  }

  clear() {
    for (const group of this.groups.values()) group.dispose();
    this.groups.clear();
    this.waiting.clear();
  }

  dispose() {
    this.clear();
    this.container.removeFromParent();
  }
}
