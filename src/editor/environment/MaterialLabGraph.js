import { GRAPH_NODES, graphInputType } from './EnvironmentLooks.js';

export const OUTPUT_NODE = 'surface-output';
export const SURFACE_PORTS = { color: ['Base color', 'color'], roughness: ['Roughness', 'float'] };

export const MATERIAL_TEXTURES = Object.freeze([
  { id: 'basalt-color', label: 'Basalt · color', url: 'assets/textures/locations/basalt-color.webp' },
  { id: 'basalt-roughness', label: 'Basalt · roughness', url: 'assets/textures/locations/basalt-rough.webp' },
  { id: 'slate-color', label: 'Slate · color', url: 'assets/textures/settlement/flag-slate-color.webp' },
  { id: 'slate-arm', label: 'Slate · AO / roughness / metalness', url: 'assets/textures/settlement/flag-slate-arm.webp' },
]);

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

export function createBasaltGraph() {
  const node = (id, kind, x, y, inputs = [], value) => ({ id, kind, x, y, value, inputs });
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
