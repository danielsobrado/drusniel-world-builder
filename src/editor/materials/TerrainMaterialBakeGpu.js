import * as THREE from 'three/webgpu';
import { uniform, vec4 } from 'three/tsl';
import { createTerrainMaterialAnalysisTexture,writeTerrainMaterialAnalysisTexture } from './TerrainMaterialAnalysisTexture.js';

const MATERIAL_BAKE_GPU_KEY = 'terrainMaterialBakeGpu';

/** A signed byte is stored this much higher: only cards with an optional feature take a signed texture that is also drawable. */
const SIGNED_BIAS = 127;

const CHANNEL_LAYOUTS = Object.freeze({
  macroTint: Object.freeze({
    components: 4,
    ArrayType: Uint8Array,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
    // Read by hand-filtered `textureLoad` (TerrainSlotBindings.bilinearLoad). A
    // nearest-filtered texture is "unfilterable" to three, which then binds no
    // sampler for it — the one the terrain's 16-sampler fragment stage lacked.
    unfiltered: true,
  }),
  terrainShape: Object.freeze({
    components: 2,
    ArrayType: Uint16Array,
    format: THREE.RGFormat,
    type: THREE.HalfFloatType,
    colorSpace: THREE.NoColorSpace,
  }),
  materialWeights: Object.freeze({
    components: 4,
    ArrayType: Uint8Array,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
  }),
  wetnessShoreline: Object.freeze({
    components: 2,
    ArrayType: Uint8Array,
    format: THREE.RGFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
  }),
  farColor: Object.freeze({
    components: 4,
    ArrayType: Uint8Array,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.SRGBColorSpace,
  }),
  farNormal: Object.freeze({
    components: 2,
    ArrayType: Int8Array,
    StoredType: Uint8Array,
    bias: SIGNED_BIAS,
    format: THREE.RGFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
  }),
  canopyWater: Object.freeze({
    components: 2,
    ArrayType: Uint8Array,
    format: THREE.RGFormat,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.NoColorSpace,
  }),
});

/** The signed values of a sampled `farNormal`, exact at the texels. */
export function decodeFarNormal(stored) {
  return vec4(stored.rg.mul(255).sub(SIGNED_BIAS).div(SIGNED_BIAS), 0, 1);
}

/** What the texture holds for signed values, for a stand-in of it. */
export function encodeFarNormal(signed) {
  return signed.mul(SIGNED_BIAS).add(SIGNED_BIAS).div(255);
}

function createTexture(layout, resolution) {
  const pixels = new (layout.StoredType ?? layout.ArrayType)(resolution * resolution * layout.components).fill(layout.bias ?? 0);
  const texture = new THREE.DataTexture(
    pixels,
    resolution,
    resolution,
    layout.format,
    layout.type,
  );
  const filter = layout.unfiltered ? THREE.NearestFilter : THREE.LinearFilter;
  texture.magFilter = filter;
  texture.minFilter = filter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.colorSpace = layout.colorSpace;
  texture.needsUpdate = true;
  return texture;
}

function assertBakePage(page, resolution) {
  if (!page?.descriptor?.key || page.resolution !== resolution || !page.channels) {
    throw new Error('Terrain material GPU upload requires a matching baked page.');
  }
  for (const [name, layout] of Object.entries(CHANNEL_LAYOUTS)) {
    const pixels = page.channels[name];
    const expectedLength = resolution * resolution * layout.components;
    if (!(pixels instanceof layout.ArrayType) || pixels.length !== expectedLength) {
      throw new Error(`Terrain material GPU channel ${name} does not match its layout.`);
    }
  }
}

export function createTerrainMaterialBakeGpuState(config) {
  if (!config?.enabled) return null;
  const resolution = config.qualityTiers?.[config.quality]?.resolution;
  if (!Number.isInteger(resolution) || resolution <= 0) {
    throw new Error('Terrain material GPU state requires a valid bake resolution.');
  }

  const textures = {};
  const analysis=createTerrainMaterialAnalysisTexture(resolution);
  for (const [name, layout] of Object.entries(CHANNEL_LAYOUTS)) {
    textures[name] = ['wetnessShoreline','canopyWater'].includes(name) ? analysis : createTexture(layout, resolution);
  }

  return {
    resolution,
    textures: Object.freeze(textures),
    ready: uniform(0),
    stale: uniform(0),
    blend: uniform(0),
    // 1 while farColor holds a provisional colour (TerrainProvisionalFarColor) rather than a bake.
    provisional: uniform(0),
    key: null,
    disposed: false,
  };
}

export function attachTerrainMaterialBakeGpuState(material, state) {
  if (!state) return;
  material.userData[MATERIAL_BAKE_GPU_KEY] = state;
  const dispose = () => {
    if (state.disposed) return;
    state.disposed = true;
    for (const texture of new Set(Object.values(state.textures))) texture.dispose();
    state.ready.value = 0;
    state.stale.value = 0;
    state.blend.value = 0;
    state.provisional.value = 0;
    state.key = null;
    material.removeEventListener('dispose', dispose);
  };
  material.addEventListener('dispose', dispose);
}

export function getTerrainMaterialBakeGpuState(material) {
  return material?.userData?.[MATERIAL_BAKE_GPU_KEY] ?? null;
}

export function clearTerrainMaterialBakeGpu(material) {
  const state = getTerrainMaterialBakeGpuState(material);
  if (!state || state.disposed) return;
  state.ready.value = 0;
  state.stale.value = 0;
  state.blend.value = 0;
}

export function uploadTerrainMaterialBakeGpu(material, page, { stale = false } = {}) {
  const state = getTerrainMaterialBakeGpuState(material);
  if (!state || state.disposed) return 0;
  assertBakePage(page, state.resolution);

  let uploadedBytes = 0;
  if (state.key !== page.descriptor.key) {
    for (const [name, texture] of Object.entries(state.textures)) {
      if(name==='wetnessShoreline'||name==='canopyWater')continue;
      const source = page.channels[name];
      const { bias } = CHANNEL_LAYOUTS[name], { data } = texture.image;
      if (bias) for (let index = 0; index < source.length; index += 1) data[index] = source[index] + bias;
      else data.set(source);
      texture.needsUpdate = true;
      uploadedBytes += source.byteLength;
    }
    uploadedBytes+=writeTerrainMaterialAnalysisTexture(state.textures.wetnessShoreline,
      page.channels.wetnessShoreline,page.channels.canopyWater);
    state.key = page.descriptor.key;
    state.blend.value = 0;
    state.provisional.value = 0;
  }
  state.ready.value = 1;
  state.stale.value = stale ? 1 : 0;
  return uploadedBytes;
}

/**
 * Lays a provisional far colour into an unpublished slot's farColor texture, so
 * its rings draw the bake's palette rather than the raw map colour. Never over a
 * published bake; the next bake upload replaces it.
 */
export function uploadTerrainMaterialProvisionalFarColor(material, pixels) {
  const state = getTerrainMaterialBakeGpuState(material);
  if (!state || state.disposed || state.ready.value >= 0.5) return 0;
  const texture = state.textures.farColor;
  if (pixels.length !== texture.image.data.length) {
    throw new Error('Terrain provisional far colour does not match the bake resolution.');
  }
  texture.image.data.set(pixels);
  texture.needsUpdate = true;
  // The texture no longer holds any baked page: the next upload must rewrite it.
  state.key = null;
  state.provisional.value = 1;
  return pixels.byteLength;
}
