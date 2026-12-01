import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  FOREST_GENERATED_SPECIES,
  createForestSpeciesPrototypeGeometry,
} from '../src/editor/stylized/forest/ForestSpeciesGeometry.js';
import { createTreeProxyPrototype } from '../src/editor/stylized/lod/StylizedProxyGeometry.js';

const PROXY_CONFIG = Object.freeze({
  trees: Object.freeze({
    barkTint: '#6b4a30',
    leafTop: '#65a653',
  }),
});

function horizontalDiameter(geometry) {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  return Math.max(size.x, size.z);
}

function disposeProxy(proxy) {
  for (const part of proxy.proxyParts) {
    part.geometry.dispose();
    part.material.dispose();
  }
}

test('snow-painted crowns stay pale in the loading proxy instead of becoming green', () => {
  const parts = [
    { kind: 'trunk', geometry: new THREE.CylinderGeometry(0.2, 0.3, 3) },
    { kind: 'leaf', geometry: new THREE.ConeGeometry(1, 4) },
  ];
  const leaf = parts[1].geometry;
  leaf.translate(0, 3, 0);
  const colors = new Float32Array(leaf.attributes.position.count * 3).fill(0.8);
  leaf.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const proxy = createTreeProxyPrototype(parts, PROXY_CONFIG);
  try {
    const color = proxy.proxyParts.find(part => part.kind === 'leaf').material.color;
    assert.ok(Math.abs(color.r - 0.8) < 1e-6 && Math.abs(color.g - 0.8) < 1e-6 && Math.abs(color.b - 0.8) < 1e-6);
  } finally { disposeProxy(proxy); parts.forEach(part => part.geometry.dispose()); }
});

test('textured crowns do not turn their proxy white from modulating vertex colours', () => {
  const leaf = new THREE.ConeGeometry(1, 4);
  leaf.translate(0, 3, 0);
  leaf.setAttribute('color', new THREE.BufferAttribute(new Float32Array(leaf.attributes.position.count * 3).fill(1), 3));
  const texture = new THREE.Texture();
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const parts = [{ kind: 'trunk', geometry: new THREE.CylinderGeometry(0.2, 0.3, 3) }, { kind: 'leaf', geometry: leaf, material }];
  const proxy = createTreeProxyPrototype(parts, PROXY_CONFIG);
  try {
    // An unreadable map (no image here, KTX2 in the world) falls back to the canopy grade, not white.
    const color = proxy.proxyParts.find(part => part.kind === 'leaf').material.color;
    assert.notEqual(color.getHexString(), 'ffffff');
    assert.ok(color.g > color.r && color.g > color.b, color.getHexString());
  } finally { disposeProxy(proxy); parts.forEach(part => part.geometry.dispose()); material.dispose(); texture.dispose(); }
});

test('tree proxies keep branch extents out of the low-LOD trunk diameter', () => {
  const prototypes = createForestSpeciesPrototypeGeometry(FOREST_GENERATED_SPECIES);
  try {
    for (const prototype of prototypes) {
      const proxy = createTreeProxyPrototype(prototype.parts, PROXY_CONFIG);
      try {
        const canopy = proxy.proxyParts.find((part) => part.kind === 'leaf');
        const trunk = proxy.proxyParts.find((part) => part.kind === 'trunk');
        const canopyDiameter = horizontalDiameter(canopy.geometry);

        assert.equal(
          proxy.fallbackImpostorParts,
          undefined,
          `${prototype.speciesId} must reuse proxyParts for loading fallback`,
        );
        assert.ok(
          horizontalDiameter(trunk.geometry) <= canopyDiameter * 0.16,
          `${prototype.speciesId} proxy trunk is wider than 16% of its canopy`,
        );
        const connector = canopy.geometry.userData.trunkConnectorBounds;
        trunk.geometry.computeBoundingBox();
        const trunkBounds = trunk.geometry.boundingBox;
        const connectorContainsTrunkAxis = (
          trunkBounds.getCenter(new THREE.Vector3()).x >= connector.min[0]
          && trunkBounds.getCenter(new THREE.Vector3()).x <= connector.max[0]
          && trunkBounds.getCenter(new THREE.Vector3()).z >= connector.min[2]
          && trunkBounds.getCenter(new THREE.Vector3()).z <= connector.max[2]
        );
        const connectorOverlapsTrunk = (
          Math.min(connector.max[1], trunkBounds.max.y)
          > Math.max(connector.min[1], trunkBounds.min.y)
        );
        assert.ok(
          connectorContainsTrunkAxis && connectorOverlapsTrunk,
          `${prototype.speciesId} proxy crown must physically cover the trunk attachment`,
        );
      } finally {
        disposeProxy(proxy);
      }
    }
  } finally {
    for (const prototype of prototypes) {
      for (const part of prototype.parts) part.geometry.dispose();
    }
  }
});


test('conifer proxy retains the authored horizontal crown envelope', () => {
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 3);
  const leaf = new THREE.ConeGeometry(3, 5, 16);
  leaf.translate(0, 3, 0);
  const sourceMaterial = new THREE.MeshBasicMaterial();
  sourceMaterial.userData.crownProfileKey = 'conifer';
  const proxy = createTreeProxyPrototype([{ kind: 'trunk', geometry: trunk },
    { kind: 'leaf', geometry: leaf, material: sourceMaterial }], PROXY_CONFIG);
  try {
    leaf.computeBoundingBox();
    const original = leaf.boundingBox.getSize(new THREE.Vector3());
    const actual = proxy.proxyParts[0].geometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(actual.x >= original.x - 1e-5);
    assert.ok(actual.z >= original.z - 1e-5);
  } finally { disposeProxy(proxy); trunk.dispose(); leaf.dispose(); sourceMaterial.dispose(); }
});

test('sparse conifer tiers keep their width but not a solid cone, and dense ones stay solid', () => {
  const build = (leaves) => {
    const trunk = new THREE.CylinderGeometry(0.1, 0.2, 10, 8);
    trunk.translate(0, 5, 0);
    const material = new THREE.MeshBasicMaterial();
    material.userData.crownProfileKey = 'conifer';
    const proxy = createTreeProxyPrototype([{ kind: 'trunk', geometry: trunk },
      ...leaves.map(geometry => ({ kind: 'leaf', geometry, material }))], PROXY_CONFIG);
    const crown = proxy.proxyParts.find(part => part.kind === 'leaf').geometry;
    const position = crown.getAttribute('position');
    // Area of the crown seen from the side, counting each closed tier's front and back.
    let side = 0;
    for (let i = 0; i < position.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, i + k));
      side += Math.abs(b.sub(a).cross(c.sub(a)).z) / 4;
    }
    const width = crown.boundingBox.getSize(new THREE.Vector3()).x;
    const count = position.count;
    disposeProxy(proxy);
    trunk.dispose(); material.dispose(); leaves.forEach(geometry => geometry.dispose());
    return { side, width, count };
  };
  const sprays = [2, 4, 6, 8].map(y => new THREE.BoxGeometry(6, 0.1, 6).translate(0, y, 0));
  const sparse = build(sprays);
  // Upright leaves hidden behind each other add no silhouette.
  const layered = build([2, 4, 6, 8].flatMap(y => [-2, -1, 0, 1, 2].flatMap(offset => [
    new THREE.BoxGeometry(6, 0.3, 0.02).translate(0, y, offset),
    new THREE.BoxGeometry(0.02, 0.3, 6).translate(offset, y, 0),
  ])));
  assert.ok(layered.side < sparse.side * 2.5, `layered ${layered.side}, sparse ${sparse.side}`);
  const dense = build([new THREE.ConeGeometry(3, 8, 24, 8).translate(0, 5, 0)]);
  assert.ok(sparse.width >= 6 - 1e-4, `flat sprays keep their reach (${sparse.width})`);
  assert.ok(dense.width >= 5.9);
  assert.ok(layered.side < dense.side * 0.75, `layered ${layered.side}, dense ${dense.side}`);
  assert.ok(sparse.side < dense.side * 0.5, `sparse ${sparse.side}, dense ${dense.side}`);
  assert.ok(dense.side > 8, `a dense crown keeps full tiers (${dense.side})`);
  assert.equal(sparse.count, dense.count, 'density never changes the vertex count');
});

test('conifer proxies follow one-sided, bare and leaning sources', () => {
  // A trunk leaning from x = 0 to x = 1, one branch tip far to +x, and foliage only low down.
  const trunk = new THREE.CylinderGeometry(0.1, 0.2, 10, 8);
  trunk.translate(0, 5, 0);
  const trunkPosition = trunk.getAttribute('position');
  for (let i = 0; i < trunkPosition.count; i++) {
    trunkPosition.setX(i, trunkPosition.getX(i) + trunkPosition.getY(i) / 10);
  }
  const branch = new THREE.BoxGeometry(6, 0.1, 0.1);
  branch.translate(3, 3, 0);
  const foliage = new THREE.BoxGeometry(5, 1, 1);
  foliage.translate(2.5, 2.5, 0);
  const tip = new THREE.BoxGeometry(0.3, 0.3, 0.3);
  tip.translate(0.95, 9.5, 0);
  const material = new THREE.MeshBasicMaterial();
  material.userData.crownProfileKey = 'conifer';
  const proxy = createTreeProxyPrototype([
    { kind: 'trunk', geometry: trunk }, { kind: 'trunk', geometry: branch },
    { kind: 'leaf', geometry: foliage, material }, { kind: 'leaf', geometry: tip, material },
  ], PROXY_CONFIG);
  try {
    const crown = proxy.proxyParts.find(part => part.kind === 'leaf').geometry.getAttribute('position');
    const reach = (above, below) => {
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < crown.count; i++) {
        const y = crown.getY(i);
        if (y < above || y > below) continue;
        min = Math.min(min, crown.getX(i)); max = Math.max(max, crown.getX(i));
      }
      return { left: 0.25 - min, right: max - 0.25, width: max - min };
    };
    const low = reach(1.5, 3.5), high = reach(6.5, 9);
    assert.ok(low.right > low.left * 3, `one-sided foliage stays one-sided (${low.left}, ${low.right})`);
    assert.ok(high.width < low.width * 0.35, `bare branches gain no solid tiers (${high.width}, ${low.width})`);
    const stem = proxy.proxyParts.find(part => part.kind === 'trunk').geometry;
    const position = stem.getAttribute('position');
    const centre = wanted => {
      let sum = 0, count = 0;
      for (let i = 0; i < position.count; i++) if (Math.abs(position.getY(i) - wanted) < 0.01) { sum += position.getX(i); count++; }
      return sum / count;
    };
    assert.ok(Math.abs(centre(0)) < 0.15 && Math.abs(centre(10) - 1) < 0.15, `trunk follows its lean (${centre(0)}, ${centre(10)})`);
  } finally {
    disposeProxy(proxy);
    for (const geometry of [trunk, branch, foliage, tip]) geometry.dispose();
    material.dispose();
  }
});

test('the proxy trunk takes its near trunk\'s measured bark colour, graded alike', () => {
  const leaf = new THREE.ConeGeometry(1, 4).translate(0, 3, 0);
  const bark = new THREE.MeshBasicMaterial();
  bark.userData.proxyBark = [0.3, 0.2, 0.1];
  const parts = [{ kind: 'trunk', geometry: new THREE.CylinderGeometry(0.2, 0.3, 3), material: bark }, { kind: 'leaf', geometry: leaf }];
  const plain = createTreeProxyPrototype(parts, PROXY_CONFIG);
  const graded = createTreeProxyPrototype(parts, { trees: { ...PROXY_CONFIG.trees, barkGrade: { strength: 1, contrast: 0.5, pivot: 0.2, saturation: 1 } } });
  try {
    const color = (proxy) => proxy.proxyParts.find(part => part.kind === 'trunk').material.color.toArray();
    assert.deepEqual(color(plain).map(v => +v.toFixed(5)), [0.3, 0.2, 0.1]);
    assert.deepEqual(color(graded).map(v => +v.toFixed(5)), [0.25, 0.2, 0.15]);
  } finally { disposeProxy(plain); disposeProxy(graded); parts.forEach(part => part.geometry.dispose()); bark.dispose(); }
});
