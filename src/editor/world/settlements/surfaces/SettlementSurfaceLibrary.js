import * as THREE from 'three/webgpu';
import { assertSettlementBakeCurrent } from './SettlementBakeQueue.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import {
  SETTLEMENT_REALM_ROLES,
  SETTLEMENT_ROLE_FALLBACK,
  SETTLEMENT_SURFACE_ROLES,
  SETTLEMENT_SURFACE_SETS,
  surfaceSetFiles,
  surfaceSetRecipe,
} from './SettlementDressing.js';

const MAP_COLOR_SPACE = Object.freeze({ color: THREE.SRGBColorSpace, normal: THREE.NoColorSpace, arm: THREE.NoColorSpace });

function configure(texture, colorSpace, repeat = 1) {
  texture.colorSpace = colorSpace;
  texture.repeat.set(repeat, repeat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 16;
  // One GPU copy serves every material that samples the set (see modelParts).
  texture.userData.sharedSurface = true;
  return texture;
}

/**
 * The surface sets on the GPU, made on demand and counted.
 *
 * A town asks for its dressing as it comes into range: its sets are made in
 * parallel — photographed and prebaked ones loaded, layered ones generated from
 * their recipe — a set two towns share is made once, and a set no town in view
 * still wears is released. Nothing here runs at startup; the bakers, and the PTL
 * runtime behind them, are fetched only for a set that has no files.
 */
export class SettlementSurfaceLibrary {
  /** @param {{ bakedSurfaces?: 'files' | 'runtime' }} options where preset surfaces come from (config/labs.yaml) */
  constructor({ renderer, baseUrl = '/', loader = new THREE.TextureLoader(), bakedSurfaces = 'files' } = {}) {
    this.renderer = renderer;
    this.base = baseUrl.replace(/\/?$/, '/');
    this.root = `${this.base}assets/textures/settlement/`;
    this.loader = loader;
    this.preferFiles = bakedSurfaces === 'files';
    this.sets = new Map();
    this.baker = null;
    this.surfaceBaker = null;
    this.bakedUntil = 0;
    this.disposed = false;
  }

  async loadFiles(name, config) {
    const started = performance.now();
    const maps = {};
    const loaded = await Promise.allSettled(Object.entries(surfaceSetFiles(name)).map(async ([map, file]) => {
      maps[map] = configure(await this.loader.loadAsync(this.root + file), MAP_COLOR_SPACE[map], config.repeat);
    }));
    const failed = loaded.find(result => result.status === 'rejected');
    if (failed) {
      Object.values(maps).forEach(map => map.dispose());
      throw failed.reason;
    }
    PerfCounters.inc('settlementTextureLoadMs', performance.now() - started);
    PerfCounters.inc('settlementTexturesLoaded', Object.keys(maps).length);
    return Object.freeze({
      name,
      tileMetres: config.tileMetres,
      ...maps,
      dispose: () => Object.values(maps).forEach((map) => map.dispose()),
    });
  }

  async generateProcedural(name, config, isCurrent = () => !this.disposed) {
    assertSettlementBakeCurrent(isCurrent, this.disposed);
    const started = performance.now();
    const [response, { SettlementProceduralBaker }] = await Promise.all([
      fetch(this.base + surfaceSetRecipe(name)),
      import('./SettlementProceduralBaker.js'),
    ]);
    assertSettlementBakeCurrent(isCurrent, this.disposed);
    if (!response.ok) throw new Error(`Settlement surface recipe ${name} answered ${response.status}.`);
    const recipe = await response.json();
    assertSettlementBakeCurrent(isCurrent, this.disposed);
    this.baker ??= new SettlementProceduralBaker(this.renderer);
    const baked = await this.baker.bake(recipe, { name, ...config }, isCurrent);
    PerfCounters.inc('settlementTextureLoadMs', performance.now() - started);
    PerfCounters.inc('settlementTexturesLoaded');
    return baked;
  }

  async bakeSurface(name, config, isCurrent = () => !this.disposed) {
    const assertCurrent = () => assertSettlementBakeCurrent(isCurrent, this.disposed);
    assertCurrent();
    const started = performance.now();
    const { SettlementSurfaceBaker } = await import('./SettlementSurfaceBaker.js');
    assertCurrent();
    this.surfaceBaker ??= new SettlementSurfaceBaker(this.renderer);
    const baked = await this.surfaceBaker.bake(name, config, assertCurrent);
    PerfCounters.inc('settlementTextureLoadMs', performance.now() - started);
    // Bakes run one at a time, so this one began when it was asked for or when the last one ended.
    PerfCounters.inc('settlementSurfaceBakeMs', performance.now() - Math.max(started, this.bakedUntil));
    this.bakedUntil = performance.now();
    PerfCounters.inc('settlementSurfaceBakes');
    PerfCounters.inc('settlementTexturesLoaded');
    return baked;
  }

  /** A preset's prebaked files, or the bake they came from where they cannot be had. */
  async loadSurface(name, config, isCurrent) {
    if (this.preferFiles) {
      try {
        return await this.loadFiles(name, config);
      } catch (error) {
        if (!isCurrent()) throw error;
        console.warn(`The files of settlement surface ${name} could not be loaded; baking it.`, error);
      }
    }
    return this.bakeSurface(name, config, isCurrent);
  }

  loadSet(name, config, isCurrent) {
    if (config.surface) return this.loadSurface(name, config, isCurrent);
    if (config.ptl) return this.generateProcedural(name, config, isCurrent);
    return this.loadFiles(name, config);
  }

  acquireSet(name) {
    if (this.disposed) throw new Error('Settlement surface library was disposed.');
    let entry = this.sets.get(name);
    if (!entry) {
      const config = SETTLEMENT_SURFACE_SETS[name];
      if (!config) throw new Error(`Unknown settlement surface set: ${name}.`);
      entry = { uses: 0, loading: null };
      this.sets.set(name, entry);
      const currentEntry = entry;
      const isCurrent = () => !this.disposed && this.sets.get(name) === currentEntry;
      entry.loading = this.loadSet(name, config, isCurrent);
    }
    entry.uses += 1;
    return entry.loading;
  }

  releaseSet(name) {
    const entry = this.sets.get(name);
    if (!entry || --entry.uses > 0) return;
    this.sets.delete(name);
    // A set released while it is being made still resolves; free it once it has.
    entry.loading.then((set) => set.dispose(), () => {});
  }

  /** One role's set, or the role's photographed fallback if its own cannot be made. */
  async acquireRole(role, name, lease) {
    lease.names.push(name);
    try {
      return await this.acquireSet(name);
    } catch (error) {
      const fallback = SETTLEMENT_ROLE_FALLBACK[role];
      if (name === fallback || lease.released || this.disposed) throw error;
      console.warn(`Settlement surface ${name} could not be made; using ${fallback}.`, error);
      lease.names.push(fallback);
      return this.acquireSet(fallback);
    }
  }

  /**
   * Every set of a dressing, made in parallel. Resolves to the sets by role and
   * the `release` that gives exactly those back.
   */
  acquire(dressing) {
    const lease = { names: [], released: false };
    const release = () => {
      if (lease.released) return;
      lease.released = true;
      lease.names.splice(0).forEach(name => this.releaseSet(name));
    };
    const roles = [...SETTLEMENT_SURFACE_ROLES, ...SETTLEMENT_REALM_ROLES.filter((role) => dressing[role])];
    const surfaces = Promise.all(roles.map((role) => this.acquireRole(role, dressing[role], lease)))
      .then((sets) => Object.freeze(Object.fromEntries(roles.map((role, index) => [role, sets[index]]))))
      .catch(error => { release(); throw error; });
    return { surfaces, release };
  }

  dispose() {
    this.disposed = true;
    for (const name of [...this.sets.keys()]) {
      this.sets.get(name).uses = 1;
      this.releaseSet(name);
    }
    this.baker?.dispose();
    this.baker = null;
    this.surfaceBaker?.dispose();
    this.surfaceBaker = null;
  }
}
