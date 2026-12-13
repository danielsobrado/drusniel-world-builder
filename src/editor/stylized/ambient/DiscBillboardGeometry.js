// Keep the polygon slightly outside the unit disc after Float32 conversion.
const CORNER = 0.21;
const HALF = 0.5;
const DISC_SHAPES = new Set(['soft', 'glint', 'firefly', 'fluff']);

export function usesDiscBillboard(shape, enabled = false) {
  return enabled === true && DISC_SHAPES.has(shape);
}

export function createDiscBillboardGeometry(three) {
  const perimeter = [
    [-CORNER, -HALF], [CORNER, -HALF], [HALF, -CORNER], [HALF, CORNER],
    [CORNER, HALF], [-CORNER, HALF], [-HALF, CORNER], [-HALF, -CORNER],
  ];
  const positions = [], normals = [], uvs = [], indices = [];
  for (const [x, y] of perimeter) {
    positions.push(x, y, 0);
    normals.push(0, 0, 1);
    uvs.push(x + HALF, y + HALF);
  }
  for (let i = 1; i < perimeter.length - 1; i++) indices.push(0, i, i + 1);
  const geometry = new three.BufferGeometry();
  try {
    geometry.setAttribute('position', new three.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new three.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new three.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}
