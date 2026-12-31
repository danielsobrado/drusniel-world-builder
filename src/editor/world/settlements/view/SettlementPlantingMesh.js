import { TOWN_PLANTING } from '../TownPlanting.generated.js';

/** Linear colours: leaves from the shaded inside of a plant to its sunlit outside, then wood and blossom. */
const BUSH_LEAF = [[0.03, 0.06, 0.02], [0.11, 0.18, 0.05]];
const VINE_LEAF = [[0.03, 0.07, 0.025], [0.13, 0.21, 0.06]];
const STEM = [0.085, 0.062, 0.042];
const BLOSSOM = [[0.62, 0.5, 0.42], [0.5, 0.17, 0.17], [0.42, 0.34, 0.55]];
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const mix = ([from, to], share) => from.map((value, channel) => value + (to[channel] - value) * share);
const between = (random, from, to) => from + random() * (to - from);
const unit = vector => { const length = Math.hypot(...vector) || 1; return vector.map(value => value / length); };

/** One oval leaf from its foot along `reach`, `side` its half-width; lit by `normal`, so that a plant shades as one mass. */
function leaf(builder, foot, reach, side, normal, colour) {
  // Turned to face the way it is lit from: a double-sided material turns the normals of a back face round.
  const faces = (reach[1] * side[2] - reach[2] * side[1]) * normal[0] + (reach[2] * side[0] - reach[0] * side[2]) * normal[1]
    + (reach[0] * side[1] - reach[1] * side[0]) * normal[2];
  const turn = faces > 0 ? 1 : -1, at = (along, across) => foot.map((value, axis) => value + reach[axis] * along + side[axis] * across * turn);
  // Its two halves, the one a little darker, meet along the midrib.
  builder.smoothQuad(foot, at(0.34, -0.92), at(0.7, -0.74), at(1, 0), normal, normal, normal, normal, colour.map(value => value * 0.88));
  builder.smoothQuad(foot, at(1, 0), at(0.7, 0.74), at(0.34, 0.92), normal, normal, normal, normal, colour);
}

/** A round bush of oval leaves, dark within and at the ground. */
function bush(builder, [width, height], variant, random) {
  const half = width / 2, leaves = Math.round(240 * width);
  for (let index = 0; index < leaves; index += 1) {
    const rise = (index + 0.5) / leaves, turn = index * GOLDEN_ANGLE + random() * 0.5, round = Math.sqrt(1 - (rise * 0.94) ** 2);
    const out = [Math.cos(turn) * round, rise, Math.sin(turn) * round];
    const depth = index % 3 ? between(random, 0.72, 0.9) : between(random, 0.35, 0.65), length = between(random, 0.1, 0.155);
    const foot = [out[0] * half * depth, 0.03 + out[1] * (height - 0.1) * depth, out[2] * half * depth];
    // Laid over the bush like shingles, tips up and a little out, so that its leaves show their faces from every side.
    const reach = unit([out[0] * 0.35 + (random() - 0.5) * 1.3, 0.8 - rise * 0.5 + (random() - 0.5) * 0.5, out[2] * 0.35 + (random() - 0.5) * 1.3]);
    const side = unit([out[1] * reach[2] - out[2] * reach[1], out[2] * reach[0] - out[0] * reach[2], out[0] * reach[1] - out[1] * reach[0]]);
    const light = depth * (0.2 + 0.8 * Math.min(1, foot[1] / height)) * between(random, 0.75, 1.15);
    leaf(builder, foot, reach.map(value => value * length), side.map(value => value * length * 0.4), unit([out[0], out[1] + 0.35, out[2]]), mix(BUSH_LEAF, light));
  }
}

/** A woody stem that forks as it climbs a wall at z = 0, leaves all along it and a few blossoms toward the top. */
function vine(builder, [width, height], variant, random) {
  const half = width / 2, blossom = BLOSSOM[variant % BLOSSOM.length];
  const step = 0.2, keep = x => Math.max(-half + 0.1, Math.min(half - 0.1, x));
  const climb = (startX, startY, top, lean, thick) => {
    let x = startX;
    for (let y = startY; y < top; y += step) {
      const next = keep(x + lean * step + (random() - 0.5) * 0.1), share = y / height, wide = thick * (1 - share * 0.7);
      builder.quad([x - wide, y, 0.03], [x + wide, y, 0.03], [next + wide, y + step, 0.03], [next - wide, y + step, 0.03], STEM);
      const count = share < 0.12 ? 1 : 7;
      for (let index = 0; index < count; index += 1) vineLeaf(next, y + step * random(), share);
      if (share > 0.45 && random() < 0.3) bloom(next, y);
      x = next;
    }
  };
  const vineLeaf = (x, y, share) => {
    const length = between(random, 0.09, 0.15), out = between(random, 0.04, 0.17);
    const foot = [keep(x + (random() - 0.5) * 0.46), Math.min(height - length, y), out];
    const reach = unit([(random() - 0.5) * 1.3, -0.75, between(random, 0.15, 0.6)]).map(value => value * length);
    const side = unit([0.9, (random() - 0.5) * 0.5, (random() - 0.5) * 0.7]).map(value => value * length * 0.42);
    leaf(builder, foot, reach, side, unit([reach[0], 0.35, 1]), mix(VINE_LEAF, (0.25 + out * 3.2) * (0.55 + share * 0.45) * between(random, 0.75, 1.2)));
  };
  const bloom = (x, y) => {
    const [bx, by, bz] = [keep(x + (random() - 0.5) * 0.36), y, 0.18], size = between(random, 0.03, 0.05);
    for (let petal = 0; petal < 3; petal += 1) {
      const turn = petal / 3 * Math.PI, reach = [Math.cos(turn) * size * 2, Math.sin(turn) * size * 2, 0], side = [-Math.sin(turn) * size * 0.6, Math.cos(turn) * size * 0.6, 0];
      leaf(builder, [bx - reach[0] / 2, by - reach[1] / 2, bz + petal * 0.004], reach, side, [0, 0.4, 1], blossom.map(value => value * between(random, 0.85, 1.1)));
    }
  };
  const fork = height * between(random, 0.22, 0.34);
  climb(between(random, -0.08, 0.08), 0, height * 0.97, 0, 0.032);
  climb(0, fork, height * between(random, 0.75, 0.95), half * 0.42, 0.02);
  climb(0, fork * 1.35, height * between(random, 0.7, 0.92), -half * 0.45, 0.02);
}

const FORMS = Object.freeze({ bush, vine });

/** One variant of a plant of config/town-planting.yaml, in the shape its `form` names. */
export function wallPlant(builder, kind, variant, random) {
  const { form, sizes } = TOWN_PLANTING.plants[kind];
  FORMS[form](builder, sizes[variant], variant, random);
}
