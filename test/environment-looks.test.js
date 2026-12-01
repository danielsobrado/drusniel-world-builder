import assert from 'node:assert/strict';
import test from 'node:test';
import { boundaryWeight, compileEnvironmentGraph, validateEnvironmentLooks } from '../src/editor/environment/EnvironmentLooks.js';

const vertex = (x, z) => ({ x, z });
const square = [vertex(-20, -20), vertex(-10, -20), vertex(-10, -10), vertex(-20, -10)];
const node = (id, kind, inputs = [], value) => ({ id, kind, inputs, value, x: 0, y: 0 });
const wetRock = {
  nodes: [node('mix', 'mixNumber', ['dry', 'wet', 'mask']), node('mask', 'wetness'),
    node('dry', 'number', [], 0.8), node('wet', 'number', [], 0.3)],
  outputs: { roughness: 'mix' },
};

test('area feather is smooth inside the boundary and does not spill outside', () => {
  assert.equal(boundaryWeight(square, 4, -21, -15), 0);
  assert.equal(boundaryWeight(square, 4, -18, -15), 0.5);
  assert.equal(boundaryWeight(square, 4, -15, -15), 1);
  assert.equal(boundaryWeight([...square].reverse(), 4, -18, -15), 0.5);
});

test('graphs compile in dependency order and reject bad types, links and cycles', () => {
  const result = compileEnvironmentGraph(wetRock, 'rock');
  assert.deepEqual(result.instructions.map(({ value }) => value), [0.8, 0.3, undefined, undefined]);
  assert.deepEqual(result.instructions.at(-1).args, [0, 1, 2]);
  assert.deepEqual(result.outputs, [-1, 3]);
  assert.throws(() => compileEnvironmentGraph({ ...wetRock, outputs: { color: 'mix' } }, 'rock'), /color output/);
  for (const [link, expected] of [[null, /Connect every input/], ['mix', /cycle/], ['missing', /incompatible/]]) {
    const graph = structuredClone(wetRock);
    graph.nodes[0].inputs[0] = link;
    assert.throws(() => compileEnvironmentGraph(graph, 'rock'), expected);
  }
});

test('world look saves preserve area order and Azgaar biome IDs and reject invalid geometry', () => {
  const area = { id: 'north-grove', name: 'North Grove', points: square, feather: 4, graphs: { rock: wetRock } };
  const document = { version: 1, biomes: { 4: { palette: { soil: '#915d4b' } }, 254: {} }, areas: [area] };
  assert.deepEqual(validateEnvironmentLooks(JSON.parse(JSON.stringify(document)), 4), JSON.parse(JSON.stringify(document)));
  assert.deepEqual(validateEnvironmentLooks(null, 4), { version: 1, biomes: {}, areas: [] });
  assert.throws(() => validateEnvironmentLooks({ ...document, biomes: { 15: {} } }, 4), /biome look/);
  assert.throws(() => validateEnvironmentLooks({ ...document, areas: [area, area] }, 4), /duplicate area/);
  assert.throws(() => validateEnvironmentLooks({
    ...document, areas: [{ ...area, points: [square[0], square[2], square[1], square[3]] }],
  }, 4), /edges cannot cross/);
});
