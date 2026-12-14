import { Color } from 'three/webgpu';
import { OrganicMeshBuilder, createSeededRng } from './floraMeshPrimitives.js';

const TURN = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const BARK = new Color('#68483c');
const FOLIAGE = new Color('#365e32');
const NEW_LEAF = new Color('#8fb749');
const PINK = new Color('#ea7fad');
const CREAM = new Color('#fff1bd');
const BERRY = new Color('#422242');
const BUD = new Color('#b54582');

function offset([x, y, z], angle, radius, rise) {
  return [x + Math.cos(angle) * radius, y + rise, z + Math.sin(angle) * radius];
}

function rosette(mesh, rng, origin, { count, length, width, pitch, serration = 0 }) {
  const phase = rng() * TURN;
  for (let i = 0; i < count; i++) {
    const size = length * (0.78 + rng() * 0.39);
    mesh.addSculptedLeaf({
      origin, yaw: phase + i * GOLDEN_ANGLE, pitch: pitch + rng() * 0.62,
      length: size, width: width * size / length, arch: size * 0.22, cup: width * 0.12,
      roll: (rng() - 0.5) * 0.68, serration, segments: 6,
      colorBase: FOLIAGE, colorTip: NEW_LEAF.clone().multiplyScalar(0.52 + rng() * 0.6),
    });
  }
}

export function createDeciduousBrambleArch() {
  const mesh = new OrganicMeshBuilder();
  const rng = createSeededRng(602);
  for (let i = 0; i < 8; i++) {
    const yaw = i * GOLDEN_ANGLE;
    const reach = 0.29 + rng() * 0.26;
    const height = 0.21 + rng() * 0.17;
    const points = [], radii = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const node = offset([0, -0.02, 0], yaw + t * 0.38, reach * t, height * Math.sin(t * Math.PI * 0.88));
      points.push(node);
      radii.push(0.012 - t * 0.009);
      if (!k) continue;
      rosette(mesh, rng, node, { count: 4, length: 0.126, width: 0.071, pitch: -0.18, serration: 0.16 });
      if (k === 4) {
        for (let j = 0; j < 4; j++) {
          mesh.addBlob({
            center: offset(node, j * GOLDEN_ANGLE, 0.013, -0.009 * j),
            radiusX: 0.016, radiusY: 0.022, radiusZ: 0.016, rings: 3, sides: 6, colorBase: BERRY, colorTop: BUD,
          });
        }
      }
    }
    mesh.addTube(points, radii, 5, { colorBase: BARK, colorTip: FOLIAGE });
  }
  return mesh.build();
}

export function createDeciduousRhododendronClump() {
  const mesh = new OrganicMeshBuilder();
  const rng = createSeededRng(603);
  for (let i = 0; i < 10; i++) {
    const yaw = i * GOLDEN_ANGLE;
    const reach = 0.1 + 0.22 * Math.sqrt(i / 9);
    const height = 0.56 - 0.028 * i + rng() * 0.08;
    const base = offset([0, -0.025, 0], yaw, 0.065, 0);
    const branch = offset(base, yaw + 0.23, reach * 0.63, height * 0.52);
    const tip = offset(base, yaw, reach, height);
    mesh.addTube([base, branch, tip], [0.019, 0.013, 0.006], 6, { colorBase: BARK, colorTip: FOLIAGE });
    rosette(mesh, rng, branch, { count: 8, length: 0.19, width: 0.078, pitch: -0.31 });
    rosette(mesh, rng, tip, { count: 9, length: 0.18, width: 0.072, pitch: -0.24 });
    if (i % 3 === 1) continue;
    for (let j = 0; j < 6; j++) {
      const angle = yaw + j * GOLDEN_ANGLE;
      const center = offset(tip, angle, j * 0.013, 0.093 - j * 0.009);
      mesh.addTube([tip, center], [0.005, 0.003], 4, { colorBase: FOLIAGE, colorTip: BUD });
      mesh.addBlossom({
        center, radius: 0.043 + rng() * 0.013, petals: 5, cupDepth: 0.025,
        tilt: [Math.sin(angle) * 0.86, 0, -Math.cos(angle) * 0.86],
        colorPetal: PINK.clone().lerp(BUD, rng() * 0.65), colorCore: CREAM,
      });
    }
  }
  return mesh.build();
}

function addBell(mesh, start, yaw, size) {
  const first = mesh.positions.length / 3;
  const rings = [0.006, 0.021, 0.024, 0.026];
  const sides = 10;
  for (let k = 0; k < rings.length; k++) {
    const t = k / (rings.length - 1);
    const center = offset(start, yaw, t * 0.07 * size, -t * t * 0.036 * size);
    for (let i = 0; i < sides; i++) {
      const angle = i * TURN / sides;
      const r = rings[k] * size;
      const lip = k === rings.length - 1 && i % 2 ? 0.008 * size : 0;
      const point = offset(center, yaw + Math.PI / 2, Math.cos(angle) * r, Math.sin(angle) * r - lip);
      mesh.vertex(...offset(point, yaw, lip, 0), BUD.clone().lerp(PINK, t).lerp(CREAM, lip ? 0.46 : 0), i / sides, t);
    }
  }
  mesh.connectGrid(first, rings.length, sides);
}

export function createDeciduousFoxgloveSpire() {
  const mesh = new OrganicMeshBuilder();
  const rng = createSeededRng(604);
  for (let i = 0; i < 3; i++) {
    const base = offset([0, 0.014, 0], i * GOLDEN_ANGLE, 0.072, 0);
    const height = 0.74 - i * 0.115;
    const stem = t => offset(base, i * GOLDEN_ANGLE + t * 0.55, 0.094 * t, height * t);
    mesh.addTube([stem(-0.06), stem(0.33), stem(0.68), stem(1)], [0.012, 0.009, 0.006, 0.003], 6,
      { colorBase: FOLIAGE, colorTip: NEW_LEAF });
    rosette(mesh, rng, base, { count: 10, length: 0.225, width: 0.083, pitch: 0.04, serration: 0.08 });
    rosette(mesh, rng, stem(0.19), { count: 6, length: 0.136, width: 0.059, pitch: 0.16 });
    for (let k = 0; k < 15; k++) {
      const t = k / 15;
      const node = stem(0.39 + 0.61 * t);
      const yaw = 1.48 + Math.sin(k * GOLDEN_ANGLE) * 1.33 + i * 0.56;
      addBell(mesh, node, yaw, 1.18 - t * t * 0.76);
    }
    mesh.addBlob({ center: stem(1), radiusX: 0.012, radiusY: 0.022, radiusZ: 0.012, colorBase: FOLIAGE, colorTop: PINK });
  }
  return mesh.build();
}
