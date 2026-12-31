import { Color } from 'three/webgpu';
import { OrganicMeshBuilder, createSeededRng } from './floraMeshPrimitives.js';

/** The two flowers of the House Lab's meadow: camomile in drifts, and spires of drooping bells. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const LEAF = new Color('#4b6e35');
const LEAF_TIP = new Color('#7c9f52');
const PETAL = new Color('#f1ecdd');
const POLLEN = new Color('#d99a24');
const BELL = Object.freeze([new Color('#6d5aa0'), new Color('#a391cf')]);
const BUD = new Color('#8b9a68');

const aside = ([x, y, z], angle, radius, rise = 0) => [x + Math.cos(angle) * radius, y + rise, z + Math.sin(angle) * radius];

function leaves(mesh, rng, origin, count, length, width) {
  for (let i = 0; i < count; i += 1) {
    mesh.addSculptedLeaf({
      origin, yaw: i * GOLDEN_ANGLE + rng() * 0.4, pitch: 0.3 + rng() * 0.6, roll: (rng() - 0.5) * 0.4,
      length: length * (0.8 + rng() * 0.35), width, arch: length * 0.24, cup: 0.008, segments: 4, colorBase: LEAF, colorTip: LEAF_TIP,
    });
  }
}

/** A loose patch of camomile, each head a golden dome in a ring of pale petals turned a little to one side. */
function createCamomileDrift() {
  const mesh = new OrganicMeshBuilder(), rng = createSeededRng(411);
  for (let i = 0; i < 11; i += 1) {
    const turn = i * GOLDEN_ANGLE, foot = aside([0, 0, 0], turn, 0.075 * Math.sqrt(i)), height = 0.24 + rng() * 0.16;
    const head = aside(foot, turn + rng(), 0.03 + rng() * 0.03, height);
    leaves(mesh, rng, foot, 5, 0.13, 0.016);
    mesh.addTube([[foot[0], -0.02, foot[2]], aside(foot, turn, 0.012, height * 0.55), head], [0.006, 0.005, 0.004], 5, { colorBase: LEAF, colorTip: LEAF_TIP });
    mesh.addBlossom({ center: head, radius: 0.04 + rng() * 0.012, petals: 9, tilt: [(rng() - 0.5) * 0.7, 0, (rng() - 0.5) * 0.7], colorPetal: PETAL, colorCore: POLLEN, cupDepth: 0.006 });
    mesh.addBlob({ center: aside(head, 0, 0, 0.004), radiusX: 0.014, radiusY: 0.011, radiusZ: 0.014, rings: 4, sides: 8, colorBase: POLLEN, colorTop: POLLEN });
  }
  return mesh.build();
}

/** A bell hung from its stem: broad at the mouth, which looks out and down. */
function addBell(mesh, node, yaw, size, tone) {
  const colour = BELL[0].clone().lerp(BELL[1], tone), at = (out, rise) => aside(node, yaw, out * size, rise * size);
  mesh.addTube([at(0.05, 0.1), at(0.3, 0.14), at(0.62, -0.1), at(0.86, -0.5), at(0.98, -0.78)], [0.07, 0.24, 0.32, 0.35, 0.46].map(radius => radius * size), 7,
    { colorBase: colour.clone().multiplyScalar(0.72), colorTip: colour, capEnd: false });
}

/** Five slender stems with bells in loose whorls, smaller and paler toward the green buds at the top. */
function createBellSpireClump() {
  const mesh = new OrganicMeshBuilder(), rng = createSeededRng(412);
  for (let i = 0; i < 5; i += 1) {
    const turn = i * GOLDEN_ANGLE + 0.4, foot = aside([0, 0, 0], turn, 0.05 * Math.sqrt(i)), height = 0.66 - i * 0.055 + rng() * 0.05;
    const stem = t => aside(foot, turn + t * 0.4, 0.07 * t * t + 0.02 * t, height * t);
    mesh.addTube([stem(-0.04), stem(0.35), stem(0.7), stem(1)], [0.009, 0.007, 0.005, 0.0025], 6, { colorBase: LEAF, colorTip: LEAF_TIP });
    leaves(mesh, rng, foot, 7, 0.19, 0.034);
    for (let tier = 0; tier < 7; tier += 1) {
      const t = tier / 6, count = tier >= 5 ? 3 : 4;
      for (let side = 0; side < count; side += 1) {
        addBell(mesh, stem(0.36 + t * 0.54 + (side % 2) * 0.018), side / count * Math.PI * 2 + tier * 1.18 + i, 0.062 * (1 - t * 0.5), t * 0.8 + rng() * 0.2);
      }
    }
    mesh.addBlob({ center: stem(0.99), radiusX: 0.01, radiusY: 0.024, radiusZ: 0.01, rings: 4, sides: 6, colorBase: BUD, colorTop: BELL[0] });
  }
  return mesh.build();
}

/** They stand in the biomes of `meadowFlowerBiomes` (config/labs.yaml) out of `tileIds`. */
export const MEADOW_FLOWERS = Object.freeze([
  { id: 'meadow_camomile_drift', tileIds: [4, 6, 14], paletteTileId: 4, kind: 'blossom', motionProfile: 'flexible-stem', height: 0.42, weight: 1.6, conform: true, createGeometry: createCamomileDrift },
  { id: 'meadow_bell_spires', tileIds: [4, 6, 14], paletteTileId: 4, kind: 'blossom', motionProfile: 'flexible-stem', height: 0.7, weight: 1.3, conform: true, createGeometry: createBellSpireClump },
]);
