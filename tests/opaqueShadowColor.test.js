import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { uniform, vec4 } from 'three/tsl';
import { buildShader, shaderTestRenderer } from '../test/helpers/buildShader.js';
import { installOpaqueShadowColor } from '../src/render/shadows/OpaqueShadowColor.js';
import { createInstancedRenderers } from '../src/editor/stylized/lod/StylizedLodRuntime.js';
import { createStylizedRockMaterial } from '../src/editor/stylized/StylizedRockView.js';
import { resolveRockWeathering } from '../src/editor/stylized/rockWeathering.js';
import { createRockSnowCapMaterial } from '../src/editor/stylized/snow/RockSnowCapMaterial.js';
import { createAuthoredTrunkMaterial, createStylizedLeafMaterial } from '../src/editor/stylized/StylizedTreeMaterials.js';
import { createStylizedTrunkMaterial } from '../src/editor/stylized/forest/TreeBarkMaterial.js';
import { createProceduralBarkTextures } from '../src/editor/stylized/forest/ProceduralBarkTextures.js';

const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
const pixel = () => new THREE.DataTexture(new Uint8Array([180, 128, 90, 255]), 1, 1);

function rock(source, family = null) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  geometry.computeBoundingBox();
  return { geometry, kind: 'rock', instanceSurface: true, instanceBiomeLook: true,
    material: createStylizedRockMaterial(source && new THREE.Mesh(geometry, source), config,
      { settings: resolveRockWeathering(config.rocks.weathering), seaLevel: 0 }, geometry, { family }) };
}

function tree(kind, create) {
  const geometry = new THREE.CylinderGeometry(0.5, 0.8, 10, 8, 4);
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3).fill(1), 3));
  return { geometry, kind, material: create(geometry) };
}

const leaf = (options = {}) => geometry => createStylizedLeafMaterial({ config, time: uniform(0), geometry,
  bounds: { minY: -5, maxY: 5 }, canopyBounds: { min: [-1, -5, -1], max: [1, 5, 1] }, ...options });

const CASTERS = {
  'textured rock': () => rock(new THREE.MeshStandardMaterial({ map: pixel() })),
  'procedural rock': () => rock(null),
  'rock snow cap': () => {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    return { geometry, kind: 'rock', instanceBiomeLook: true, material: createRockSnowCapMaterial({ snowSource: 'biomeLook' }) };
  },
  'textured crown': () => tree('leaf', leaf({ preserveSourceColor: true,
    source: new THREE.MeshStandardMaterial({ map: pixel(), alphaTest: 0.4 }) })),
  'vertex-painted crown': () => tree('leaf', leaf({ preserveSourceColor: true, vertexColor: true })),
  'palette crown': () => tree('leaf', leaf()),
  'authored trunk': () => tree('trunk', () => createAuthoredTrunkMaterial({
    source: new THREE.MeshStandardMaterial({ map: pixel() }), config })),
  'procedural-bark trunk': () => tree('trunk', () => createAuthoredTrunkMaterial({
    source: new THREE.MeshLambertMaterial(), config,
    barkTextures: createProceduralBarkTextures({ profile: 'birch', resolution: 16 }) })),
  'stylized trunk': () => tree('trunk', () => createStylizedTrunkMaterial({ config,
    textures: { color: pixel(), ao: pixel(), height: pixel() } })),
};

/** The instanced mesh the LOD runtime builds for a near caster. */
function caster(part) {
  const [[mesh]] = createInstancedRenderers({ root: new THREE.Group(), partsByPrototype: [[part]], capacity: 4,
    name: 'caster', castShadow: true, castLeafShadow: true, tintLeaves: part.kind !== 'rock' });
  mesh.count = 1;
  return mesh;
}

/** Three's shadow-pass override for `material`, as Renderer.renderObject assembles it. */
function buildShadow(mesh, material, installed) {
  const renderer = shaderTestRenderer();
  if (installed) installOpaqueShadowColor(renderer);
  const { colorNode, positionNode } = renderer._getShadowNodes(material);
  const shadow = new THREE.NodeMaterial();
  shadow.isShadowPassMaterial = true;
  shadow.fog = false;
  shadow.colorNode = colorNode ?? vec4(0, 0, 0, 1);
  shadow.positionNode = positionNode;
  shadow._alphaTest = material.alphaTest;
  const drawn = Object.assign(Object.create(mesh), { material: shadow });
  const { fragmentShader, vertexShader } = buildShader(drawn, renderer);
  return { fragmentShader, vertexShader };
}

const discards = shader => (shader.match(/\bdiscard\b/g) ?? []).length;

for (const [name, create] of Object.entries(CASTERS)) {
  test(`${name} shadows skip the colour graph and keep their silhouette`, () => {
    const mesh = caster(create());
    const { material } = mesh;
    assert.equal(material.userData.opaqueShadowColor, true);
    const color = material.colorNode;

    // The declaration is only safe while the colour has no alpha to drop.
    const main = buildShader(mesh);
    main.setShaderStage('fragment');
    assert.equal(main.getTypeLength(color.getNodeType(main)), 3);

    const stock = buildShadow(mesh, material, false);
    const light = buildShadow(mesh, material, true);
    assert.equal(material.colorNode, color, 'the main pass keeps its colour');
    assert.ok(light.fragmentShader.length < stock.fragmentShader.length);
    assert.equal(discards(light.fragmentShader), discards(stock.fragmentShader), 'cutouts and masks still discard');
    if (material.map) assert.match(light.fragmentShader, /texture(?:Sample|Load)/, 'the map cutout still shapes the shadow');
  });
}

test('materials that are not declared keep their own shadow alpha', () => {
  const material = new THREE.MeshStandardNodeMaterial();
  material.colorNode = vec4(1, 1, 1, 0.5);
  const seen = [];
  const shared = { _getShadowNodes: value => { seen.push(value.colorNode); } };
  installOpaqueShadowColor(shared);
  shared._getShadowNodes(material);
  material.userData.opaqueShadowColor = true;
  const color = material.colorNode;
  shared._getShadowNodes(material);
  assert.deepEqual(seen, [color, null]);
  assert.equal(material.colorNode, color);

  const [[mesh]] = createInstancedRenderers({ root: new THREE.Group(), capacity: 1, name: 'building', castShadow: true,
    partsByPrototype: [[{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardNodeMaterial() }]] });
  assert.equal(mesh.material.userData.opaqueShadowColor, undefined);
});
