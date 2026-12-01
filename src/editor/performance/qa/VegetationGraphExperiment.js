const MODES = Object.freeze({
  baseline: [],
  'no-wrap': ['foliageWrapDiffuseNode'],
  'no-rim': ['foliageRimGlowNode'],
  'no-wrap-rim': ['foliageWrapDiffuseNode', 'foliageRimGlowNode'],
});

export function validateVegetationGraphMode(mode = 'baseline') {
  if (typeof mode !== 'string' || !Object.hasOwn(MODES, mode)) throw new Error('Unknown vegetation graph mode.');
  return mode;
}

export class VegetationGraphExperiment {
  constructor() {
    this.mode = 'baseline';
    this.materials = new Map();
    this.generation = 0;
  }

  restoreMaterial(material, entry) {
    material.removeEventListener('dispose', entry.onDispose);
    if (!entry.disposed) {
      for (const [key, value] of entry.nodes) {
        if (material[key] === null) material[key] = value;
      }
      material.needsUpdate = true;
    }
    this.materials.delete(material);
    this.generation++;
  }

  restore() {
    for (const [material, entry] of this.materials) this.restoreMaterial(material, entry);
    this.mode = 'baseline';
  }

  setMode(scene, mode = 'baseline') {
    validateVegetationGraphMode(mode);
    if (mode !== this.mode) {
      this.restore();
      this.mode = mode;
      this.generation++;
    }
    this.sync(scene);
    return this.state();
  }

  sync(scene) {
    if (this.mode === 'baseline') return;
    const keys = MODES[this.mode], current = new Set();
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!material?.isNodeMaterial || !material.foliageTransmissionNode) continue;
        current.add(material);
        const tracked = this.materials.get(material);
        if (tracked) {
          if (tracked.nodes.some(([key]) => material[key] !== null)) {
            this.restoreMaterial(material, tracked);
            this.generation++;
          } else continue;
        }
        const nodes = keys.filter(key => material[key] != null).map(key => [key, material[key]]);
        if (!nodes.length) continue;
        const entry = { nodes, disposed: false };
        entry.onDispose = () => {
          entry.disposed = true;
          // Three materials can be reused after dispose; restore nodes without requesting a new pipeline.
          for (const [key, value] of entry.nodes) {
            if (material[key] === null) material[key] = value;
          }
          material.removeEventListener('dispose', entry.onDispose);
          this.materials.delete(material);
          this.generation++;
        };
        material.addEventListener('dispose', entry.onDispose);
        this.materials.set(material, entry);
        for (const [key] of nodes) material[key] = null;
        material.needsUpdate = true;
        this.generation++;
      }
    });
    for (const [material, entry] of this.materials) {
      if (!current.has(material)) this.restoreMaterial(material, entry);
    }
  }

  state() { return { mode: this.mode, generation: this.generation, affectedMaterials: this.materials.size }; }
}
