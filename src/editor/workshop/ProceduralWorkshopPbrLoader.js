import * as THREE from 'three/webgpu';
import { resolveAssetUrl } from '../assets/assetUrl.js';
import { createWorkshopProceduralPixels } from './ProceduralWorkshopSynthTextures.js';

const MAX_CACHED_SETS = 24;
const BASE_SET_CACHE = new Map();
const PROCEDURAL_SET_CACHE = new Map();
const MAP_SLOTS = ['map', 'normalMap', 'bumpMap', 'aoMap', 'roughnessMap', 'metalnessMap'];
let sharedLoader = null;

function textureLoader() {
  sharedLoader ??= new THREE.TextureLoader();
  return sharedLoader;
}

function configureMap(texture, colorSpace, repeat, rotationDeg) {
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.center.set(0.5, 0.5);
  texture.repeat.set(repeat, repeat);
  texture.rotation = THREE.MathUtils.degToRad(rotationDeg);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.userData = { ...texture.userData, sharedSurface: true };
  texture.needsUpdate = true;
  return texture;
}

function loadBaseSet({ folder, set, maps }) {
  const key = `${folder}/${set}`;
  if (BASE_SET_CACHE.has(key)) {
    const existing = BASE_SET_CACHE.get(key);
    BASE_SET_CACHE.delete(key);
    BASE_SET_CACHE.set(key, existing);
    return existing;
  }
  if (BASE_SET_CACHE.size >= MAX_CACHED_SETS) {
    const oldestKey = BASE_SET_CACHE.keys().next().value;
    const oldest = BASE_SET_CACHE.get(oldestKey);
    BASE_SET_CACHE.delete(oldestKey);
    if (oldest?.loaded) {
      oldest.color?.dispose();
      oldest.normal?.dispose();
      oldest.arm?.dispose();
      oldest.rough?.dispose();
    }
  }
  const baseUrl = import.meta.env?.BASE_URL ?? '/';
  const loader = textureLoader();
  const load = (suffix, colorSpace) => {
    const url = resolveAssetUrl(baseUrl, `assets/textures/${folder}/${set}-${suffix}.webp`);
    return loader.loadAsync(url).then((tex) => {
      tex.name = `workshop-pbr-${folder}-${set}-${suffix}`;
      return configureMap(tex, colorSpace, 1, 0);
    });
  };
  const entry = {
    loaded: false,
    color: null,
    normal: null,
    arm: null,
    rough: null,
    promise: null,
  };
  const suffixes = maps === 'arm'
    ? [['color', THREE.SRGBColorSpace], ['normal', THREE.NoColorSpace], ['arm', THREE.NoColorSpace]]
    : [['color', THREE.SRGBColorSpace], ['normal', THREE.NoColorSpace], ['rough', THREE.NoColorSpace]];
  entry.promise = Promise.all(suffixes.map(([suffix, cs]) => load(suffix, cs).then((tex) => [suffix, tex])))
    .then((pairs) => {
      for (const [suffix, tex] of pairs) entry[suffix] = tex;
      entry.loaded = true;
      return entry;
    })
    .catch((error) => {
      if (BASE_SET_CACHE.get(key) === entry) BASE_SET_CACHE.delete(key);
      throw error;
    });
  BASE_SET_CACHE.set(key, entry);
  return entry;
}

function bindDecodedSet(material, base, preset, owned, initialMaps = null) {
  const wrap = (source, colorSpace) => {
    const clone = source.clone();
    clone.image = source.image;
    configureMap(clone, colorSpace, preset.repeat ?? 1, preset.rotation ?? 0);
    owned.push(clone);
    return clone;
  };
  const canBind = slot => !initialMaps || material[slot] === initialMaps[slot];
  if (canBind('map')) material.map = wrap(base.color, THREE.SRGBColorSpace);
  if (canBind('normalMap')) material.normalMap = wrap(base.normal, THREE.NoColorSpace);
  if (canBind('bumpMap')) material.bumpMap = null;
  if (['aoMap', 'roughnessMap', 'metalnessMap'].every(canBind)) {
    const arm = base.arm ? wrap(base.arm, THREE.NoColorSpace) : null;
    material.aoMap = arm;
    if (arm) material.aoMapIntensity = preset.aoStrength ?? 1;
    material.roughnessMap = arm ?? wrap(base.rough, THREE.NoColorSpace);
    material.metalnessMap = preset.metalness > 0 ? arm : null;
  }
  material.emissive?.set(0);
  material.emissiveIntensity = 0;
  material.needsUpdate = true;
}

/**
 * Lazily bind on-demand CC0 full-PBR texture maps (albedo + normal + ARM or roughness)
 * onto a cloned workshop material. Textures attach only after full decode so WebGPU
 * never uploads an uninitialized 0×0 image.
 */
export function applyWorkshopPbrAssetMaps(material, preset) {
  if (!preset?.pbrAsset || typeof Image === 'undefined') return false;
  const base = loadBaseSet(preset.pbrAsset);
  const owned = [];
  let disposed = false;
  const dispose = () => {
    disposed = true;
    owned.forEach((map) => map.dispose());
    owned.length = 0;
    material.removeEventListener('dispose', dispose);
  };
  material.addEventListener('dispose', dispose);
  if (base.loaded) {
    bindDecodedSet(material, base, preset, owned);
  } else {
    const initialMaps = Object.fromEntries(MAP_SLOTS.map(slot => [slot, material[slot]]));
    base.promise.then((resolved) => {
      if (!disposed) bindDecodedSet(material, resolved, preset, owned, initialMaps);
    }).catch(() => { /* Keep procedural fallback if offline or asset fails to load. */ });
  }
  return true;
}

function makeDataTexture(pixels, size, colorSpace, name) {
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.name = name;
  return configureMap(texture, colorSpace, 1, 0);
}

function loadProceduralSet(kind) {
  if (PROCEDURAL_SET_CACHE.has(kind)) {
    const existing = PROCEDURAL_SET_CACHE.get(kind);
    PROCEDURAL_SET_CACHE.delete(kind);
    PROCEDURAL_SET_CACHE.set(kind, existing);
    return existing;
  }
  if (PROCEDURAL_SET_CACHE.size >= MAX_CACHED_SETS) {
    const oldestKey = PROCEDURAL_SET_CACHE.keys().next().value;
    const oldest = PROCEDURAL_SET_CACHE.get(oldestKey);
    PROCEDURAL_SET_CACHE.delete(oldestKey);
    oldest?.color?.dispose();
    oldest?.normal?.dispose();
    oldest?.rough?.dispose();
  }
  const pixels = createWorkshopProceduralPixels(kind, { size: 256 });
  const entry = {
    color: makeDataTexture(pixels.color, pixels.size, THREE.SRGBColorSpace, `workshop-proc-${kind}-color`),
    normal: makeDataTexture(pixels.normal, pixels.size, THREE.NoColorSpace, `workshop-proc-${kind}-normal`),
    rough: makeDataTexture(pixels.roughness, pixels.size, THREE.NoColorSpace, `workshop-proc-${kind}-rough`),
    arm: null,
  };
  PROCEDURAL_SET_CACHE.set(kind, entry);
  return entry;
}

/**
 * Lazily synthesize and bind deterministic tileable full-PBR DataTextures
 * (Albedo + Normal + Roughness) on demand. Synchronous & WebGPU-safe with zero network I/O.
 */
export function applyWorkshopProceduralMaps(material, preset) {
  if (!preset?.proceduralKind) return false;
  const base = loadProceduralSet(preset.proceduralKind);
  const owned = [];
  const dispose = () => {
    owned.forEach((map) => map.dispose());
    owned.length = 0;
    material.removeEventListener('dispose', dispose);
  };
  material.addEventListener('dispose', dispose);
  bindDecodedSet(material, base, preset, owned);
  return true;
}
