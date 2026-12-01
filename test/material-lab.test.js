import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { compileEnvironmentGraph, GRAPH_OPS } from '../src/editor/environment/EnvironmentLooks.js';
import {
  canConnectMaterialGraph, createBasaltGraph, createBasaltNormalTriplanarGraph, isLabOnlyGraph,
  MATERIAL_LAB_PRESETS, MATERIAL_TEXTURES, OUTPUT_NODE, parseMaterialGraph, removeMaterialNodes,
  serializeMaterialGraph,
} from '../src/editor/environment/MaterialLabGraph.js';
import { inferTextureImportKind } from '../src/editor/environment/MaterialLabTextures.js';
import { materialProgramKey } from '../src/editor/environment/MaterialLabSurface.js';

const compile = (graph, target = 'rock') => compileEnvironmentGraph(graph, target, { textures: true });

test('the basalt preview compiles typed texture inputs while world saves use the stable surface graph', () => {
  const graph = createBasaltGraph();
  const program = compile(graph);
  assert.equal(program.instructions[program.outputs[0]].op, GRAPH_OPS.tint);
  assert.equal(program.instructions[program.outputs[1]].op, GRAPH_OPS.mixNumber);
  assert.equal(program.normalOutput, -1);
  assert.equal(program.metalnessOutput, -1);
  assert.throws(() => compileEnvironmentGraph(graph, 'rock'), /unavailable for this graph target/);

  graph.nodes[0].value.asset = '../outside';
  assert.throws(() => compile(graph), error => {
    assert.match(error.message, /Choose a texture/);
    assert.equal(error.nodeId, 'basalt');
    return true;
  });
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
  const graph = createBasaltNormalTriplanarGraph();
  const initial = materialProgramKey(compile(graph));
  graph.nodes[0].value = { asset: 'slate-color', tiling: 8, projection: 'triplanar' };
  graph.nodes[1].value = '#56a3b7';
  graph.nodes.find(node => node.id === 'wet').value = 0.7;
  graph.nodes.find(node => node.id === 'bump').value = { asset: 'slate-normal', tiling: 4, strength: 1.8, projection: 'triplanar' };
  assert.equal(materialProgramKey(compile(graph)), initial);

  graph.nodes.find(node => node.id === 'dry').value.channel = 'g';
  assert.notEqual(materialProgramKey(compile(graph)), initial);

  const planar = createBasaltNormalTriplanarGraph();
  planar.nodes[0].value.projection = 'planar';
  assert.notEqual(materialProgramKey(compile(planar)), initial);
});

test('expanded math, color, normal, and metalness nodes compile and preserve legacy opcodes', () => {
  assert.equal(GRAPH_OPS.number, 0);
  assert.equal(GRAPH_OPS.tint, 15);
  assert.equal(GRAPH_OPS.textureColor, 16);
  assert.equal(GRAPH_OPS.textureChannel, 17);

  const graph = {
    nodes: [
      { id: 'c', kind: 'color', x: 10, y: 10, value: '#886644', inputs: [] },
      { id: 'satAmt', kind: 'number', x: 10, y: 80, value: 1.4, inputs: [] },
      { id: 'sat', kind: 'saturation', x: 180, y: 10, inputs: ['c', 'satAmt'] },
      { id: 'conAmt', kind: 'number', x: 10, y: 140, value: 1.2, inputs: [] },
      { id: 'con', kind: 'contrast', x: 350, y: 10, inputs: ['sat', 'conAmt'] },
      { id: 'a', kind: 'number', x: 10, y: 200, value: 0.8, inputs: [] },
      { id: 'b', kind: 'number', x: 10, y: 260, value: 0.2, inputs: [] },
      { id: 'sub', kind: 'subtract', x: 180, y: 200, inputs: ['a', 'b'] },
      { id: 'inv', kind: 'invert', x: 350, y: 200, inputs: ['sub'] },
      { id: 'nrm', kind: 'textureNormal', x: 180, y: 320, value: { asset: 'basalt-normal', tiling: 2, strength: 0.8, projection: 'triplanar' }, inputs: [] },
    ],
    outputs: { color: 'con', roughness: 'inv', normal: 'nrm', metalness: 'sub' },
  };
  const program = compile(graph);
  assert.ok(program.normalOutput >= 0);
  assert.ok(program.metalnessOutput >= 0);
  assert.equal(isLabOnlyGraph(graph), true);
  assert.throws(() => compileEnvironmentGraph(graph, 'rock'), /unavailable|Material Lab/);
});

test('all built-in CC0 shader presets compile for rock and terrain and round-trip through JSON', () => {
  for (const preset of MATERIAL_LAB_PRESETS) {
    const graph = preset.create();
    const rockProgram = compile(graph, 'rock');
    const terrainProgram = compile(graph, 'terrain');
    assert.ok(rockProgram.instructions.length > 0, preset.id);
    assert.ok(terrainProgram.instructions.length > 0, preset.id);

    const json = serializeMaterialGraph(graph, { preset: preset.id });
    const restored = parseMaterialGraph(json, 'rock', { textures: true });
    assert.deepEqual(restored, graph);
  }
  assert.throws(() => parseMaterialGraph('{bad json'), /Invalid JSON/);
});

test('all cataloged CC0 texture assets exist in public/ and filename import detection works', () => {
  for (const asset of MATERIAL_TEXTURES) {
    const filePath = path.resolve('public', asset.url);
    assert.ok(fs.existsSync(filePath), `Missing public texture asset: ${asset.url}`);
  }
  assert.equal(inferTextureImportKind('rock_04_normal_gl.png'), 'normal');
  assert.equal(inferTextureImportKind('slate_arm_1k.webp'), 'orm');
  assert.equal(inferTextureImportKind('basalt_roughness.jpg'), 'orm');
  assert.equal(inferTextureImportKind('cliff_height.png'), 'height');
  assert.equal(inferTextureImportKind('granite_albedo.webp'), 'albedo');
  assert.equal(inferTextureImportKind('mystery.png', 'orm'), 'orm');
});
