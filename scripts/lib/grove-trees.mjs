import { Document } from '@gltf-transform/core';
import { findSpecies } from '@drusniel/procedural-valleys';
import sharp from 'sharp';
import { Matrix4, Vector3 } from 'three';
import { createSeededRng } from '../../src/sim/util/seededRng.js';
import { addTreePart, barkPicture } from './valleys-trees.mjs';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const UP = new Vector3(0, 1, 0);
const METRES_PER_BARK = 1.6;
/** The four sprigs of the picture as [left, top], in halves of it. */
const CELLS = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]];
/** Share of the picture kept clear at a sprig's edge, so that neighbours do not bleed in when it is made smaller. */
const CELL_MARGIN = 0.012;

const between = (random, [from, to]) => from + random() * (to - from);
const hexToRgb = hex => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16));

/** One pointed leaf from its foot at x, y, with a pale midrib. */
function leaf(random, { shade, light }, x, y, angle, length, width, sun) {
  const tone = shade.map((value, channel) => value + (light[channel] - value) * Math.min(1, sun));
  const rgb = gain => `rgb(${tone.map(value => Math.round(Math.min(255, value * gain))).join()})`;
  const [l, w, id] = [length, width, `g${Math.floor(random() * 1e9)}`];
  return `<g transform="translate(${x} ${y}) rotate(${angle * 180 / Math.PI})">
    <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${l}" y2="0"><stop stop-color="${rgb(0.78)}"/><stop offset="0.65" stop-color="${rgb(1)}"/><stop offset="1" stop-color="${rgb(1.08)}"/></linearGradient>
    <path fill="url(#${id})" d="M0 0C${l * 0.24} ${-w * 0.96} ${l * 0.72} ${-w * 0.78} ${l} 0C${l * 0.72} ${w * 0.78} ${l * 0.24} ${w * 0.96} 0 0Z"/>
    <path stroke="${rgb(1.2)}" stroke-opacity="0.45" stroke-width="${w * 0.08}" stroke-linecap="round" d="M${l * 0.08} 0H${l * 0.86}"/></g>`;
}

/** A leafy twig in a square of `size`: shaded leaves behind, pairs along the stem, sunlit ones at its end. */
function sprig(seed, size, colours, { back, pairs, front }) {
  const random = createSeededRng(seed).nextFloat, tilt = (random() - 0.5) * 0.24, half = size / 2, parts = [];
  parts.push(`<path fill="none" stroke="${colours.twig}" stroke-width="${size * 0.018}" stroke-linecap="round" d="M${half - size * 0.04} ${size * 0.94}Q${half + size * tilt * 0.4} ${half} ${half + size * tilt} ${size * 0.09}"/>`);
  for (let i = 0; i < back; i += 1) {
    const angle = i * GOLDEN_ANGLE + random() * 0.55, away = size * (0.04 + 0.2 * Math.sqrt((i + 0.5) / back)) * 0.72;
    const length = size * between(random, [0.24, 0.33]);
    parts.push(leaf(random, colours, half + Math.cos(angle) * away, half + Math.sin(angle) * away, angle + (random() - 0.5) * 0.35, length, length * between(random, [0.36, 0.46]), between(random, [0, 0.3])));
  }
  for (let i = 0; i < pairs; i += 1) {
    const t = 0.16 + (i / (pairs - 1)) * 0.66, taper = 1 - Math.abs(t - 0.48) * 0.42;
    for (const side of [-1, 1]) {
      const angle = (side < 0 ? Math.PI + 0.42 : -0.42) + (random() - 0.5) * 0.32 - side * t * 0.28, length = size * between(random, [0.29, 0.37]) * taper;
      parts.push(leaf(random, colours, half + size * tilt * (t - 0.35) + side * size * 0.02, size * (0.86 - t * 0.68) + (random() - 0.5) * size * 0.04, angle, length, length * between(random, [0.34, 0.43]), 0.4 + t * 0.32 + random() * 0.18));
    }
  }
  for (let i = 0; i < front; i += 1) {
    const angle = -Math.PI / 2 + (i - (front - 1) / 2) * 0.52 + (random() - 0.5) * 0.22, length = size * between(random, [0.24, 0.32]);
    parts.push(leaf(random, colours, half + size * tilt * 0.7 + (random() - 0.5) * size * 0.12, size * between(random, [0.36, 0.54]), angle, length, length * between(random, [0.34, 0.42]), 0.65 + random() * 0.35));
  }
  return parts.join('');
}

/** The sprigs in one picture. Clear texels carry the leaves' own colour: a mip would edge them in black. */
export async function sprigPicture({ pixels, seeds, shade, light, twig, ...counts }) {
  const cell = pixels / 2, inner = cell * (1 - CELL_MARGIN * 4), colours = { shade: hexToRgb(shade), light: hexToRgb(light), twig };
  const drawn = seeds.map((seed, index) => {
    const [left, top] = CELLS[index].map(at => at * pixels + (cell - inner) / 2);
    return `<svg x="${left}" y="${top}" width="${inner}" height="${inner}">${sprig(seed, inner, colours, counts)}</svg>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}">${drawn.join('')}</svg>`;
  const data = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
  const mean = [0, 0, 0];
  let covered = 0;
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 127) {
    covered += 1;
    mean.forEach((_, channel) => { mean[channel] += data[at + channel]; });
  }
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 0) mean.forEach((sum, channel) => { data[at + channel] = sum / covered; });
  return { data, size: pixels };
}

function meshBuilder() {
  const positions = [], normals = [], uvs = [], indices = [];
  return {
    vertex(position, normal, u, v) {
      positions.push(...position.toArray());
      normals.push(...normal.toArray());
      uvs.push(u, v);
      return uvs.length / 2 - 1;
    },
    quad(a, b, c, d) { indices.push(a, b, c, a, c, d); },
    build: () => ({ positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint16Array(indices) }),
  };
}

/** A round tapering limb through `points`, its last ring a point. */
function limb(mesh, points, radius, sides) {
  const frame = new Matrix4(), [across, along, normal] = [new Vector3(), new Vector3(), new Vector3()];
  const around = Math.max(1, Math.round(radius * Math.PI * 2 / METRES_PER_BARK));
  let climbed = 0;
  const rings = points.map((point, index) => {
    if (index) climbed += point.distanceTo(points[index - 1]);
    along.subVectors(points[Math.min(index + 1, points.length - 1)], points[Math.max(index - 1, 0)]).normalize();
    frame.lookAt(along, new Vector3(), Math.abs(along.y) > 0.92 ? new Vector3(1, 0, 0) : UP);
    const wide = radius * (1 - index / (points.length - 1) * 0.92);
    return Array.from({ length: sides + 1 }, (_, side) => {
      const turn = side / sides * Math.PI * 2;
      normal.setFromMatrixColumn(frame, 0).multiplyScalar(Math.cos(turn)).addScaledVector(across.setFromMatrixColumn(frame, 1), Math.sin(turn));
      return mesh.vertex(point.clone().addScaledVector(normal, wide), normal, side / sides * around, climbed / METRES_PER_BARK);
    });
  });
  for (let ring = 1; ring < rings.length; ring += 1) {
    for (let side = 0; side < sides; side += 1) mesh.quad(rings[ring - 1][side], rings[ring - 1][side + 1], rings[ring][side + 1], rings[ring][side]);
  }
}

/** The trunk into the highest bough and a limb into each of the others. */
function wood({ seed, boughs }, { radius, sides, limbSides, limbRadius, bend }) {
  const random = createSeededRng(seed).nextFloat, mesh = meshBuilder(), sway = () => (random() - 0.5) * 2 * bend;
  const middles = boughs.map(([x, y, z]) => new Vector3(x, y, z)), top = middles.reduce((a, b) => (b.y > a.y ? b : a));
  const at = share => new Vector3(top.x * share ** 2, top.y * share, top.z * share ** 2);
  const stem = [0, 0.2, 0.42, 0.68, 1].map((share, index) => (index % 4 ? at(share).add(new Vector3(sway(), 0, sway())) : at(share)));
  limb(mesh, stem, radius, sides);
  for (const end of middles) {
    if (end === top) continue;
    const from = at(Math.min(0.62, end.y / top.y * 0.62)), elbow = from.clone().lerp(end, 0.5).add(new Vector3(sway(), -0.2, sway()));
    limb(mesh, [from, elbow, end], limbRadius, limbSides);
  }
  return mesh.build();
}

function foliage({ seed, boughs }, { outward, upward, inner, outer }) {
  const random = createSeededRng(seed + 1).nextFloat, mesh = meshBuilder(), frame = new Matrix4();
  const [out, facing, right, up, corner] = Array.from({ length: 5 }, () => new Vector3());
  for (const [x, y, z, radius, count] of boughs) {
    const middle = new Vector3(x, y, z);
    for (let i = 0; i < count; i += 1) {
      const rise = Math.max(-0.85, Math.min(0.98, 1 - (i + 0.5) / count * 1.78 + (random() - 0.5) * 0.14)), flat = Math.sqrt(1 - rise * rise);
      const turn = i * GOLDEN_ANGLE + random() * 0.65, shell = i % inner.every ? outer : inner;
      out.set(Math.cos(turn) * flat, rise, Math.sin(turn) * flat);
      const place = middle.clone().addScaledVector(out, radius * between(random, [shell.from, shell.to]));
      facing.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize().lerp(out, outward).normalize();
      frame.lookAt(facing, new Vector3(), Math.abs(facing.y) > 0.98 ? new Vector3(1, 0, 0) : UP).multiply(new Matrix4().makeRotationZ(random() * Math.PI * 2));
      const half = between(random, shell.size) / 2, normal = out.clone().lerp(UP, upward).normalize();
      right.setFromMatrixColumn(frame, 0).multiplyScalar(half);
      up.setFromMatrixColumn(frame, 1).multiplyScalar(half);
      const [left, top] = CELLS[Math.floor(random() * CELLS.length)], flip = random() < 0.5;
      mesh.quad(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => mesh.vertex(corner.copy(place).addScaledVector(right, sx).addScaledVector(up, sy), normal,
        left + (sx > 0 === flip ? CELL_MARGIN : 0.5 - CELL_MARGIN), top + (sy > 0 ? CELL_MARGIN : 0.5 - CELL_MARGIN))));
    }
  }
  return mesh.build();
}

/** The trees of config/grove-trees.yaml as a glTF document: a root to each, all sharing one bark and one picture of leaves. */
export async function groveTreeDocument({ trees, trunk, leaves: leafing, sprigs, barkPixels, maxTriangles, materials, look }) {
  const document = new Document(), buffer = document.createBuffer(), scene = document.createScene('Scene');
  const texture = async (name, { data, size }) => document.createTexture(name).setMimeType('image/png')
    .setImage(await sharp(data, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer());
  const bark = document.createMaterial(materials.bark).setMetallicFactor(0).setRoughnessFactor(look.barkRoughness)
    .setBaseColorTexture(await texture('grove-bark', barkPicture(findSpecies('oak'), { size: barkPixels, look })));
  const leaves = document.createMaterial(materials.leaves).setMetallicFactor(0).setRoughnessFactor(look.leafRoughness)
    .setAlphaMode('MASK').setAlphaCutoff(look.alphaCutoff).setDoubleSided(true)
    .setBaseColorTexture(await texture('grove-leaves', await sprigPicture(sprigs)));
  for (const tree of trees) {
    const parts = { Bark: [wood(tree, trunk), bark], Leaves: [foliage(tree, leafing), leaves] };
    const triangles = Object.values(parts).reduce((sum, [mesh]) => sum + mesh.indices.length / 3, 0);
    if (triangles > maxTriangles) throw new Error(`${tree.name} has ${triangles} triangles; config/grove-trees.yaml allows ${maxTriangles}.`);
    const root = document.createNode(tree.name);
    for (const [part, [mesh, material]] of Object.entries(parts)) addTreePart(document, buffer, root, `${tree.name}-${part}`, mesh, material);
    scene.addChild(root);
  }
  document.getRoot().setDefaultScene(scene);
  return document;
}
