// meshopt_SimplifyVertex_Protect: in Permissive mode, collapses may move this
// vertex but may not cross the attribute seam it sits on.
const PROTECT_SEAM = 2;

// Vertices that share a position with a vertex carrying different UVs lie on
// a texture seam.
export function uvSeamLocks(positions, uvs) {
  const locks = new Uint8Array(positions.count);
  if (!uvs) return locks;
  const first = new Map();
  for (let index = 0; index < positions.count; index += 1) {
    const key = `${positions.getX(index)},${positions.getY(index)},${positions.getZ(index)}`;
    const other = first.get(key);
    if (other === undefined) { first.set(key, index); continue; }
    if (uvs.getX(other) !== uvs.getX(index) || uvs.getY(other) !== uvs.getY(index)) {
      locks[other] = PROTECT_SEAM;
      locks[index] = PROTECT_SEAM;
    }
  }
  return locks;
}
