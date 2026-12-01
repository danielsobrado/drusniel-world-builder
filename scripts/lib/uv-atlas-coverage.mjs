/**
 * Rasterizes the UV triangles of primitives using a glTF material into a 2D
 * texel-coverage mask, respecting `KHR_texture_transform` and repeat wrapping.
 * Used by `generate-tree-atlas-colors.mjs` so unused opaque regions of a shared
 * scan atlas (such as pinecones or bark beside needle cards) do not skew proxy
 * foliage colours.
 */

function resolveTextureTransform(textureInfo) {
  const tt = textureInfo?.getExtension?.('KHR_texture_transform');
  const scale = tt?.getScale?.() ?? [1, 1];
  const offset = tt?.getOffset?.() ?? [0, 0];
  const rotation = tt?.getRotation?.() ?? 0;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return (u, v) => {
    const su = u * scale[0];
    const sv = v * scale[1];
    return [
      su * cos + sv * sin + offset[0],
      -su * sin + sv * cos + offset[1],
    ];
  };
}

function markWrappedPixel(mask, width, height, x, y) {
  const wx = ((x % width) + width) % width;
  const wy = ((y % height) + height) % height;
  mask[wy * width + wx] = 1;
}

/**
 * Marks every texel center covered by triangle (x0,y0)-(x1,y1)-(x2,y2) in pixel
 * space. Always marks vertex/centroid pixels so sub-texel triangles are kept.
 */
export function rasterizeUvTriangle(mask, width, height, p0, p1, p2) {
  const [x0, y0] = p0;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  markWrappedPixel(mask, width, height, Math.floor(x0), Math.floor(y0));
  markWrappedPixel(mask, width, height, Math.floor(x1), Math.floor(y1));
  markWrappedPixel(mask, width, height, Math.floor(x2), Math.floor(y2));
  markWrappedPixel(mask, width, height, Math.floor((x0 + x1 + x2) / 3), Math.floor((y0 + y1 + y2) / 3));

  const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (Math.abs(area) < 1e-6) return;

  const minX = Math.floor(Math.min(x0, x1, x2));
  const maxX = Math.floor(Math.max(x0, x1, x2));
  const minY = Math.floor(Math.min(y0, y1, y2));
  const maxY = Math.floor(Math.max(y0, y1, y2));

  // Cap pathological multi-tile spans (e.g. tiled bark sheets) to at most 4x texture size.
  if (maxX - minX > width * 4 || maxY - minY > height * 4) {
    mask.fill(1);
    return;
  }

  for (let y = minY; y <= maxY; y += 1) {
    const py = y + 0.5;
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      const w0 = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
      const w1 = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
      const w2 = (x0 - x2) * (py - y2) - (y0 - y2) * (px - x2);
      const inside = area > 0 ? (w0 >= 0 && w1 >= 0 && w2 >= 0) : (w0 <= 0 && w1 <= 0 && w2 <= 0);
      if (inside) markWrappedPixel(mask, width, height, x, y);
    }
  }
}

/**
 * Builds a `Uint8Array(width * height)` mask (1 = covered by at least one UV
 * triangle of `material` in `document`, 0 = unused). Returns `null` if no
 * primitive references `material` with UVs.
 */
export function buildMaterialUvCoverageMask(document, material, width, height) {
  const info = material.getBaseColorTextureInfo?.();
  const transform = resolveTextureTransform(info);
  const uvSemantic = `TEXCOORD_${info?.getTexCoord?.() ?? 0}`;
  const mask = new Uint8Array(width * height);
  let triangles = 0;

  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMaterial() !== material) continue;
      const uv = primitive.getAttribute(uvSemantic);
      if (!uv) continue;
      const indices = primitive.getIndices();
      const count = indices ? indices.getCount() : uv.getCount();
      const indexAt = (k) => (indices ? indices.getScalar(k) : k);
      const tmp = [0, 0];
      for (let t = 0; t + 2 < count; t += 3) {
        const p0 = transform(...uv.getElement(indexAt(t), tmp));
        const p1 = transform(...uv.getElement(indexAt(t + 1), tmp));
        const p2 = transform(...uv.getElement(indexAt(t + 2), tmp));
        rasterizeUvTriangle(
          mask,
          width,
          height,
          [p0[0] * width, p0[1] * height],
          [p1[0] * width, p1[1] * height],
          [p2[0] * width, p2[1] * height],
        );
        triangles += 1;
      }
    }
  }

  return triangles > 0 ? mask : null;
}
