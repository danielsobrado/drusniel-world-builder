import * as THREE from 'three/webgpu';
import { openingOutline } from './openings.js';

const mixOf = (a, b, t) => a + (b - a) * t;

/**
 * One continuous face of cut rock, drawn in the face's own plane and laid onto its host (rockHosts). Every cut
 * joins the next, so the face has no joints: the rock round an opening, the steps of its frame, its reveal.
 */
export class CarvedSkin {
  /** @param {(u: number, v: number, d: number) => {x: number, y: number, z: number}} host */
  constructor(host) {
    this.host = host;
    this.sheets = new Map();
  }

  #sheet(material) {
    if (!this.sheets.has(material)) this.sheets.set(material, { positions: [], tints: [] });
    return this.sheets.get(material);
  }

  /** A triangle of `[u, v, d]` corners, counter-clockwise as one stands before the face. */
  triangle(a, b, c, shade, material = 'carved') {
    const { positions, tints } = this.#sheet(material);
    [a, b, c].forEach(([u, v, d], index) => {
      const { x, y, z } = this.host(u, v, d);
      positions.push(x, y, z);
      const tone = Array.isArray(shade) ? shade[index] : shade;
      tints.push(tone, tone, tone);
    });
  }

  quad(a, b, c, d, shade, material) {
    const [sa, sb, sc, sd] = Array.isArray(shade) ? shade : [shade, shade, shade, shade];
    this.triangle(a, b, c, [sa, sb, sc], material);
    this.triangle(a, c, d, [sa, sc, sd], material);
  }

  /** Plain face from `[u0, v0]` to `[u1, v1]`, split so that it follows a round host. */
  plain([u0, v0], [u1, v1], shadeAt, split = 2) {
    for (let index = 0; index < split; index += 1) {
      const [a, b] = [mixOf(u0, u1, index / split), mixOf(u0, u1, (index + 1) / split)];
      this.quad([a, v0, 0], [b, v0, 0], [b, v1, 0], [a, v1, 0], [shadeAt(v0), shadeAt(v0), shadeAt(v1), shadeAt(v1)]);
    }
  }

  /**
   * A bay of the face with one opening in it, set back through `frames` steps.
   * @param {{ shape: string, at: number, width: number, height: number, foot: number, frames: number, step: number, depth: number }} opening
   *   the clear opening, `at` its middle along the face; `step` metres each frame is wider than the next, `depth` metres to its back
   * @param {{ material: string, shade: number, head: number }} pane what closes it, and its tone at its foot and its head
   */
  bay([u0, v0], [u1, v1], opening, shadeAt, pane) {
    const { shape, at: middle, width, height, foot, frames, step, depth } = opening;
    const outline = (frame) => openingOutline(shape, width + step * 2 * frame, height + step * frame * (foot > 0.2 ? 1.6 : 1), Math.max(v0, v0 + foot - (foot > 0.2 ? step * frame * 0.6 : 0)))
      .map(([u, v]) => [u + middle, v]);
    const rim = outline(frames), split = 2;
    const edge = [
      ...Array.from({ length: split }, (_, i) => [mixOf(u0, u1, i / split), v0]), ...Array.from({ length: split }, (_, i) => [u1, mixOf(v0, v1, i / split)]),
      ...Array.from({ length: split }, (_, i) => [mixOf(u1, u0, i / split), v1]), ...Array.from({ length: split }, (_, i) => [u0, mixOf(v1, v0, i / split)]),
    ];
    this.#pierced(edge, rim, v0, shadeAt);
    // Frame by frame into the rock: a short reveal, then a step inward.
    const reveal = depth * 0.45 / Math.max(1, frames);
    let ring = rim, at = 0;
    for (let frame = frames - 1; frame >= 0; frame -= 1) {
      this.#wall(ring, at, at + reveal, 1 - 0.1 * (frames - frame));
      at += reveal;
      const next = outline(frame);
      this.#step(ring, next, at, 0.92 - 0.12 * (frames - frame));
      ring = next;
    }
    this.#wall(ring, at, depth, 0.5);
    const heights = ring.map(([, v]) => v), low = Math.min(...heights), tall = Math.max(...heights) - low;
    for (let index = 1; index < ring.length - 1; index += 1) {
      const corners = [ring[0], ring[index], ring[index + 1]];
      this.triangle(...corners.map(corner => [...corner, depth]), corners.map(([, v]) => mixOf(pane.shade, pane.head, (v - low) / tall)), pane.material);
    }
  }

  /** The face between a bay's edge and its opening. An opening that stands on the bay's foot is open below. */
  #pierced(edge, hole, foot, shadeAt) {
    const grounded = hole[0][1] <= foot + 1e-6;
    const contour = grounded
      // Along the foot to the opening, over its head, and on: one outline without a hole.
      ? [edge[0], hole.at(-1), ...hole.slice(0, -1).reverse(), ...edge.slice(2)] : edge;
    const holes = grounded ? [] : [[...hole].reverse()];
    const points = [...contour, ...holes.flat()].map(([u, v]) => new THREE.Vector2(u, v));
    const faces = THREE.ShapeUtils.triangulateShape(points.slice(0, contour.length), holes.length ? [points.slice(contour.length)] : []);
    for (const face of faces) {
      let corners = face.map(index => points[index]);
      if (THREE.ShapeUtils.area(corners) < 0) corners = [corners[0], corners[2], corners[1]];
      this.triangle(...corners.map(({ x, y }) => [x, y, 0]), corners.map(({ y }) => shadeAt(y)));
    }
  }

  /** The sides of an opening between two depths, facing into it. */
  #wall(ring, from, to, shade) {
    for (let index = 0; index < ring.length; index += 1) {
      const a = ring[index], b = ring[(index + 1) % ring.length];
      if (Math.abs(a[1] - b[1]) < 1e-6 && index === ring.length - 1 && a[1] < 0.02) continue;
      this.quad([...a, from], [...b, from], [...b, to], [...a, to], [shade, shade, shade * 0.82, shade * 0.82]);
    }
  }

  #step(outer, inner, depth, shade) {
    for (let index = 0; index < outer.length; index += 1) {
      const next = (index + 1) % outer.length;
      this.quad([...outer[index], depth], [...outer[next], depth], [...inner[next], depth], [...inner[index], depth], shade);
    }
  }

  /**
   * Rock left standing proud along a line of `[u, v]` points: a rib, a band, a leg.
   * @param {{ width: number, proud: number, tip?: number, set?: number, shade?: number, material?: string }} options
   *   `tip`: its size at its far end as a share of its near one; `set`: how deep in the face it starts
   */
  ridge(line, { width, proud, tip = 1, set = 0, shade = 1, material = 'carved' }) {
    const last = line.length - 1;
    const sections = line.map(([u, v], index) => {
      const [a, b] = [line[Math.max(0, index - 1)], line[Math.min(last, index + 1)]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, across = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      const size = mixOf(1, tip, index / last), half = width * size / 2;
      const at = (side, out) => [u + across[0] * side * half, v + across[1] * side * half, set - proud * size * out];
      // Sunk foot, chamfered shoulders, narrow face.
      return [at(-1, -0.35), at(-0.62, 1), at(0.62, 1), at(1, -0.35)];
    });
    for (let index = 0; index < last; index += 1) {
      const [a, b] = [sections[index], sections[index + 1]];
      for (const [i, tone] of [[0, 0.8], [1, 1.1], [2, 0.8]]) this.quad(a[i], b[i], b[i + 1], a[i + 1], shade * tone, material);
    }
    for (const [section, flip] of [[sections[0], false], [sections[last], true]]) {
      const [a, b, c, d] = flip ? [...section].reverse() : section;
      this.quad(a, b, c, d, shade * 0.75, material);
    }
  }

  /** A shelf of rock standing out from the face: `[u0, u1]` along it, its top at `v`. */
  shelf([u0, u1], v, { thick, out, shade = 1, split = 3 }) {
    for (let index = 0; index < split; index += 1) {
      const [a, b] = [mixOf(u0, u1, index / split), mixOf(u0, u1, (index + 1) / split)];
      this.quad([a, v, -out], [b, v, -out], [b, v, 0.2], [a, v, 0.2], shade);
      this.quad([a, v - thick, -out], [b, v - thick, -out], [b, v, -out], [a, v, -out], shade * 1.05);
      this.quad([a, v - thick * 2.4, 0.2], [b, v - thick * 2.4, 0.2], [b, v - thick, -out], [a, v - thick, -out], shade * 0.6);
    }
    this.quad([u0, v - thick * 2.4, 0.2], [u0, v - thick, -out], [u0, v, -out], [u0, v, 0.2], shade * 0.8);
    this.quad([u1, v - thick, -out], [u1, v - thick * 2.4, 0.2], [u1, v, 0.2], [u1, v, -out], shade * 0.8);
  }

  /** Carries the face's edge back into the raw rock, so that no seam shows: its two sides and its top. */
  returns([u0, v0], [u1, v1], deep, { sides = true } = {}) {
    if (sides) {
      this.quad([u0, v0, deep], [u0, v0, 0], [u0, v1, 0], [u0, v1, deep], 0.7);
      this.quad([u1, v0, 0], [u1, v0, deep], [u1, v1, deep], [u1, v1, 0], 0.7);
    }
    const split = sides ? 2 : 16;
    for (let index = 0; index < split; index += 1) {
      const [a, b] = [mixOf(u0, u1, index / split), mixOf(u0, u1, (index + 1) / split)];
      this.quad([a, v1, 0], [b, v1, 0], [b, v1 + deep * 0.25, deep], [a, v1 + deep * 0.25, deep], 0.8);
    }
  }

  /** Geometry by material, each with its own baked tint. */
  parts() {
    return [...this.sheets].map(([material, { positions, tints }]) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
      geometry.computeVertexNormals();
      return { material, geometry };
    });
  }
}
