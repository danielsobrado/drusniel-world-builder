/** Points of a slab its ground is asked at, as weights of its corners: the middle and those of its edges. */
const ASKED = Object.freeze([[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]);
/** Most a corner is raised, metres: more is no crease but a step or a terrace, which the paving follows as it is. */
const MOST = 0.6;
const TRIANGLES_PER_STEP = 4000;

/**
 * A slab spans more than one facet of the ground, so over a crest its middle cut under it, and the ground came up through
 * the street in angular patches. Raises the corners of each such slab until `clearance` metres lie between it and the crest.
 *
 * @param {{ positions: number[], indices: number[] }} buffer changed in place; positions are (x, height, -z)
 * @param {(x: number, z: number) => number} heightAt the drawn ground at plan (x, z)
 */
export function* clearGround({ positions, indices }, heightAt, clearance) {
  const raised = new Map();
  for (let at = 0; at < indices.length; at += 3) {
    const corners = [0, 1, 2].map((corner) => indices[at + corner] * 3);
    let short = 0;
    for (const weights of ASKED) {
      const [x, y, z] = [0, 1, 2].map((axis) => weights.reduce((sum, weight, i) => sum + weight * positions[corners[i] + axis], 0));
      short = Math.max(short, heightAt(x, -z) + clearance - y);
    }
    if (short > 0 && short <= MOST) for (const corner of corners) raised.set(corner, Math.max(raised.get(corner) ?? 0, short));
    if (at % (TRIANGLES_PER_STEP * 3) === 0) yield;
  }
  // Raising one end must not turn a slab into a ramp up a terrace; leaving one alone can steepen its neighbour.
  for (let steep = raised.size > 0; steep;) {
    steep = false;
    for (let at = 0; at < indices.length; at += 3) {
      const corners = [0, 1, 2].map((corner) => indices[at + corner] * 3);
      if (!corners.some((corner) => raised.has(corner))) continue;
      const rise = (lift) => {
        const heights = corners.map((corner) => positions[corner + 1] + lift(corner));
        return Math.max(...heights) - Math.min(...heights);
      };
      if (rise((corner) => raised.get(corner) ?? 0) <= Math.max(rise(() => 0), MOST)) continue;
      for (const corner of corners) raised.delete(corner);
      steep = true;
    }
    yield;
  }
  for (const [corner, height] of raised) positions[corner + 1] += height;
}
