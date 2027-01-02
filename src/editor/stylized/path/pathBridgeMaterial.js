import * as THREE from 'three/webgpu';
import { attribute, materialColor } from 'three/tsl';
import { surfaceSetFiles } from '../../world/settlements/surfaces/SettlementDressing.js';
import { snowSettlementMaterial } from '../../world/settlements/view/SettlementSnow.js';

// The settlement's photographed sets: neutral grey, so the vertex colours keep the hue.
// `gain` lifts the set's neutral mean back to the colour the vertices ask for.
const SURFACES = Object.freeze([
  Object.freeze({ set: 'timber-beam', slot: 'wood', tileMetres: 1.1, gain: 255 / 196, roughness: 1, normalScale: 1.1 }),
  Object.freeze({ set: 'stone-rubble', slot: 'stone', tileMetres: 1.6, gain: 255 / 196, roughness: 1, normalScale: 1.4 }),
]);

const COLOR_SPACE = Object.freeze({ color: THREE.SRGBColorSpace, normal: THREE.NoColorSpace, arm: THREE.NoColorSpace });

function createSurfaceMaterial(surface) {
  const material = new THREE.MeshStandardNodeMaterial({
    name: `path-bridge-${surface.set}`,
    roughness: 0.88,
    metalness: 0,
  });
  // The hue is laid here, not by `vertexColors`, which would stain the snow on top of it as well.
  material.colorNode = materialColor.mul(attribute('color', 'vec3'));
  snowSettlementMaterial(material, surface.slot, undefined, { biomeSnow: attribute('bridgeSnow', 'float'), skyLit: true });
  return material;
}

/**
 * The bridge's wood and stone materials, in `BRIDGE_WOOD`/`BRIDGE_STONE` order.
 * They draw with vertex colour alone until `load` brings their PBR maps, which
 * happens only once a bridge is first in range — never at startup.
 */
export class PathBridgeMaterials {
  constructor({ baseUrl = '/', loader = new THREE.TextureLoader() } = {}) {
    this.root = `${baseUrl.replace(/\/?$/, '/')}assets/textures/settlement/`;
    this.loader = loader;
    this.list = SURFACES.map(createSurfaceMaterial);
    this.textures = [];
    this.loading = null;
    this.disposed = false;
  }

  load() {
    if (this.disposed) return Promise.resolve();
    this.loading ??= Promise.allSettled(SURFACES.map((surface, index) => this.dress(surface, this.list[index])))
      .then(results => {
        const failure = results.find(result => result.status === 'rejected');
        if (failure) console.warn('Bridge surfaces could not be loaded; keeping vertex colour.', failure.reason);
      });
    return this.loading;
  }

  async dress(surface, material) {
    const files = surfaceSetFiles(surface.set);
    const maps = {};
    const results = await Promise.allSettled(Object.entries(files).map(async ([key, file]) => {
      const map = await this.loader.loadAsync(this.root + file);
      maps[key] = map;
      map.colorSpace = COLOR_SPACE[key];
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(1 / surface.tileMetres, 1 / surface.tileMetres);
      map.anisotropy = 8;
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure || this.disposed) {
      Object.values(maps).forEach(map => map.dispose());
      if (failure) throw failure.reason;
      return;
    }
    this.textures.push(...Object.values(maps));
    material.map = maps.color;
    material.normalMap = maps.normal;
    material.normalScale.set(surface.normalScale, surface.normalScale);
    // ARM: R ambient occlusion, G roughness, B metalness.
    material.aoMap = maps.arm;
    material.roughnessMap = maps.arm;
    material.metalnessMap = maps.arm;
    material.roughness = surface.roughness;
    material.metalness = 1;
    material.color.setScalar(surface.gain);
    material.needsUpdate = true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.list.forEach((material) => material.dispose());
    this.textures.splice(0).forEach((texture) => texture.dispose());
  }
}
