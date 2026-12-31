import * as THREE from 'three/webgpu';
import { GROUND_LAYERS } from './groundLayerIds.js';

const SIZE = 1024;
/** In GROUND_LAYERS order (groundLayerIds.js). */
const FILES = Object.freeze([
  'assets/ground/path/ground_0109_color_roughness_1k.webp',
  'assets/ground/layers/grit.webp',
  'assets/ground/layers/grass.webp',
  'assets/ground/layers/mossy.webp',
  'assets/ground/layers/litter.webp',
  'assets/ground/layers/cracked.webp',
  'assets/textures/locations/basalt-color.webp',
]);
/** The relief of the scans that have one (scripts/bake-ground-heights.mjs), kept in their unused alpha. */
const HEIGHTS = Object.freeze({
  file: 'assets/ground/layers/heights.webp',
  channels: [[0, GROUND_LAYERS.grit], [1, GROUND_LAYERS.rock]],
});

async function decode(url) {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, SIZE, SIZE);
  bitmap.close();
  return context.getImageData(0, 0, SIZE, SIZE).data;
}

export function writeHeights(pixels, data, size = SIZE) {
  const layerBytes = size * size * 4;
  for (const [channel, layer] of HEIGHTS.channels) {
    for (let i = 0; i < layerBytes; i += 4) data[layer * layerBytes + i + 3] = pixels[i + channel];
  }
}

let shared = null;

/**
 * One array texture is one binding: the terrain's fragment stage has no sampler
 * to spare (WebGPU allows 16), so every ground scan shares this one. It starts
 * neutral and fills in behind the first frame.
 */
export function acquireGroundLayers(baseUrl = import.meta.env?.BASE_URL ?? '/') {
  if (shared) return shared;
  const data = new Uint8Array(SIZE * SIZE * 4 * FILES.length).fill(148);
  const map = new THREE.DataArrayTexture(data, SIZE, SIZE, FILES.length);
  map.name = 'terrain-ground-layers';
  map.format = THREE.RGBAFormat;
  map.type = THREE.UnsignedByteType;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  // sRGB decodes the colour; alpha (the dirt's roughness) stays linear.
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;
  Promise.all([...FILES, HEIGHTS.file].map((file) => decode(`${baseUrl}${file}`)))
    .then((layers) => {
      const heights = layers.pop();
      layers.forEach((pixels, layer) => data.set(pixels, layer * SIZE * SIZE * 4));
      writeHeights(heights, data);
      map.needsUpdate = true;
    })
    .catch((error) => console.error('Ground layers failed to load.', error));
  shared = { colorRoughness: map };
  return shared;
}
