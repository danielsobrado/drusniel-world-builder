import assert from 'node:assert/strict';
import test from 'node:test';
import { compileEnvironmentGraph, GRAPH_OPS } from '../src/editor/environment/EnvironmentLooks.js';
import { canConnectMaterialGraph, createBasaltGraph, OUTPUT_NODE, removeMaterialNodes } from '../src/editor/environment/MaterialLabGraph.js';
import { materialProgramKey } from '../src/editor/environment/MaterialLabSurface.js';

const compile = graph => compileEnvironmentGraph(graph, 'rock', { textures: true });

test('the basalt preview compiles typed texture inputs while world saves use the stable surface graph', () => {
  const graph = createBasaltGraph();
  const program = compile(graph);
  assert.equal(program.instructions[program.outputs[0]].op, GRAPH_OPS.tint);
  assert.equal(program.instructions[program.outputs[1]].op, GRAPH_OPS.mixNumber);
  assert.throws(() => compileEnvironmentGraph(graph, 'rock'), /unavailable for this graph target/);

  graph.nodes[0].value.asset = '../outside';
  assert.throws(() => compile(graph), /Choose a texture/);
});

test('visual ports accept matching types while the graph is incomplete and reject loops', () => {
  const graph = createBasaltGraph();
  assert.equal(canConnectMaterialGraph(graph, 'basalt', OUTPUT_NODE, 'color'), true);
  assert.equal(canConnectMaterialGraph(graph, 'basalt', OUTPUT_NODE, 'roughness'), false);
  assert.equal(canConnectMaterialGraph(graph, 'tint', 'tint', '0'), false);
  assert.equal(canConnectMaterialGraph(graph, 'sheen', 'tint', '1'), false);
  const next = removeMaterialNodes(graph, new Set(['basalt', 'sheen']));
  assert.equal(next.nodes.find(node => node.id === 'tint').inputs[0], null);
  assert.equal(next.outputs.roughness, null);
  assert.throws(() => compile(next), /Connect every input/);
});

test('preview variants retain the same shader when editing parameters or rebinding compatible images', () => {
  const graph = createBasaltGraph();
  const initial = materialProgramKey(compile(graph));
  graph.nodes[0].value = { asset: 'slate-color', tiling: 8 };
  graph.nodes[1].value = '#56a3b7';
  graph.nodes.find(node => node.id === 'wet').value = 0.7;
  assert.equal(materialProgramKey(compile(graph)), initial);

  graph.nodes.find(node => node.id === 'dry').value.channel = 'g';
  assert.notEqual(materialProgramKey(compile(graph)), initial);
});
