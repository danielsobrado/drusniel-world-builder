import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  BUSH_CAST_SHADOW,
  BUSH_PROXY_TRIANGLES,
  cloneBushMaterial,
  createBushProxyPrototype,
  resolveBushProxyProfile,
} from '../src/editor/stylized/BushRenderAssets.js';
import { groundGeometry } from '../src/editor/stylized/StylizedPrototypeBake.js';
import { createSourceOpacityNode } from '../src/editor/stylized/lod/StylizedDitheredMaterial.js';
import { StylizedBushView } from '../src/editor/stylized/StylizedBushView.js';
import { buildShader } from '../test/helpers/buildShader.js';

function triangleCount(geometry) {
  return geometry.getIndex()
    ? geometry.getIndex().count / 3
    : geometry.getAttribute('position').count / 3;
}

function sizeOf(geometry) {
  geometry.computeBoundingBox();
  return geometry.boundingBox.getSize(new THREE.Vector3());
}

test('grounding preserves authored foliage normals', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, 1, 0,
    1, 1, 0,
    -1, 3, 0,
    1, 3, 0,
  ], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ], 3));
  const authored = [...geometry.getAttribute('normal').array];

  groundGeometry(geometry);

  assert.deepEqual([...geometry.getAttribute('normal').array], authored);
  geometry.dispose();
});

test('bush materials retain authored texture channels and use cutout rendering', () => {
  const map = new THREE.Texture();
  const alphaMap = new THREE.Texture();
  const normalMap = new THREE.Texture();
  const source = new THREE.MeshStandardMaterial({
    map,
    alphaMap,
    normalMap,
    opacity: 0.8,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.FrontSide,
  });

  const material = cloneBushMaterial(source);

  assert.notEqual(material, source);
  assert.equal(material.isNodeMaterial, true);
  assert.ok(material.colorNode);
  assert.equal(material.map, map);
  assert.equal(material.alphaMap, alphaMap);
  assert.equal(material.normalMap, normalMap);
  assert.equal(material.side, THREE.DoubleSide);
  assert.equal(material.transparent, false);
  assert.equal(material.opacity, 0.8);
  assert.equal(material.depthWrite, true);
  assert.ok(material.alphaTest >= 0.35);
  assert.ok(createSourceOpacityNode(material));
  assert.equal(
    createSourceOpacityNode({ map }).node.uvNode,
    null,
    'optimized glTF texture transforms require an implicit UV node',
  );

  material.dispose();
  source.dispose();
  map.dispose();
  alphaMap.dispose();
  normalMap.dispose();
});

test('bush proxies use fitted volumetric foliage clusters', () => {
  const geometry = new THREE.SphereGeometry(1, 24, 12);
  geometry.scale(1.4, 0.8, 0.9);
  geometry.translate(0, 0.8, 0);
  geometry.computeBoundingBox();
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  const source = {
    geometry,
    material,
    kind: 'bush',
    height: 1.6,
    prototypeId: 'test-bush',
  };

  const proxy = createBushProxyPrototype(source, { color: '#557744' });
  const sourceSize = sizeOf(geometry);
  const proxySize = sizeOf(proxy.geometry);

  assert.equal(triangleCount(proxy.geometry), BUSH_PROXY_TRIANGLES);
  assert.ok(triangleCount(proxy.geometry) < triangleCount(geometry));
  assert.ok(proxySize.distanceTo(sourceSize) < 1e-6);
  assert.equal(proxy.geometry.userData.proxyKind, 'clustered-low-poly-canopy');
  assert.ok(proxy.material.colorNode);
  // Smooth shading under GPU puff normals: faceted lobes read as cut gems at range.
  assert.equal(proxy.material.flatShading, false);
  assert.ok(proxy.material.foliageShapeNormalNode);
  assert.equal(BUSH_CAST_SHADOW, false);
  const position = proxy.geometry.getAttribute('position');
  const normal = proxy.geometry.getAttribute('normal');
  const firstLobeNormals = new Map();
  for (let vertex = 0; vertex < 60; vertex += 1) {
    const key = new THREE.Vector3().fromBufferAttribute(position, vertex).toArray().join(',');
    const direction = new THREE.Vector3().fromBufferAttribute(normal, vertex).toArray();
    if (firstLobeNormals.has(key)) assert.deepEqual(direction, firstLobeNormals.get(key));
    else firstLobeNormals.set(key, direction);
  }
  assert.equal(firstLobeNormals.size, 12);

  proxy.geometry.dispose();
  proxy.material.dispose();
  geometry.dispose();
  material.dispose();
});

test('bush LODs share the authored crown nodes, including the unshaded small-shrub case', () => {
  for (const height of [0.12, 0.38, 1.0]) {
    const geometry = new THREE.BoxGeometry(1, height, 1);
    groundGeometry(geometry);
    const bounds = { min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray() };
    const source = new THREE.MeshStandardMaterial();
    const material = cloneBushMaterial(source, { height, bounds, config: {}, profile: 'savannaThorn' });
    const proxy = createBushProxyPrototype({ geometry, material, height, prototypeId: 'test', proxyProfile: 'savannaThorn' });
    assert.equal(proxy.material.foliageVisibilityNode, material.foliageVisibilityNode);
    assert.equal(proxy.material.foliageShapeNormalNode, material.foliageShapeNormalNode);
    assert.equal(proxy.material.foliageNormalBlendNode, material.foliageNormalBlendNode);
    assert.equal(Boolean(proxy.material.foliageNormalBlendNode), height > 0.15);
    proxy.geometry.dispose();
    proxy.material.dispose();
    material.dispose();
    source.dispose();
    geometry.dispose();
  }
});

test('small textured proxies reuse their atlas lookup for skyward normal blending', () => {
  const map = new THREE.DataTexture(new Uint8Array([40, 120, 60, 255]), 1, 1);
  const source = new THREE.MeshStandardMaterial({ map, alphaTest: 0.35 });
  const geometry = groundGeometry(new THREE.BoxGeometry(1, 0.12, 1));
  const bounds = { min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray() };
  const material = cloneBushMaterial(source, { config: {}, bounds, height: 0.12 });
  const proxy = createBushProxyPrototype({ geometry, material, height: 0.12, prototypeId: 'small' }, { config: {} });
  proxy.geometry.setAttribute('instancePlantRoot', new THREE.InstancedBufferAttribute(new Float32Array(3), 3));
  const mesh = new THREE.InstancedMesh(proxy.geometry, proxy.material, 1);
  const { fragmentShader } = buildShader(mesh);
  assert.equal((fragmentShader.match(/\btextureLoad\(/g) ?? []).length, 1);
  mesh.dispose();
  for (const asset of [map, source, geometry, material, proxy.geometry, proxy.material]) asset.dispose();
});

test('winter stem proxies survive installation and eviction leaves remaining prototype indices usable', () => {
  const terrainView = { scene: new THREE.Scene(), worldStore: {}, getCanonicalHeight: () => 0 };
  const config = { bushes: { enabled: true, residentRadius: 1, perChunk: 1 }, trees: {} };
  const view = new StylizedBushView({ terrainView, config });
  const source = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  view.appendVariants([{ scene: source, definition: { scene: 'warm-test.glb', tileIds: [6] } }]);
  const winterIndices = view.prototypeIndicesByAsset.get('procedural-winter-vegetation');
  assert.equal(winterIndices.length, 4);
  for (const index of winterIndices) {
    const near = view.prototypes[index];
    const proxy = view.proxyPrototypes[index];
    assert.equal(proxy.geometry, near.proxyGeometry);
    assert.equal(proxy.geometry.userData.proxyKind, 'winter-stems');
    assert.ok(triangleCount(proxy.geometry) <= BUSH_PROXY_TRIANGLES);
    assert.equal(Boolean(proxy.material.foliageNormalBlendNode), false);
  }
  const rolls = [0.1, 0.5, 0.9];
  const chosen = () => rolls.map(roll => view.prototypes[view.prototypeIndexForRoll(roll, 10, 20, 30)].prototypeId);
  const before = chosen();
  const disposed = [];
  for (const part of [view.prototypes[0], view.proxyPrototypes[0]]) {
    part.geometry.addEventListener('dispose', () => disposed.push(part.geometry));
    part.material.addEventListener('dispose', () => disposed.push(part.material));
  }
  view.evictVariants(['warm-test.glb']);
  assert.equal(disposed.length, 4);
  assert.deepEqual(view.prototypeIndicesByAsset.get('procedural-winter-vegetation'), [0, 1, 2, 3]);
  assert.equal(view.root.children.length, 8);
  assert.deepEqual(chosen(), before);
  view.appendVariants([{ scene: source, definition: { scene: 'warm-test.glb', tileIds: [6] } }]);
  assert.deepEqual(chosen(), before);
  assert.deepEqual(view.prototypeIndicesByAsset.get('warm-test.glb'), [4]);
  view.dispose();
  source.geometry.dispose();
  source.material.dispose();
});

test('savanna thorn, boreal juniper, and wetland buttonbush get distinct 100-triangle proxy silhouettes', () => {
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-arid-rooibos-01.glb'), 'savannaThorn');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-boreal-juniper-01.glb'), 'borealJuniper');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-swamp-buttonbush-01.glb'), 'swampButtonbush');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush.glb'), 'default');

  const geometry = new THREE.BoxGeometry(2.2, 1.4, 2.0);
  geometry.translate(0, 0.7, 0);
  geometry.computeBoundingBox();
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  const sourceSize = sizeOf(geometry);

  const hashes = new Set();
  for (const scenePath of [
    '/assets/bushes/bush-arid-rooibos-01.glb',
    '/assets/bushes/bush-boreal-juniper-01.glb',
    '/assets/bushes/bush-swamp-buttonbush-01.glb',
  ]) {
    const proxy = createBushProxyPrototype({
      geometry,
      material,
      kind: 'bush',
      height: 1.4,
      prototypeId: 'test',
      scenePath,
    }, { color: '#557744' });
    assert.equal(triangleCount(proxy.geometry), BUSH_PROXY_TRIANGLES);
    assert.ok(sizeOf(proxy.geometry).distanceTo(sourceSize) < 1e-5);
    const pos = proxy.geometry.getAttribute('position').array;
    hashes.add([...pos.slice(0, 24)].map((v) => v.toFixed(3)).join(','));
    proxy.geometry.dispose();
    proxy.material.dispose();
  }
  assert.equal(hashes.size, 3);
  geometry.dispose();
  material.dispose();
});

test('upright saplings, low mounds, tall canes, and broadleaf crowns resolve distinct 100-triangle proxies', () => {
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-taiga-sapling-01.glb'), 'uprightSapling');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-boreal-bilberry-01.glb'), 'lowMound');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-steppe-sagebrush-01.glb'), 'lowMound');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-meadow-gorse-01.glb'), 'lowMound');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bamboo_bush.glb'), 'tallCane');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-arid-ocotillo-01.glb'), 'tallCane');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-tropical-palm-shrub-01.glb'), 'broadleafCrown');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-forest-rhododendron-01.glb'), 'broadleafCrown');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-wetland-willow-01.glb'), 'swampButtonbush');
  assert.equal(resolveBushProxyProfile('/assets/bushes/bush-arid-didelta-01.glb'), 'savannaThorn');

  const geometry = new THREE.BoxGeometry(2.0, 1.5, 2.0);
  geometry.translate(0, 0.75, 0);
  geometry.computeBoundingBox();
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  const hashes = new Set();
  for (const scenePath of [
    '/assets/bushes/bush-taiga-sapling-01.glb',
    '/assets/bushes/bush-boreal-bilberry-01.glb',
    '/assets/bushes/bamboo_bush.glb',
    '/assets/bushes/bush-forest-rhododendron-01.glb', // the palm shrub takes leaf cards (bushCardProxy)
  ]) {
    const proxy = createBushProxyPrototype({
      geometry,
      material,
      kind: 'bush',
      height: 1.5,
      prototypeId: 'test',
      scenePath,
    }, { color: '#557744' });
    assert.equal(triangleCount(proxy.geometry), BUSH_PROXY_TRIANGLES);
    const pos = proxy.geometry.getAttribute('position').array;
    hashes.add([...pos.slice(0, 24)].map((v) => v.toFixed(3)).join(','));
    proxy.geometry.dispose();
    proxy.material.dispose();
  }
  assert.equal(hashes.size, 4);
  geometry.dispose();
  material.dispose();
});
