import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Frustum, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { validateFarTerrainConfig } from '../src/config/validateFarTerrainConfig.js';
import { AZGAAR_STANDARD_BIOMES, createAzgaarBiomeDefinitions } from '../src/editor/AzgaarBiomeCatalog.js';
import { encodeMacroField } from '../src/editor/import/MacroAtlasCodec.js';
import { MacroFarTerrainView } from '../src/editor/world/MacroFarTerrainView.js';
import { createWorldGenerator } from '../src/editor/world/WorldGeneratorFactory.js';
import { VistaRelief } from '../src/editor/world/vista/VistaRelief.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';

const config = yaml.load(readFileSync('editor.config.yaml', 'utf8'));
const vista = { ...config.world.farTerrain.vista, enabled: true };
const far = { ...config.world.farTerrain, angularResolution: 40, radialResolution: 25, vista };

function generate(tile = 1) {
  const biomes = createAzgaarBiomeDefinitions(
    { name: [...AZGAAR_STANDARD_BIOMES.map(b => b.name), 'Badlands'] }, [13],
    { customBiomeDesertKeywords: ['badlands'] });
  const baseTerrain = {
    kind: 'azgaar-macro-v2', version: 2, biomes, rivers: [],
    atlas: { width: 2, height: 2, fields: {
      elevation: encodeMacroField(Uint8Array.of(5, 58, 5, 58), 'u8'),
      biomeId: encodeMacroField(Uint8Array.of(0, tile, 0, tile), 'u8'),
    } },
    physical: { widthMeters: 16384, heightMeters: 16384 },
    bounds: { minCellX: -4096, minCellZ: -4096, widthCells: 8192, heightCells: 8192 },
    oceanTransitionCells: 4000,
    terrain: { minHeight: -16, maxHeight: 350, seaLevel: -1.5, canyonBiomes: [13] },
  };
  return createWorldGenerator({ seed: 42, version: 1, heightScale: 12, seaLevel: -1.5 }, baseTerrain);
}

function fixture() {
  const generator = generate();
  const origin = { x: 0, z: 0 };
  const scene = new Scene();
  const worldStore = { tileSize: 2, generator, baseTerrain: generator.source };
  const view = new MacroFarTerrainView({ scene, worldStore, floatingOrigin: { getState: () => origin },
    config: { ...config, world: { ...config.world, farTerrain: far } } });
  return { view, origin, scene, worldStore };
}

function finish(view, sliced = false) {
  for (let i = 0; i < 500 && !view.getPreparationStatus().ready; i++) {
    let count = 0;
    view.update(sliced ? () => ++count >= 2 : null);
  }
  assert.ok(view.getPreparationStatus().ready);
}

test('vista config bounds memory, blend widths, draw count and canonical profiles', () => {
  validateFarTerrainConfig(far);
  for (const patch of [{ sectors: 41 }, { splitMeters: 59999 }, { fadeStartMeters: 9999 },
    { profiles: { 0: 'dunes' } }, { duneHeightMeters: NaN }, { cavityStrength: 1.1 }]) {
    assert.throws(() => validateFarTerrainConfig({ ...far, vista: { ...vista, ...patch } }), /vista/);
  }
});

test('border follows dry land only, with deterministic biome relief and untouched gameplay', () => {
  const signatures = new Set();
  for (const tile of [1, 2, 4, 6, 7, 10, 11, 13]) {
    const generator = generate(tile);
    const relief = new VistaRelief(generator, 2, vista);
    const water = generator.sampleMacroColumn(-10000, 0);
    assert.deepEqual(relief.sample(-10000, 0, water), water);
    const base = generator.sampleMacroColumn(11000, -1000);
    const beyond = relief.sampleMacroColumn(40000, -1000);
    assert.equal(relief.sample(40000, -1000, beyond), beyond);
    const before = generator.sampleHeight(11000, -1000);
    const sample = relief.sample(11000, -1000, base);
    assert.equal(sample.tileId, tile === 13 ? 32 : tile);
    assert.ok(sample.height > 0);
    assert.deepEqual(sample, relief.sample(11000, -1000, base));
    assert.deepEqual(generator.sampleMacroColumn(11000, -1000), base);
    assert.equal(generator.sampleHeight(11000, -1000), before);
    signatures.add(sample.height);
  }
  assert.equal(signatures.size, 8);
});

test('refinement closes every interior edge and bounds both ends of each vertex fade', () => {
  const { view } = fixture();
  finish(view);
  const { mesh, vista: sectors, positions, pendingLift } = view;
  assert.ok(sectors.stats.extraVertices > 0);
  assert.equal(mesh.children.length, vista.sectors);
  const edges = new Map(), point = new Vector3();
  for (const part of [mesh, ...mesh.children]) {
    const g = part.geometry;
    const indices = g.index.array.subarray(0, g.drawRange.count);
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i], b = indices[i % 3 === 2 ? i - 2 : i + 1];
      assert.notEqual(a, b);
      const key = Math.min(a, b) + ':' + Math.max(a, b);
      edges.set(key, (edges.get(key) ?? 0) + 1);
      if (part === mesh) continue;
      assert.ok(part.frustumCulled && !part.castShadow && part.userData.excludeFromCubeReflection);
      point.fromArray(positions, a * 3);
      assert.ok(g.boundingBox.containsPoint(point));
      point.y -= pendingLift[a];
      assert.ok(g.boundingBox.containsPoint(point));
    }
  }
  for (const [edge, count] of edges) {
    if (count === 2) continue;
    assert.equal(count, 1);
    for (const i of edge.split(':').map(Number)) {
      const r = Math.hypot(positions[i * 3], positions[i * 3 + 2]);
      assert.ok(Math.abs(r - far.innerRadiusMeters) < 0.1 || r > far.radiusMeters * 0.99, edge);
    }
  }
  const camera = new PerspectiveCamera(65, 1.7, 0.1, 75000);
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().copy(camera.projectionMatrix));
  const visible = mesh.children.filter(part => frustum.intersectsObject(part)).length;
  assert.ok(visible > 0 && visible < vista.sectors);
  view.dispose();
});

test('partial rebuilds remain invisible and rebasing publishes identical sliced buffers', () => {
  const a = fixture(), b = fixture();
  finish(a.view);
  finish(b.view, true);
  assert.deepEqual(a.view.positions, b.view.positions);
  const snapshot = a.view.mesh.children.map(part => part.geometry.index.array.slice());
  a.origin.x = 4096;
  a.view.update();
  assert.equal(a.view.mesh.position.x, -4096);
  assert.deepEqual(a.view.mesh.children.map(part => part.geometry.index.array), snapshot);
  a.origin.x = b.origin.x = -8192;
  finish(a.view, true);
  finish(b.view);
  assert.equal(a.view.mesh.position.x, 0);
  assert.deepEqual(a.view.positions, b.view.positions);
  assert.deepEqual(a.view.vista.stats, b.view.vista.stats);
  a.worldStore.baseTerrain = null;
  a.view.update();
  assert.equal(a.view.mesh.visible, false);
  a.view.dispose();
  b.view.dispose();
  assert.equal(a.scene.children.length, 0);
});

test('both shader backends build the transition and texture-free outer material', () => {
  const { view } = fixture();
  finish(view);
  for (const forceWebGL of [false, true]) {
    const renderer = shaderTestRenderer({ forceWebGL });
    const regional = buildShader(view.mesh, renderer);
    const outer = buildShader(view.mesh.children[0], renderer);
    assert.match(outer.vertexShader, /vistaLift/);
    assert.doesNotMatch(outer.fragmentShader, /textureSample|texture\(/);
    assert.ok(outer.fragmentShader.length < regional.fragmentShader.length);
  }
  view.dispose();
});

test('open ocean adds no relief or vertices and does not request gameplay data', () => {
  const { view, origin, worldStore } = fixture();
  origin.x = -100000;
  worldStore.chunkWorker = {};
  const deny = () => assert.fail('requested gameplay terrain, settlement or water preparation');
  worldStore.generator.ensureSettlementField = deny;
  worldStore.generator.ensureTrailGrading = deny;
  worldStore.generator.waterTerrainModel.sampleHeight = deny;
  finish(view);
  assert.equal(view.vista.stats.extraVertices, 0);
  assert.ok(view.pendingLift.every(value => value === 0));
  const liveCount = far.angularResolution * far.radialResolution;
  assert.equal(view.geometry.attributes.position.updateRanges[0].count, liveCount * 3);
  assert.equal(view.vista.stats.triangles + view.geometry.index.count / 3,
    2 * far.angularResolution * (far.radialResolution - 1));
  view.dispose();
});

test('dune field is anchored to canonical cells, with no relief on rivers or lakes', () => {
  const g = generate();
  const field = new VistaRelief(g, 2, vista);
  const x = 3400, z = 433;
  const base = field.sampleMacroColumn(x, z);
  const crest = field.sample(x, z, base);
  assert.ok(crest.height > base.height);
  assert.deepEqual(new VistaRelief(g, 2, vista).sample(x, z, base), crest);
  g.isRiver = () => true;
  assert.deepEqual(field.sample(x, z, base), base);
  const offshore = field.sampleMacroColumn(11000, z);
  assert.equal(field.sample(11000, z, offshore), offshore);
  const lake = Object.create(g);
  Object.defineProperties(lake, {
    isRiver: { value: () => false }, lakeBodies: { value: { levelAt: () => 110 } },
  });
  const lakeField = new VistaRelief(lake, 2, vista);
  assert.equal(lakeField.sample(11000, z, offshore), offshore);
  assert.deepEqual(lakeField.sampleMacroColumn(x, z), { height: 110, tileId: 0 });
});
