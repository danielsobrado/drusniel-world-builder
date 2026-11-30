/**
 * Pinned Three adapter (r187): `renderer.info` counts every compressed texture as one
 * byte, so memory budgets miss them. Their real size is the sum of their uploaded mips.
 * Install before the renderer creates textures: Three subtracts the size it recorded.
 */
export function installCompressedTextureAccounting(renderer) {
  const { info } = renderer;
  const original = info?._getTextureMemorySize;
  if (typeof original !== 'function') return;
  info._getTextureMemorySize = function (texture) {
    if (!texture.isCompressedTexture) return original.call(this, texture);
    // A compressed cube keeps its mips on each face.
    const mips = texture.isCubeTexture ? texture.image.flatMap(face => face.mipmaps ?? []) : texture.mipmaps;
    const bytes = mips.reduce((total, mip) => total + (mip.data?.byteLength ?? 0), 0);
    return bytes || original.call(this, texture);
  };
}
