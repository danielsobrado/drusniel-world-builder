/** Points of a slab its ground is asked at, as weights of its corners: the middle and those of its edges. */
const ASKED = Object.freeze([[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]);
/** Most a corner is raised, metres: more is no crease but a step or a terrace, which the paving follows as it is. */
const MOST = 0.6;
const TRIANGLES_PER_STEP = 4000;

/** What a vertex carries beside its place, and how many numbers of it. */
const CARRIED = Object.freeze({ uvs: 2, colors: 3, edges: 1 });
/** How often a slab may be cut in half along its edges: 1.6 m come down to 0.4. */
const CUTS = 2;

/**
 * Cuts slabs that do not follow their ground into smaller ones that do: where the middle of one comes nearer to the ground
 * than `low` metres or floats higher than `high` over it. An edge is cut for both its slabs, so none parts from its neighbour.
 *
 * @param {object} buffer changed in place; positions are (x, height, -z)
 * @param {(x: number, z: number) => number} heightAt the drawn ground at plan (x, z)
 */
export function* followGround(buffer, heightAt, { low, high }) {
  const { positions } = buffer, place = (vertex) => [0, 1, 2].map((axis) => positions[vertex * 3 + axis]);
  const over = ([x, y, z]) => y - heightAt(x, -z);
  for (let cut = 0; cut < CUTS; cut += 1) {
    const { indices } = buffer, middles = new Map(), key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
    for (let at = 0; at < indices.length; at += 3) {
      const slab = [0, 1, 2].map((corner) => indices[at + corner]), corners = slab.map(place);
      const strays = ASKED.some((weights) => {
        const gap = over([0, 1, 2].map((axis) => weights.reduce((sum, weight, i) => sum + weight * corners[i][axis], 0)));
        return (gap < low && gap > low - MOST) || (gap > high && gap < high + MOST);
      });
      if (strays) slab.forEach((vertex, corner) => middles.set(key(vertex, slab[(corner + 1) % 3]), -1));
      if (at % (TRIANGLES_PER_STEP * 3) === 0) yield;
    }
    if (middles.size === 0) return;
    const middle = (a, b) => {
      const edge = key(a, b), known = middles.get(edge);
      if (known !== -1) return known;
      const [from, to] = [place(a), place(b)], x = (from[0] + to[0]) / 2, z = (from[2] + to[2]) / 2, made = positions.length / 3;
      positions.push(x, heightAt(x, -z) + (over(from) + over(to)) / 2, z);
      for (const [name, size] of Object.entries(CARRIED)) {
        if (buffer[name]) for (let part = 0; part < size; part += 1) buffer[name].push((buffer[name][a * size + part] + buffer[name][b * size + part]) / 2);
      }
      middles.set(edge, made);
      return made;
    };
    const finer = [];
    for (let at = 0; at < indices.length; at += 3) {
      let slab = [0, 1, 2].map((corner) => indices[at + corner]), halves = slab.map((vertex, corner) => middle(vertex, slab[(corner + 1) % 3]));
      const count = halves.filter((half) => half !== undefined).length;
      // Turned so that the first edge is cut, and with two cuts the third is the whole one.
      while (count > 0 && (halves[0] === undefined || (count === 2 && halves[1] === undefined))) {
        slab = [slab[1], slab[2], slab[0]];
        halves = [halves[1], halves[2], halves[0]];
      }
      const [a, b, c] = slab, [ab, bc, ca] = halves;
      if (count === 0) finer.push(a, b, c);
      else if (count === 1) finer.push(a, ab, c, ab, b, c);
      else if (count === 2) finer.push(ab, b, bc, a, ab, bc, a, bc, c);
      else finer.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      if (at % (TRIANGLES_PER_STEP * 3) === 0) yield;
    }
    buffer.indices = finer;
  }
}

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
