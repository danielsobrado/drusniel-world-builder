/**
 * The marks each people leaves on its walls, as rock left standing or a line of light let into it. Each takes
 * the skin, how the face was divided (carveFacade) and the city's random numbers.
 */
const onBays = ({ bays, bay, width }, visit, { edges = true } = {}) => {
  for (let index = edges ? 0 : 1; index <= (edges ? bays : bays - 1); index += 1) visit(-width / 2 + bay * index, index);
};
/** Ribs at both ends of a face that runs round would stand in one place. */
const seam = ({ closed, bays }, index) => closed && index === bays;

export const ORNAMENTS = Object.freeze({
  /** Slender ribs between the bays, running up past the face to needle tips. */
  needles(skin, face, random) {
    onBays(face, (u, index) => {
      if (seam(face, index)) return;
      const middle = 1 - Math.abs(u) / (face.width / 2 + 0.01), over = 0.7 + middle * 1.1 + random() * 0.5;
      skin.ridge([[u, -0.1], [u, face.height * 0.5], [u, face.height]], { width: 0.34, proud: 0.3, tip: 0.8, shade: 1.06 });
      skin.ridge([[u, face.height - 0.05], [u, face.height + over]], { width: 0.28, proud: 0.26, tip: 0.06, shade: 1.1 });
    });
  },

  /** Pale script let into the jambs of the door and, over it, a row of short strokes. */
  script(skin, { door: [width, height], storeys, storey }, random) {
    for (const side of [-1, 1]) {
      const u = side * (width / 2 + 0.62);
      for (let v = 0.45; v < height * 0.86; v += 0.36) {
        skin.ridge([[u, v], [u, v + 0.16 + random() * 0.14]], { width: 0.07, proud: 0.02, set: -0.005, material: 'line' });
      }
    }
    for (let level = 1; level < storeys; level += 2) {
      const v = storey * level - 0.12;
      for (let u = -width * 0.9; u <= width * 0.9; u += 0.3) skin.ridge([[u, v], [u + 0.14, v]], { width: 0.06, proud: 0.02, set: -0.005, material: 'line' });
    }
  },

  /** A web over the door: threads of stone out from its head, and rings across them. */
  web(skin, { door: [width, height], storey, height: top }) {
    const hub = [0, height * 0.62], near = width * 0.5 + 0.5, far = Math.min(width * 0.5 + 2.3, top - hub[1] - 0.2), threads = 9;
    const at = (index, radius) => {
      const angle = Math.PI * (0.04 + 0.92 * index / (threads - 1));
      return [hub[0] + Math.cos(angle) * radius, hub[1] + Math.sin(angle) * radius * (storey > 3 ? 1.06 : 1)];
    };
    for (let index = 0; index < threads; index += 1) skin.ridge([at(index, near), at(index, far)], { width: 0.13, proud: 0.2, tip: 0.5, shade: 1.12 });
    for (const share of [0.3, 0.62, 0.92]) {
      const radius = near + (far - near) * share;
      // Each ring sags between its threads.
      const line = Array.from({ length: threads * 2 - 1 }, (_, step) => (step % 2 ? at(step / 2, radius * 0.955) : at(step / 2, radius)));
      skin.ridge(line, { width: 0.07, proud: 0.14, shade: 1.1 });
      if (share === 0.62) skin.ridge(line, { width: 0.03, proud: 0.02, set: -0.14, material: 'line' });
    }
  },

  /** Great jointed legs of rock that clasp the face from its crown to the ground. */
  legs(skin, { width, height, closed }) {
    const reach = closed ? width * 0.25 : width / 2 - 0.25, pairs = closed ? 4 : 2;
    for (let pair = 0; pair < pairs; pair += 1) {
      const side = pair % 2 ? 1 : -1, turn = closed && pair > 1 ? width / 2 : 0, out = reach * (closed ? 0.82 : 1);
      skin.ridge([[turn + side * out * 0.3, height + 0.5], [turn + side * out * 0.72, height * 0.93], [turn + side * out, height * 0.7], [turn + side * out * 1.02, height * 0.36], [turn + side * out * 0.94, -0.1]],
        { width: 0.62, proud: 0.62, tip: 0.42, shade: 1.02 });
    }
  },

  /** Heavy bands at every floor, as wide as the face. */
  bands(skin, { width, storey, storeys }) {
    for (let level = 1; level <= storeys; level += 1) skin.shelf([-width / 2, width / 2], storey * level + 0.16, { thick: 0.24, out: 0.2, shade: 1.06, split: 16 });
  },

  /** A fighting gallery under the brow: corbels, and a walk standing out over them. */
  gallery(skin, { width, height, bays }) {
    const count = bays * 3;
    for (let index = 0; index < count; index += 1) {
      const u = -width / 2 + width * (index + 0.5) / count;
      skin.shelf([u - 0.16, u + 0.16], height - 0.75, { thick: 0.34, out: 0.5, shade: 0.92, split: 1 });
    }
    skin.shelf([-width / 2, width / 2], height + 0.1, { thick: 0.8, out: 0.62, shade: 1.04, split: 16 });
  },

  /** Iron across the windows of every floor. */
  bars(skin, { width, storey, storeys, bay, bays }) {
    for (let level = 1; level < storeys; level += 1) {
      for (let index = 0; index < bays; index += 1) {
        const u = -width / 2 + bay * (index + 0.5);
        for (const shift of [-0.1, 0.1]) skin.ridge([[u + shift, storey * level + 0.3], [u + shift, storey * (level + 1) - 0.4]], { width: 0.05, proud: 0.05, set: 0.14, material: 'iron' });
      }
    }
  },

  /** Planted balconies on the upper floors; what grows on them is drawn where `beds` says. */
  balconies(skin, { width, storey, storeys, bay, bays }, random) {
    for (let level = 1; level < storeys; level += 1) {
      const wide = Math.max(1, bays - 2 * (level % 2)), shift = bays > 3 && random() < 0.4 ? bay : 0;
      const half = Math.min(width / 2 - 0.1, wide * bay / 2 - 0.15);
      const [from, to] = [Math.max(-width / 2 + 0.1, shift - half), Math.min(width / 2 - 0.1, shift + half)], top = storey * level + 0.42;
      skin.shelf([from, to], top, { thick: 0.5, out: 0.85, shade: 1.04, split: 8 });
      for (let u = from + 0.5; u < to - 0.3; u += 1.15) (skin.beds ??= []).push([u, top, -0.5]);
    }
  },

  /** A moulded brow the width of the face. */
  brow(skin, { width, height }) {
    skin.shelf([-width / 2, width / 2], height + 0.05, { thick: 0.2, out: 0.42, shade: 1.08, split: 16 });
    skin.shelf([-width / 2, width / 2], height - 0.3, { thick: 0.14, out: 0.2, shade: 1, split: 16 });
  },
});

export const ORNAMENT_NAMES = Object.freeze(Object.keys(ORNAMENTS));
