import * as THREE from 'three/webgpu';
import { iceRipplePixels, iceStructurePixels } from './iceTextureData.js';

/** Made on entering the first place with ice, and kept: 5 MB that take about 0.2 s to draw. */
let pixels = null;

function tilingTexture(name, { data, size }, anisotropy) {
  const texture = new THREE.DataTexture(data, size, size);
  texture.name = name;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** The pictures glacier ice is drawn from; whoever asks owns the textures and disposes of them. */
export function createIceTextures({ anisotropy = 4 } = {}) {
  pixels ??= { structure: iceStructurePixels(), ripple: iceRipplePixels() };
  return {
    structure: tilingTexture('ice-structure', pixels.structure, anisotropy),
    ripple: tilingTexture('ice-ripple', pixels.ripple, anisotropy),
  };
}
