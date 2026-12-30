import { buildWallPiece, planWall } from '@drusniel/procedural-house/walls';

/** Rows of the game's height grid run north, towards -z. The library's run towards +z. */
export function groundOfPatch({ minX, minZ, width, height, tileSize, values }) {
  const turned = new Float64Array(values.length);
  for (let row = 0; row < height; row += 1) turned.set(values.subarray(row * width, (row + 1) * width), (height - 1 - row) * width);
  return { minX, minZ: 1 - minZ - height, width, height, tileSize, values: turned };
}

/**
 * Drawn walls from the House Lab: the plan of their stones, and the vertices of one piece in one level. Records, edits,
 * collision and streaming are the game's.
 */
export const walls = Object.freeze({
  plan: planWall,
  build: ({ groundPatch, ...request }) => buildWallPiece({ ...request, groundPatch: groundPatch ? groundOfPatch(groundPatch) : null }),
});
