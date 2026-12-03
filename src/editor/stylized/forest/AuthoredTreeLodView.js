import { StylizedTreeView } from '../StylizedTreeView.js';
import { createInstancedRenderers, createLazyInstancedRenderers, disposeInstancedRenderers } from '../lod/StylizedLodRuntime.js';
import { tagCrownBand } from './treeCrownShape.js';

function disposeParts(parts) {
  for (const part of parts) {
    part.geometry.dispose();
    part.material.dispose();
  }
}

export class AuthoredTreeLodView extends StylizedTreeView {
  async buildFromScene(scene, variants = []) {
    if (this.config.lod?.impostor?.enabled) throw new Error('Authored candidate LODs require disabled impostors.');
    this.authoredSources = new Map(variants.filter(v => v.authoredLods).map(v => [v.definition.scene, v.authoredLods]));
    this.authoredParts = new Map();
    try {
      await super.buildFromScene(scene, variants);
    } finally {
      this.authoredSources.clear();
    }
  }

  appendScenePrototypes(scene, extractionConfig, barkTextures, options = {}) {
    const index = this.prototypes.length;
    const count = super.appendScenePrototypes(scene, extractionConfig, barkTextures, options);
    const sources = this.authoredSources?.get(options.sceneUrl);
    if (!sources) return count;
    if (count !== 1) throw new Error('Authored LOD variants require exactly one near prototype.');
    const near = this.prototypes;
    const parts = {};
    try {
      for (const band of ['proxy', 'fallback']) {
        this.prototypes = Array(index);
        const generated = super.appendScenePrototypes(sources[band], extractionConfig, barkTextures, options);
        const created = this.prototypes.slice(index);
        if (generated !== 1) {
          for (const item of created) disposeParts(item);
          throw new Error('Expected exactly one authored ' + band + ' prototype.');
        }
        parts[band] = tagCrownBand(created[0]);
      }
      this.authoredParts.set(index, parts);
    } catch (error) {
      for (const item of Object.values(parts)) disposeParts(item);
      throw error;
    } finally {
      this.prototypes = near;
    }
    return count;
  }

  createRenderResources() {
    super.createRenderResources();
    if (!this.authoredParts?.size) return;
    const fallbackParts = [...this.proxyPrototypes];
    const lazy = this.config.enhancements?.regionalLazyTrees === true;
    const fallbackOptions = this.fallbackGrowthOptions;
    const proxyOptions = {
      root: this.root, renderer: this.terrainView.renderer,
      name: 'stylized-pine-proxy', castShadow: false, tintLeaves: true,
    };
    for (const [index, authored] of this.authoredParts) {
      const generic = this.proxyPrototypes[index];
      if (!lazy) {
        for (const [pool, parts, options] of [
          [this.proxyRenderers, authored.proxy, proxyOptions],
          [this.fallbackImpostorRenderers, authored.fallback, fallbackOptions],
        ]) {
          const capacity = pool[index][0].instanceMatrix.count;
          const [replacement] = createInstancedRenderers({ ...options, capacity, partsByPrototype: [parts], prototypeOffset: index });
          disposeInstancedRenderers(this.root, [pool[index]]);
          pool[index] = replacement;
        }
      }
      this.proxyPrototypes[index] = authored.proxy;
      fallbackParts[index] = authored.fallback;
      disposeParts(generic);
    }
    this.fallbackGrowthOptions = { ...fallbackOptions, partsByPrototype: fallbackParts, authoredLodIndices: new Set(this.authoredParts.keys()) };
    if (lazy) {
      disposeInstancedRenderers(this.root, this.fallbackImpostorRenderers);
      this.fallbackImpostorRenderers = createLazyInstancedRenderers(this.fallbackGrowthOptions);
    }
  }

  dispose() {
    if (this.disposed) return;
    const managedProxy = new Set(this.proxyPrototypes);
    try {
      super.dispose();
    } finally {
      for (const {proxy, fallback} of this.authoredParts?.values() ?? []) {
        if (!managedProxy.has(proxy)) disposeParts(proxy);
        disposeParts(fallback);
      }
      this.authoredParts?.clear();
    }
  }
}
