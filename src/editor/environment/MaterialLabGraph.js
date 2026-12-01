import { compileEnvironmentGraph, GRAPH_NODES, graphInputType, isTextureNode } from './EnvironmentLooks.js';
import { MATERIAL_TEXTURES } from './MaterialLabTextures.js';

export { MATERIAL_TEXTURES };
export const OUTPUT_NODE = 'surface-output';
export const SURFACE_PORTS = Object.freeze({
  color: ['Base color', 'color'],
  roughness: ['Roughness', 'float'],
  normal: ['Normal', 'normal'],
  metalness: ['Metalness', 'float'],
});

export function surfacePortsFor(hasFixture) {
  return hasFixture
    ? SURFACE_PORTS
    : { color: SURFACE_PORTS.color, roughness: SURFACE_PORTS.roughness };
}

export function canConnectMaterialGraph(graph, source, target, port) {
  const from = graph.nodes.find(node => node.id === source);
  if (!from) return false;
  const to = graph.nodes.find(node => node.id === target);
  const inputType = target === OUTPUT_NODE ? SURFACE_PORTS[port]?.[1]
    : to && /^(0|1|2)$/.test(port) && Number(port) < to.inputs.length && graphInputType(to.kind, Number(port));
  if (GRAPH_NODES[from.kind][1] !== inputType) return false;
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const seen = new Set();
  function dependsOn(id) {
    if (id === target) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return nodes.get(id)?.inputs.some(dependsOn) ?? false;
  }
  return !dependsOn(source);
}

export function setMaterialConnection(graph, target, port, source) {
  return target === OUTPUT_NODE
    ? { ...graph, outputs: { ...graph.outputs, [port]: source } }
    : {
      ...graph,
      nodes: graph.nodes.map(node => node.id !== target ? node : {
        ...node, inputs: node.inputs.map((input, index) => index === Number(port) ? source : input),
      }),
    };
}

export function removeMaterialNodes(graph, deleted) {
  return {
    nodes: graph.nodes.filter(node => !deleted.has(node.id)).map(node => ({
      ...node, inputs: node.inputs.map(id => deleted.has(id) ? null : id),
    })),
    outputs: Object.fromEntries(Object.entries(graph.outputs).map(([port, id]) => [port, deleted.has(id) ? null : id])),
  };
}

export function isLabOnlyGraph(graph) {
  return graph.nodes.some(node => isTextureNode(node.kind))
    || graph.outputs?.normal != null
    || graph.outputs?.metalness != null;
}

const node = (id, kind, x, y, inputs = [], value) => (
  value === undefined ? { id, kind, x, y, inputs } : { id, kind, x, y, value, inputs }
);

export function createBasaltGraph() {
  return {
    nodes: [
      node('basalt', 'textureColor', 15, 18, [], { asset: 'basalt-color', tiling: 1 }),
      node('pigment', 'color', 15, 175, [], '#d8ccb8'),
      node('tint', 'tint', 235, 70, ['basalt', 'pigment']),
      node('dry', 'textureChannel', 15, 275, [], { asset: 'basalt-roughness', tiling: 1, channel: 'r' }),
      node('wet', 'number', 15, 425, [], 0.3),
      node('rain', 'wetness', 15, 520),
      node('sheen', 'mixNumber', 235, 350, ['dry', 'wet', 'rain']),
    ],
    outputs: { color: 'tint', roughness: 'sheen' },
  };
}

export function createBasaltNormalTriplanarGraph() {
  return {
    nodes: [
      node('basalt', 'textureColor', 15, 18, [], { asset: 'basalt-color', tiling: 1.5, projection: 'triplanar' }),
      node('pigment', 'color', 15, 185, [], '#d4c9b8'),
      node('tint', 'tint', 240, 70, ['basalt', 'pigment']),
      node('dry', 'textureChannel', 15, 285, [], { asset: 'basalt-roughness', tiling: 1.5, channel: 'r', projection: 'triplanar' }),
      node('wet', 'number', 15, 455, [], 0.22),
      node('rain', 'wetness', 15, 545),
      node('sheen', 'mixNumber', 240, 360, ['dry', 'wet', 'rain']),
      node('bump', 'textureNormal', 240, 515, [], { asset: 'basalt-normal', tiling: 1.5, strength: 0.9, projection: 'triplanar' }),
    ],
    outputs: { color: 'tint', roughness: 'sheen', normal: 'bump' },
  };
}

export function createMossyGraniteGraph() {
  return {
    nodes: [
      node('granite', 'textureColor', 15, 18, [], { asset: 'granite-color', tiling: 1.6, projection: 'triplanar' }),
      node('mossColor', 'color', 15, 190, [], '#4f6a38'),
      node('slopeVal', 'slope', 15, 285),
      node('flatLo', 'number', 15, 360, [], 0.45),
      node('flatHi', 'number', 15, 435, [], 0.12),
      node('mossMask', 'ramp', 235, 290, ['slopeVal', 'flatLo', 'flatHi']),
      node('blended', 'mixColor', 445, 90, ['granite', 'mossColor', 'mossMask']),
      node('rockRough', 'textureChannel', 15, 520, [], { asset: 'granite-roughness', tiling: 1.6, channel: 'r', projection: 'triplanar' }),
      node('mossRough', 'number', 235, 460, [], 0.88),
      node('roughMix', 'mixNumber', 445, 360, ['rockRough', 'mossRough', 'mossMask']),
      node('normalMap', 'textureNormal', 445, 510, [], { asset: 'granite-normal', tiling: 1.6, strength: 0.85, projection: 'triplanar' }),
    ],
    outputs: { color: 'blended', roughness: 'roughMix', normal: 'normalMap' },
  };
}

export function createCrackedVolcanicGraph() {
  return {
    nodes: [
      node('rock', 'textureColor', 15, 18, [], { asset: 'cave-rock-color', tiling: 1.4, projection: 'triplanar' }),
      node('crevice', 'color', 15, 185, [], '#1f1c1b'),
      node('cracks', 'textureChannel', 15, 280, [], { asset: 'noise-fracture', tiling: 2.2, channel: 'r', projection: 'triplanar' }),
      node('crackStart', 'number', 15, 445, [], 0.15),
      node('crackEnd', 'number', 15, 520, [], 0.65),
      node('crackMask', 'ramp', 235, 320, ['cracks', 'crackStart', 'crackEnd']),
      node('colored', 'mixColor', 450, 90, ['crevice', 'rock', 'crackMask']),
      node('wetRough', 'number', 235, 480, [], 0.25),
      node('dryRough', 'number', 235, 555, [], 0.86),
      node('rough', 'mixNumber', 450, 370, ['wetRough', 'dryRough', 'crackMask']),
      node('bump', 'textureNormal', 450, 520, [], { asset: 'cave-rock-normal', tiling: 1.4, strength: 1.1, projection: 'triplanar' }),
    ],
    outputs: { color: 'colored', roughness: 'rough', normal: 'bump' },
  };
}

export function createWeatheredSlateGraph() {
  return {
    nodes: [
      node('slate', 'textureColor', 15, 18, [], { asset: 'slate-color', tiling: 2, projection: 'triplanar' }),
      node('boost', 'number', 15, 185, [], 1.15),
      node('crisp', 'contrast', 235, 70, ['slate', 'boost']),
      node('arm', 'textureChannel', 15, 275, [], { asset: 'slate-arm', tiling: 2, channel: 'g', projection: 'triplanar' }),
      node('wet', 'number', 15, 445, [], 0.2),
      node('rain', 'wetness', 15, 525),
      node('rough', 'mixNumber', 235, 350, ['arm', 'wet', 'rain']),
      node('normalMap', 'textureNormal', 235, 505, [], { asset: 'slate-normal', tiling: 2, strength: 0.9, projection: 'triplanar' }),
    ],
    outputs: { color: 'crisp', roughness: 'rough', normal: 'normalMap' },
  };
}

export const MATERIAL_LAB_PRESETS = Object.freeze([
  { id: 'basalt-demo', label: 'Wet Basalt (Demo)', create: createBasaltGraph },
  { id: 'basalt-triplanar', label: 'Basalt + Normal & Triplanar', create: createBasaltNormalTriplanarGraph },
  { id: 'mossy-granite', label: 'Mossy Granite (Slope Mask)', create: createMossyGraniteGraph },
  { id: 'cracked-volcanic', label: 'Cracked Volcanic (CC0 Noise)', create: createCrackedVolcanicGraph },
  { id: 'weathered-slate', label: 'Weathered Slate Masonry', create: createWeatheredSlateGraph },
]);

export function serializeMaterialGraph(graph, meta = {}) {
  return JSON.stringify({
    format: 'drusniel-material-graph',
    version: 1,
    ...meta,
    graph,
  }, null, 2);
}

export function parseMaterialGraph(text, target = 'rock', { textures = true } = {}) {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error('Invalid JSON shader graph.'); }
  const graph = parsed?.format === 'drusniel-material-graph' ? parsed.graph : parsed;
  compileEnvironmentGraph(graph, target, { textures });
  return structuredClone(graph);
}
