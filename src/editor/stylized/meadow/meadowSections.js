import { MAX_MEADOW_PALETTES } from './meadowPalettes.js';
import { MEADOW_SHAPE_COUNT } from './meadowGrassShapes.js';
import { MAX_MEADOW_GROWTH_PROFILES } from './meadowGrowthProfiles.js';

const LOOK_STRIDE = MEADOW_SHAPE_COUNT * MAX_MEADOW_PALETTES;
const SAMPLES = 48;
export const SECTION = Object.freeze({ edge: 0, spine: 1, leaflet: 2, fork: 3, joint: 4, shaft: -1 });

/** Extra vertices use position.z as a tag. All sections share the same vertex layout. */
export function createMeadowSection(segments, type) {
  const mesh = { positions: [], uvs: [], sides: [], indices: [] };
  const vertex = (side, ratio, tag = SECTION.edge) => {
    mesh.positions.push(side / 2, ratio, tag);
    mesh.uvs.push((side + 1) / 2, ratio);
    return mesh.sides.push(side) - 1;
  };
  const fork = type === 'fork';
  const columns = type === 'ridge' ? 3 : 2;
  const foldRing = type === 'folded' && segments >= 3 ? Math.floor(segments / 2) : -1;
  for (let i = 0; i < segments; i++) {
    const edge = type === 'fern' ? SECTION.shaft : SECTION.edge;
    vertex(-1, i / segments, edge);
    if (columns === 3) vertex(0, i / segments, SECTION.spine);
    vertex(1, i / segments, edge);
  }
  for (let i = 0; i < segments - 1; i++) {
    if (i === foldRing - 1 || i === foldRing) {
      const n = i * columns;
      const mid = segments * columns;
      if (i < foldRing) mesh.indices.push(n, n + 1, n + 2, n + 1, mid, n + 2, n + 1, n + 3, mid);
      else mesh.indices.push(n, mid, n + 2, mid, n + 1, n + 2, n + 1, n + 3, n + 2);
      continue;
    }
    for (let col = 0; col < columns - 1; col++) {
      const n = i * columns + col;
      mesh.indices.push(n, n + 1, n + columns, n + 1, n + columns + 1, n + columns);
    }
    if (type === 'fern') {
      const left = i * columns;
      const right = left + 1;
      const joint = (i + 0.32) / segments;
      const end = (i + 0.65) / segments;
      mesh.indices.push(left, vertex(-1, joint, SECTION.joint), vertex(-1, end, SECTION.leaflet),
        right, vertex(1, end, SECTION.leaflet), vertex(1, joint, SECTION.joint));
    }
  }
  if (foldRing >= 0) vertex(0, foldRing / segments, SECTION.spine);
  const last = (segments - 1) * columns;
  if (fork) {
    // Replace the last ribbon triangle with two tips and a shared notch.
    const center = vertex(0, (segments - 1) / segments, SECTION.spine);
    mesh.indices.push(last, center, vertex(-1, 1, SECTION.fork), center, last + 1, vertex(1, 1, SECTION.fork));
  } else {
    const tip = vertex(0, 1);
    mesh.indices.push(last, last + 1, tip);
    if (columns === 3) mesh.indices.push(last + 1, last + 2, tip);
  }
  return mesh;
}

function sectionFor(form) {
  if (form.kind === 'folded') return 'folded';
  if (form.kind === 'fern') return 'fern';
  return form.fold > 0 ? 'ridge' : 'ribbon';
}

/** The first spread of accepted ranks represents the tile, including ecotones. */
export function createSectionSelector(settings, makeTemplate, fallback) {
  const { maxTrianglesPerStem } = settings.geometry;
  const limit = fallback.instanceCount * maxTrianglesPerStem;
  const votes = new Uint8Array(MAX_MEADOW_GROWTH_PROFILES);
  const variants = new Map();
  function variant(type, segments) {
    const key = type + segments;
    if (!variants.has(key)) variants.set(key, makeTemplate(type, segments));
    return variants.get(key);
  }
  return output => {
    if (!output.count) return fallback;
    votes.fill(0);
    let dominant = 0;
    for (let i = 0; i < Math.min(output.count, SAMPLES); i++) {
      const id = Math.floor(output.data[i * 4] / LOOK_STRIDE);
      votes[id]++;
      if (votes[id] > votes[dominant]) dominant = id;
    }
    const form = settings.growth.profiles[dominant]?.form;
    if (!form) return fallback;
    const type = sectionFor(form);
    const min = Math.max(3, settings.lod.medium.detail);
    for (let rings = Math.max(min, form.segments); rings >= min; rings--) {
      const template = variant(type, rings);
      if (template.userData.meadow.triangles * output.count <= limit) return template;
    }
    return variant('ribbon', settings.lod.medium.detail);
  };
}
