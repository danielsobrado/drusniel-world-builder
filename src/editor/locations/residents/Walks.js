/** Metres between the points of a way; light is read at them, so they lie closer than walking needs. */
const PACE = 1.5;

const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The ways people take through a place: points on its floor and what each is joined to. Only ground the player could
 * walk too is ever added.
 */
export class Walks {
  /** @param {import('../LocationNav.js').LocationNav} nav */
  constructor(nav) {
    this.nav = nav;
    /** @type {{ x: number, y: number, z: number }[]} */
    this.points = [];
    /** @type {number[][]} */
    this.links = [];
    /** Points off the streets, where two cannot pass. */
    this.narrow = new Set();
  }

  #ground(at) {
    return this.nav.standAt(at.x, at.z, at.y + 0.3);
  }

  /** The nearest point to a place on the same floor, within `reach` metres; -1 where there is none. */
  nearest(at, reach = Infinity) {
    let best = -1, distance = reach;
    for (const [index, point] of this.points.entries()) {
      if (Math.abs(point.y - at.y) > 1) continue;
      const away = apart(point, at);
      if (away < distance) { best = index; distance = away; }
    }
    return best;
  }

  /** A point on the ground at a place; -1 where one cannot stand. */
  add(at) {
    const y = this.#ground(at);
    if (y === null) return -1;
    this.points.push({ x: at.x, y, z: at.z });
    return this.links.push([]) - 1;
  }

  /** Joins two points if one can walk straight from one to the other. */
  join(a, b) {
    if (a < 0 || b < 0 || a === b || this.links[a].includes(b)) return false;
    const from = this.points[a], to = this.points[b], steps = Math.max(1, Math.ceil(apart(from, to) / 0.25));
    for (let step = 1; step < steps; step += 1) {
      const t = step / steps;
      if (this.#ground({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t }) === null) return false;
    }
    this.links[a].push(b);
    this.links[b].push(a);
    return true;
  }

  /** Lays a straight way through `stops`, shares of it from 0 to 1 where others meet it. */
  lay(from, to, stops, weld) {
    const length = apart(from, to), marks = [...new Set([0, ...stops, 1])].sort((a, b) => a - b);
    let last = -1;
    for (const [index, mark] of marks.entries()) {
      const before = marks[index - 1] ?? mark, parts = Math.max(1, Math.ceil((mark - before) * length / PACE));
      for (let part = index ? 1 : parts; part <= parts; part += 1) {
        const t = before + (mark - before) * part / parts;
        const at = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
        const near = this.nearest(at, weld), next = near >= 0 ? near : this.add(at);
        this.join(last, next);
        last = next;
      }
    }
  }

  /** Leads on from a point to places off the ways; returns the last, or -1 if one cannot get there. */
  lead(from, places) {
    let last = from;
    const { length } = this.points;
    for (const place of places) {
      const next = this.add(place);
      if (!this.join(last, next)) {
        // Take back what was begun.
        this.points.length = this.links.length = length;
        this.links.forEach((links, index) => { this.links[index] = links.filter((to) => to < length); });
        return -1;
      }
      last = next;
    }
    for (let index = length; index < this.points.length; index += 1) this.narrow.add(index);
    return last;
  }

  /** The shortest way from every point to `to`: for each, the next point on it, or -1 where none leads there. */
  towards(to) {
    const next = new Array(this.points.length).fill(-1), far = new Array(this.points.length).fill(Infinity), queue = [to];
    next[to] = to;
    far[to] = 0;
    // All links are about as long, so going on from each point as it is reached, and again when it is bettered, is quick.
    for (let turn = 0; turn < queue.length; turn += 1) {
      const here = queue[turn];
      for (const link of this.links[here]) {
        const distance = far[here] + apart(this.points[here], this.points[link]);
        if (distance >= far[link] - 1e-9) continue;
        far[link] = distance;
        next[link] = here;
        queue.push(link);
      }
    }
    return next;
  }
}
