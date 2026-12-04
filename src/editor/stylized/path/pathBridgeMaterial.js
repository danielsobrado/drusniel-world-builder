import * as THREE from 'three/webgpu';
import { surfaceSetFiles } from '../../world/settlements/surfaces/SettlementDressing.js';

// The settlement's photographed sets: neutral grey, so the vertex colours keep the hue.
// `gain` lifts the set's neutral mean back to the colour the vertices ask for.
const SURFACES = Object.freeze([
  Object.freeze({ set: 'timber-beam', tileMetres: 1.1, gain: 255 / 196, roughness: 1, normalScale: 1.1 }),
  Object.freeze({ set: 'stone-rubble', tileMetres: 1.6, gain: 255 / 196, roughness: 1, normalScale: 1.4 }),
]);

const COLOR_SPACE = Object.freeze({ color: THREE.SRGBColorSpace, normal: THREE.NoColorSpace, arm: THREE.NoColorSpace });

function createSurfaceMaterial(surface) {
  return new THREE.MeshStandardNodeMaterial({
    name: `path-bridge-${surface.set}`,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
  });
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
    this.loading ??= Promise.all(SURFACES.map((surface, index) => this.dress(surface, this.list[index])))
      .catch((error) => console.warn('Bridge surfaces could not be loaded; keeping vertex colour.', error));
    return this.loading;
  }

  async dress(surface, material) {
    const files = surfaceSetFiles(surface.set);
    const maps = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([key, file]) => {
      const map = await this.loader.loadAsync(this.root + file);
      map.colorSpace = COLOR_SPACE[key];
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(1 / surface.tileMetres, 1 / surface.tileMetres);
      map.anisotropy = 8;
      return [key, map];
    })));
    this.textures.push(...Object.values(maps));
    if (this.disposed) return;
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
    this.disposed = true;
    this.list.forEach((material) => material.dispose());
    this.textures.forEach((texture) => texture.dispose());
  }
}
