import { WORLD_MAX_SAFE_CELL_COORDINATE } from '../world/worldConstants.js';

export const LOOK_CHANNELS = Object.freeze(['soil', 'canopy', 'understory', 'rock', 'water']);
export const GRAPH_TARGETS = Object.freeze(['terrain', 'rock']);
export const MAX_LOOKS = 32;
export const MAX_VERTICES = 24;
export const MAX_NODES = 24;
export const MAX_GRAPH_TEXTURES = 4;
export const TEXTURE_PROJECTIONS = Object.freeze(['planar', 'triplanar']);

// The order is the shader instruction code. Each register holds a scalar or RGB.
// Existing indices 0–17 are preserved for saved-world compatibility; append new ops only.
export const GRAPH_NODES = Object.freeze({
  number: ['Number', 'float'],
  color: ['Color', 'color'],
  height: ['Height (m)', 'float'],
  slope: ['Slope', 'float'],
  snow: ['Snow coverage', 'float'],
  moss: ['Moss coverage', 'float'],
  wetness: ['Wetness', 'float'],
  baseColor: ['Surface color', 'color'],
  baseRoughness: ['Surface roughness', 'float'],
  palette: ['Palette color', 'color'],
  add: ['Add', 'float', ['A', 'B']],
  multiply: ['Multiply', 'float', ['A', 'B']],
  ramp: ['Ramp', 'float', ['Value', 'Start', 'End']],
  mixNumber: ['Mix numbers', 'float', ['From', 'To', 'Amount']],
  mixColor: ['Mix colors', 'color', ['From', 'To', 'Amount']],
  tint: ['Tint', 'color', ['Color', 'Tint']],
  textureColor: ['Texture color', 'color'],
  textureChannel: ['Texture channel', 'float'],
  subtract: ['Subtract', 'float', ['A', 'B']],
  divide: ['Divide', 'float', ['A', 'B']],
  power: ['Power', 'float', ['Base', 'Exponent']],
  clamp: ['Clamp', 'float', ['Value', 'Min', 'Max']],
  invert: ['Invert', 'float', ['Value']],
  saturation: ['Saturation', 'color', ['Color', 'Amount']],
  contrast: ['Contrast', 'color', ['Color', 'Amount']],
  textureNormal: ['Normal map', 'normal'],
});
export const GRAPH_OPS = Object.fromEntries(Object.keys(GRAPH_NODES).map((key, index) => [key, index]));
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-zA-Z0-9_-]{1,64}$/;
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const assert = (condition, message, nodeId = null) => {
  if (condition) return;
  const error = new Error(message);
  if (nodeId) error.nodeId = nodeId;
  throw error;
};
const graphType = (kind, index) => {
  if (kind === 'tint') return 'color';
  if (kind === 'mixColor' && index < 2) return 'color';
  if ((kind === 'saturation' || kind === 'contrast') && index === 0) return 'color';
  return 'float';
};
export const graphInputType = graphType;
export const isTextureNode = kind => kind === 'textureColor' || kind === 'textureChannel' || kind === 'textureNormal';
export const graphAllows = (kind, target, textures = false) =>
  (kind !== 'moss' || target === 'rock') && (!isTextureNode(kind) || textures);
export const isBiomeId = id => Number.isInteger(id) && (id >= 0 && id <= 12 || id >= 32 && id <= 254);

export function compileEnvironmentGraph(graph, target, { textures = false } = {}) {
  assert(GRAPH_TARGETS.includes(target) && isRecord(graph) && Array.isArray(graph.nodes)
    && graph.nodes.length <= MAX_NODES && isRecord(graph.outputs), 'Invalid surface graph.');
  const nodes = new Map();
  for (const node of graph.nodes) {
    const spec = Object.hasOwn(GRAPH_NODES, node?.kind) && GRAPH_NODES[node.kind];
    assert(spec && typeof node.id === 'string' && ID.test(node.id) && !nodes.has(node.id), 'Invalid or duplicate graph node.');
    assert(graphAllows(node.kind, target, textures), `${spec[0]} is unavailable for this graph target.`, node.id);
    assert(Number.isFinite(node.x) && node.x >= 0 && node.x <= 16000
      && Number.isFinite(node.y) && node.y >= 0 && node.y <= 16000, 'Invalid graph position.', node.id);
    assert(Array.isArray(node.inputs) && node.inputs.length === (spec[2]?.length ?? 0), 'Invalid graph inputs.', node.id);
    if (node.kind === 'number') assert(Number.isFinite(node.value) && Math.abs(node.value) <= 1e6, 'Enter a finite number between −1,000,000 and 1,000,000.', node.id);
    if (node.kind === 'color') assert(typeof node.value === 'string' && HEX.test(node.value), 'Invalid graph color.', node.id);
    if (isTextureNode(node.kind)) {
      const { asset, tiling, channel, strength = 1, projection = 'planar' } = node.value ?? {};
      assert(typeof asset === 'string' && ID.test(asset), 'Choose a texture from the lab library.', node.id);
      assert(Number.isFinite(tiling) && tiling >= 0.1 && tiling <= 32, 'Texture tiling must be between 0.1 and 32.', node.id);
      assert(TEXTURE_PROJECTIONS.includes(projection), 'Choose planar or triplanar projection.', node.id);
      if (node.kind === 'textureChannel') assert(['r', 'g', 'b', 'a'].includes(channel), 'Choose a valid texture channel.', node.id);
      if (node.kind === 'textureNormal') assert(Number.isFinite(strength) && strength >= 0 && strength <= 3, 'Normal strength must be between 0 and 3.', node.id);
    }
    nodes.set(node.id, node);
  }
  for (const node of nodes.values()) {
    node.inputs.forEach((id, index) => {
      if (id === null) return;
      const source = nodes.get(id);
      assert(source && GRAPH_NODES[source.kind][1] === graphType(node.kind, index), `${GRAPH_NODES[node.kind][0]} has an incompatible connection.`, node.id);
    });
  }
  const visited = new Set();
  const visiting = new Set();
  function checkCycle(id) {
    if (id === null || visited.has(id)) return;
    assert(!visiting.has(id), 'Graph contains a cycle.', id);
    visiting.add(id);
    nodes.get(id).inputs.forEach(checkCycle);
    visiting.delete(id);
    visited.add(id);
  }
  nodes.forEach((_, id) => checkCycle(id));
  const instructions = [];
  const registers = new Map();
  function emit(id, parentId = null) {
    if (registers.has(id)) return registers.get(id);
    const node = nodes.get(id);
    assert(node, 'Connect every input that feeds an output.', parentId);
    const args = node.inputs.map(inputId => emit(inputId, node.id));
    const register = instructions.length;
    registers.set(id, register);
    instructions.push({ op: GRAPH_OPS[node.kind], args, value: node.value });
    return register;
  }
  const outputs = ['color', 'roughness'].map((key) => {
    const id = graph.outputs[key] ?? null;
    if (id === null) return -1;
    const source = nodes.get(id);
    assert(source && GRAPH_NODES[source.kind][1] === (key === 'color' ? 'color' : 'float'), `Invalid ${key} output.`, id);
    return emit(id);
  });
  let normalOutput = -1;
  let metalnessOutput = -1;
  if (graph.outputs.normal != null) {
    assert(textures, 'Normal output is available in Material Lab previews.');
    const source = nodes.get(graph.outputs.normal);
    assert(source && GRAPH_NODES[source.kind][1] === 'normal', 'Invalid normal output.', graph.outputs.normal);
    normalOutput = emit(graph.outputs.normal);
  }
  if (graph.outputs.metalness != null) {
    assert(textures, 'Metalness output is available in Material Lab previews.');
    const source = nodes.get(graph.outputs.metalness);
    assert(source && GRAPH_NODES[source.kind][1] === 'float', 'Invalid metalness output.', graph.outputs.metalness);
    metalnessOutput = emit(graph.outputs.metalness);
  }
  assert(instructions.filter(({ op }) =>
    op === GRAPH_OPS.textureColor || op === GRAPH_OPS.textureChannel || op === GRAPH_OPS.textureNormal,
  ).length <= MAX_GRAPH_TEXTURES,
  `Connect up to ${MAX_GRAPH_TEXTURES} texture samples per preview.`);
  return { instructions, outputs, normalOutput, metalnessOutput };
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function intersects(a, b, c, d) {
  if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x)
    || Math.max(a.z, b.z) < Math.min(c.z, d.z) || Math.max(c.z, d.z) < Math.min(a.z, b.z)) return false;
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

export function validateBoundary(points, tileSize) {
  assert(Array.isArray(points) && points.length >= 3 && points.length <= MAX_VERTICES,
    `An area needs 3–${MAX_VERTICES} points.`);
  const limit = WORLD_MAX_SAFE_CELL_COORDINATE * tileSize;
  for (const p of points) assert(p && Number.isFinite(p.x) && Number.isFinite(p.z)
    && Math.abs(p.x) <= limit && Math.abs(p.z) <= limit, 'Area point is outside the world.');
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    assert(Math.hypot(b.x - a.x, b.z - a.z) >= 0.1, 'Area points are too close together.');
    area += cross(points[0], a, b);
    for (let j = i + 2; j < points.length; j += 1) {
      if (i === 0 && j === points.length - 1) continue;
      assert(!intersects(a, b, points[j], points[(j + 1) % points.length]), 'Area edges cannot cross.');
    }
  }
  assert(Math.abs(area) >= 0.2, 'Area is too small.');
}

export function boundaryWeight(points, feather, x, z) {
  let inside = false;
  let distanceSquared = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[j];
    const b = points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if ((a.z > z) !== (b.z > z) && x < a.x + dx * (z - a.z) / dz) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    distanceSquared = Math.min(distanceSquared, (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2);
  }
  if (!inside) return 0;
  const t = feather ? Math.min(1, Math.sqrt(distanceSquared) / feather) : 1;
  return t * t * (3 - 2 * t);
}

export function emptyEnvironmentLooks() { return { version: 1, biomes: {}, areas: [] }; }

function validateLook(look) {
  if (look.palette !== undefined) {
    assert(isRecord(look.palette), 'Invalid palette.');
    for (const [key, value] of Object.entries(look.palette)) {
      assert(LOOK_CHANNELS.includes(key) && typeof value === 'string' && HEX.test(value), 'Invalid palette swatch.');
    }
  }
  if (look.graphs !== undefined) {
    assert(isRecord(look.graphs), 'Invalid surface graphs.');
    for (const [target, graph] of Object.entries(look.graphs)) compileEnvironmentGraph(graph, target);
  }
}

export function validateEnvironmentLooks(document, tileSize) {
  if (document == null) return emptyEnvironmentLooks();
  assert(document.version === 1 && isRecord(document.biomes) && Array.isArray(document.areas), 'Unsupported environment look document.');
  const biomes = Object.entries(document.biomes);
  assert(biomes.length + document.areas.length <= MAX_LOOKS, `This world supports ${MAX_LOOKS} authored looks.`);
  for (const [id, look] of biomes) {
    assert(isBiomeId(+id) && String(+id) === id && isRecord(look), 'Invalid biome look.');
    validateLook(look);
  }
  const ids = new Set();
  for (const area of document.areas) {
    assert(isRecord(area) && typeof area.id === 'string' && ID.test(area.id) && !ids.has(area.id), 'Invalid or duplicate area ID.');
    assert(typeof area.name === 'string' && area.name.trim() && area.name.length <= 64, 'An area needs a name of up to 64 characters.');
    assert(Number.isFinite(area.feather) && area.feather >= 0 && area.feather <= 10000, 'Feather must be between 0 and 10,000 metres.');
    validateBoundary(area.points, tileSize);
    validateLook(area);
    ids.add(area.id);
  }
  return structuredClone(document);
}
