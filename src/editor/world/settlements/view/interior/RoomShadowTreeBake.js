export const TREE_SIDE = 256;
const CAPACITY = TREE_SIDE * TREE_SIDE * 4;

// Internal records skip entire subtrees. A zero skip identifies a triangle.
export function packShadowTree(tracer, firstTriangle, floor) {
  const { order, nodes, links, bounds, faces } = tracer;
  const count = order.length - firstTriangle;
  if (!Number.isInteger(count) || firstTriangle < 0 || count <= 0 || count * 12 > CAPACITY) return null;
  const data = new Float32Array(Math.min(CAPACITY, nodes * 8 + count * 12));
  let at = 0;
  function visit(node) {
    const start = at;
    at += 8;
    const first = links[node * 2], size = links[node * 2 + 1];
    if (size) {
      for (let i = first; i < first + size; i++) {
        if (order[i] < firstTriangle) continue;
        for (let j = i * 9; j < i * 9 + 9; j += 3) {
          data[at++] = faces[j];
          data[at++] = faces[j + 1] - (j === i * 9 ? floor : 0);
          data[at++] = faces[j + 2];
          data[at++] = 0;
        }
      }
    } else {
      visit(node + 1);
      visit(first);
    }
    if (at === start + 8) {
      at = start;
      return;
    }
    const b = node * 6;
    data[start] = bounds[b];
    data[start + 1] = bounds[b + 1] - floor;
    data[start + 2] = bounds[b + 2];
    data[start + 3] = at / 4;
    data[start + 4] = bounds[b + 3];
    data[start + 5] = bounds[b + 4] - floor;
    data[start + 6] = bounds[b + 5];
  }
  visit(0);
  return at > CAPACITY ? null : data.slice(0, at);
}
