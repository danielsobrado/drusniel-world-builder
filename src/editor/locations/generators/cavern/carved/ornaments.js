/**
 * The marks each people leaves on its walls, as rock left standing or a line of light let into it, given as parts:
 * a `ridge` along a line, a `shelf` standing out, a `bed` to plant. Parts made `before` the windows take their place
 * first and the windows make do with the rest; parts made `after` see the windows there are. A `light` part gives way
 * to every opening and takes nobody's place; one that `guards` stands before a window on purpose; a `walk` can be stood on, and gets a door.
 */
const ridge = (line, look) => ({ form: 'ridge', line, ...look });
const shelf = (span, v, look) => ({ form: 'shelf', span, v, ...look });
/** How far down the wall a shelf's underside runs, as a share of its thickness (CarvedSkin.shelf). */
const UNDERSIDE = 2.4;

/** The room a part takes on the face (faceShapes). */
export function shapeOf({ form, line, span, v, width, thick, at }) {
  if (form === 'ridge') return { line, half: width / 2 };
  if (form === 'shelf') return { box: [span[0], v - thick * UNDERSIDE, span[1], v] };
  return { box: [at[0] - 0.3, at[1] + 0.05, at[0] + 0.3, at[1] + 0.3] };
}

/** Edges between bays; on a face that runs round, its two ends are one. */
const ribs = ({ edges, closed }) => (closed ? edges.slice(0, -1) : edges);
const floors = ({ storeys }, from = 1, to = storeys - 1) => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

/** A walk along the first floor, as wide as the face. */
export const galleryOf = ({ width, storey }) => shelf([-width / 2, width / 2], storey + 0.05, { thick: 0.2, out: 1.1, shade: 1.04, split: 6 });

export const ORNAMENTS = Object.freeze({
  /** Slender ribs between the bays, running up past the face to needle tips. */
  needles: {
    before: (face, random) => ribs(face).flatMap((u) => {
      const { width, height } = face, over = 0.7 + (1 - Math.abs(u) / (width / 2 + 0.01)) * 1.1 + random() * 0.5;
      return [ridge([[u, -0.1], [u, height * 0.5], [u, height]], { width: 0.34, proud: 0.3, tip: 0.8, shade: 1.06 }),
        ridge([[u, height - 0.05], [u, height + over]], { width: 0.28, proud: 0.26, tip: 0.06, shade: 1.1 })];
    }),
  },

  /** Pale script let into the jambs of the door and, over it, a row of short strokes. */
  script: {
    after({ door: [width, height], storeys, storey }, random) {
      const stroke = (line, size) => ridge(line, { width: size, proud: 0.02, set: -0.005, material: 'line', light: true }), parts = [];
      for (const side of [-1, 1]) {
        const u = side * (width / 2 + 0.5);
        for (let v = 0.45; v < height * 0.86; v += 0.36) parts.push(stroke([[u, v], [u, v + 0.16 + random() * 0.14]], 0.07));
      }
      for (const level of floors({ storeys }).filter(level => level % 2)) {
        for (let u = -width * 0.9; u <= width * 0.9; u += 0.3) parts.push(stroke([[u, storey * level - 0.12], [u + 0.14, storey * level - 0.12]], 0.06));
      }
      return parts;
    },
  },

  /** A web over the door, as high as the next floor: threads of stone out from its head, and rings across them. */
  web: {
    before({ door: [width, height, rim], storey, storeys, height: top, gallery }) {
      // From the corner of the door's frame to a little over the next floor, below its windows; a gallery stops it short.
      const hub = [0, height * 0.62], near = Math.hypot(width / 2 + rim, height + rim - hub[1]) + 0.08, threads = 9;
      const far = Math.max(near + (gallery ? 0.1 : 0.35), Math.min(width * 0.5 + 2.3, (gallery ? storey - 0.5 : storeys > 1 ? storey + 0.4 : top - 0.1) - hub[1]));
      // A house of one floor has its windows beside the door, so the web keeps over it.
      const lean = storeys > 1 ? 0.04 : 0.28;
      const at = (index, radius) => {
        const angle = Math.PI * (lean + (1 - 2 * lean) * index / (threads - 1));
        return [hub[0] + Math.cos(angle) * radius, hub[1] + Math.sin(angle) * radius ];
      };
      const parts = Array.from({ length: threads }, (_, index) => ridge([at(index, near), at(index, far)], { width: 0.13, proud: 0.2, tip: 0.5, shade: 1.12 }));
      for (const share of [0.3, 0.62, 0.92]) {
        const radius = near + (far - near) * share, sag = 1 - 0.07 * share;
        // Each ring sags between its threads.
        const line = Array.from({ length: threads * 2 - 1 }, (_, step) => (step % 2 ? at(step / 2, radius * sag) : at(step / 2, radius)));
        parts.push(ridge(line, { width: 0.07, proud: 0.14, shade: 1.1 }));
        if (share === 0.62) parts.push(ridge(line, { width: 0.03, proud: 0.02, set: -0.14, material: 'line' }));
      }
      return parts;
    },
  },

  /** Great jointed legs of rock that clasp the face from its crown to the ground. */
  legs: {
    before({ width, height, closed }) {
      const reach = closed ? width * 0.205 : width / 2 + 0.06, sides = closed ? [[0, -1], [0, 1], [width / 2, -1], [width / 2, 1]] : [[0, -1], [0, 1]];
      return sides.map(([turn, side]) => ridge(
        [[0.3, height + 0.5], [0.72, height * 0.93], [1, height * 0.7], [1.02, height * 0.36], [0.94, -0.1]].map(([out, v]) => [turn + side * reach * out, v]),
        { width: 0.56, proud: 0.62, tip: 0.42, shade: 1.02 },
      ));
    },
  },

  /** Heavy bands at every floor, as wide as the face; a gallery is its own. */
  bands: {
    before: (face) => floors(face, face.gallery ? 2 : 1, face.storeys).map(level => shelf([-face.width / 2, face.width / 2], face.storey * level + 0.16, { thick: 0.2, out: 0.2, shade: 1.06, split: 16 })),
  },

  /** A fighting gallery under the brow: corbels, and a walk standing out over them. */
  gallery: {
    before({ width, height, edges }) {
      const count = (edges.length - 1) * 3, corbels = Array.from({ length: count }, (_, index) => -width / 2 + width * (index + 0.5) / count);
      return [...corbels.map(u => shelf([u - 0.16, u + 0.16], height - 0.45, { thick: 0.3, out: 0.5, shade: 0.92, split: 1 })),
        shelf([-width / 2, width / 2], height + 0.1, { thick: 0.5, out: 0.62, shade: 1.04, split: 16 })];
    },
  },

  /** Iron before every window over the street. */
  bars: {
    after: ({ bays, storey }) => bays.flatMap(({ opening }) => (opening?.kind === 'window' && opening.v > storey
      ? [-0.1, 0.1].map(shift => ({ ...ridge([[opening.u + shift, opening.v - 0.06], [opening.u + shift, opening.v + opening.height * 0.94]], { width: 0.05, proud: 0.05, set: 0.14, material: 'iron' }), guards: true }))
      : [])),
  },

  /** Planted balconies on the upper floors. */
  balconies: {
    before(face, random) {
      const { storey, edges, closed } = face, count = edges.length - 1, middle = (count - 1) / 2, parts = [];
      for (const level of floors(face)) {
        // Whole bays, so that a balcony ends between windows: every other floor a narrower one, sometimes off the middle.
        const beside = Math.max(0, middle - (level % 2)), shift = beside < middle && random() < 0.4 ? 1 : 0;
        const inset = beside === middle && !closed ? 0.1 : 0.05, span = [edges[middle - beside + shift] + inset, edges[middle + beside + shift + 1] - inset], v = storey * level + 0.05;
        parts.push(shelf(span, v, { thick: 0.18, out: 0.95, shade: 1.04, split: 8, walk: true }));
      }
      return parts;
    },
    after: ({ parts }) => parts.filter(({ walk }) => walk).flatMap(({ span: [from, to], v }) => (
      Array.from({ length: Math.floor((to - from - 0.6) / 0.8) + 1 }, (_, index) => ({ form: 'bed', at: [from + 0.3 + index * 0.8, v, -0.6], light: true })))),
  },

  /** Square piers between the bays, each on a base and under a cap. */
  piers: {
    before: (face) => ribs(face).flatMap((u) => {
      const { height, width } = face, reach = width / 2, hold = (half) => [Math.max(-reach - 0.1, u - half), Math.min(reach + 0.1, u + half)];
      return [ridge([[u, -0.1], [u, height * 0.5], [u, height - 0.3]], { width: 0.46, proud: 0.3, shade: 1.04 }),
        shelf(hold(0.34), 0.42, { thick: 0.2, out: 0.44, shade: 1, split: 1 }), shelf(hold(0.34), height - 0.28, { thick: 0.16, out: 0.46, shade: 1.06, split: 1 })];
    }),
  },

  /** A great lintel over the door, stepped twice, with a boss at its middle. */
  lintel: {
    before: ({ door: [width, height, rim] }) => [[0.3, 0.3, 0.3], [0.62, 0.62, 0.42]].map(([over, beyond, out]) => (
      shelf([-width / 2 - rim - beyond, width / 2 + rim + beyond], height + rim + over, { thick: 0.24, out, shade: 1.06, split: 2 }))),
  },

  /** Chevrons cut along the wall under the brow, and at the first floor. */
  chevrons: {
    after: ({ width, height }) => {
      const count = Math.max(4, Math.round(width / 0.62)), step = width / count;
      return [ridge(Array.from({ length: count * 2 + 1 }, (_, index) => [-width / 2 + step * index / 2, height - 0.46 + (index % 2 ? 0.14 : -0.14)]), { width: 0.1, proud: 0.09, shade: 1.12 })];
    },
  },

  /** Bronze let into the wall either side of the door: a stepped key, as tall as the door. */
  inlay: {
    after: ({ door: [width, height, rim] }) => [-1, 1].map((side) => {
      const u = width / 2 + rim + 0.24, line = [[u, height * 0.3], [u, height * 0.86], [u + 0.24, height * 0.86], [u + 0.24, height * 0.7], [u + 0.12, height * 0.7]];
      return { ...ridge(line.map(([across, v]) => [side * across, v]), { width: 0.12, proud: 0.015, set: -0.005, material: 'bronze' }), light: true };
    }),
  },

  /** A cornice of three courses, each further out, over a row of blocks. */
  cornice: {
    before({ width, height }) {
      const count = Math.round(width / 0.75), half = width / 2;
      return [...Array.from({ length: count }, (_, index) => -half + width * (index + 0.5) / count).map((u) => shelf([u - 0.15, u + 0.15], height - 0.02, { thick: 0.14, out: 0.3, shade: 0.94, split: 1 })),
        shelf([-half, half], height + 0.16, { thick: 0.16, out: 0.36, shade: 1.04, split: 6 }), shelf([-half, half], height + 0.36, { thick: 0.18, out: 0.52, shade: 1.08, split: 6 })];
    },
  },

  /** A moulded brow the width of the face. */
  brow: {
    before: ({ width, height }) => [shelf([-width / 2, width / 2], height + 0.05, { thick: 0.16, out: 0.42, shade: 1.08, split: 16 }),
      shelf([-width / 2, width / 2], height - 0.22, { thick: 0.1, out: 0.2, shade: 1, split: 16 })],
  },
});

export const ORNAMENT_NAMES = Object.freeze(Object.keys(ORNAMENTS));
