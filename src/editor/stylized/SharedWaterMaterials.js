import { instrumentMaterialBinding } from '../performance/qa/MaterialBindingTelemetry.js';
import { pruneRegionalMaterials } from '../performance/RegionalMaterialCache.js';
import { DoubleSide, MeshBasicMaterial } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { ALL_WATER_FEATURES } from './WaterFeatureProfile.js';
import { createStylizedWaterMaterial } from './StylizedWaterMaterial.js';
import { bilinearLoad, perObjectTexture } from '../materials/TerrainSlotBindings.js';

export const WATER_SLOT_OPTIONS = 'waterSlotOptions';

/** One graph for each water variant, with exact per-slot inputs at draw time. */
export class SharedWaterMaterials {
  /** @param {?OceanFftBinding} oceanFft the view's shared FFT slope binding (PR I); null when off */
  constructor(reflections = null, oceanFft = null) {
    this.reflections = reflections;
    this.oceanFft = oceanFft;
    this.materials = new Map();
    this.idle = new Map();
    this.placeholder = new MeshBasicMaterial();
    this.bindings = null;
    this.disposed = false;
  }

  get(options, enableRefraction, features = ALL_WATER_FEATURES) {
    const key = `${features}:${Number(enableRefraction)}`;
    if (this.materials.has(key)) return this.materials.get(key);
    if (!this.bindings) {
      const read = object => object?.userData?.[WATER_SLOT_OPTIONS] ?? options;
      const bindings = { ...options };
      for (const name of ['waterSurfaceOrigin', 'chunkCenter', 'time', 'rippleOrigin', 'patternOrigin', 'oceanFftOrigin', 'oceanRefinementWeight']) {
        const value = options[name]?.value;
        if (value === undefined) continue;
        bindings[name] = uniform(value.clone?.() ?? value)
          .onObjectUpdate(instrumentMaterialBinding('water.uniform', ({ object }) => read(object)[name].value));
      }
      bindings.seaPhaseOrigin = options.seaPhaseOrigin?.map((node, index) => uniform(node.value)
        .onObjectUpdate(instrumentMaterialBinding('water.uniform', ({ object }) => read(object).seaPhaseOrigin[index].value)));
      bindings.oceanSwellOrigin = options.oceanSwellOrigin?.map((node, index) => uniform(node.value.clone())
        .onObjectUpdate(instrumentMaterialBinding('water.uniform', ({ object }) => read(object).oceanSwellOrigin[index].value)));
      bindings.surfacePatterns = options.surfacePatterns.perObject(instrumentMaterialBinding('water.pattern', object => read(object).surfacePatterns));
      bindings.sampleTexture = (name, template, uv) => perObjectTexture(template, uv, object => read(object)[name], undefined, 'water.texture');
      bindings.loadTexture = (name, template, uv) => bilinearLoad(template, uv, object => read(object)[name], null, 'water.texture');
      this.bindings = bindings;
    }
    const material = createStylizedWaterMaterial({ ...this.bindings, enableRefraction, features, reflections: this.reflections, oceanFft: this.oceanFft });
    material.side = DoubleSide;
    this.materials.set(key, material);
    material.userData.waterFeatureProfile = features;
    return material;
  }

  retireIdle(slots, now, idleMs, limit) {
    const active = new Set();
    for (const slot of slots) {
      for (const material of [slot.material, slot.refractiveMaterial, slot.mesh.material]) if (material) active.add(material);
      const pending = slot.terrainView.drawPreparation?.stagedMaterials?.get(slot.mesh);
      if (pending) active.add(pending);
    }
    return pruneRegionalMaterials(this.materials, this.idle, active, now, idleMs, limit);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    this.placeholder.dispose();
  }
}
