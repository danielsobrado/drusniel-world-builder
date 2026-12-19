import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { addProxySnowTufts, buildWinterVegetationPrototypes } from '../src/editor/stylized/flora/winterVegetationPrototypes.js';
import { OrganicMeshBuilder } from '../src/editor/stylized/flora/floraMeshPrimitives.js';
import { BUSH_PROXY_TRIANGLES, createBushProxyPrototype } from '../src/editor/stylized/BushRenderAssets.js';
import { rasterizeUvTriangle, buildMaterialUvCoverageMask } from '../scripts/lib/uv-atlas-coverage.mjs';

const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('winter proxies preserve dormant vertex colors within the shrub triangle budget', () => {
  const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
  const prototypes = buildWinterVegetationPrototypes(config);
  assert.ok(prototypes.length > 0, 'winter prototypes are built');

  for (const proto of prototypes) {
    const proxy = createBushProxyPrototype(proto, {
      config,
      tileId: proto.paletteTileId,
      biomeLook: true,
    });
    assert.equal(proxy.geometry, proto.proxyGeometry);
    assert.ok(proxy.material.isMeshLambertNodeMaterial);
    assert.equal(proxy.material.name, proto.material.name);
    assert.equal(proxy.material.map, null);
    assert.ok(proxy.geometry.index.count / 3 <= BUSH_PROXY_TRIANGLES);
    const colors = proxy.geometry.getAttribute('color').array;
    assert.ok(luma(colors) < 0.18, `${proto.id} root stays dormant`);
    const dormant = colors.filter((value, i) => i % 3 === 0 && value >= colors[i + 1]).length;
    assert.ok(dormant >= colors.length / 3 * 0.8, `${proto.id} is mostly dormant wood or dry grass`);
    proxy.geometry.dispose();
    proxy.material.dispose();
    proto.geometry.dispose();
    proto.material.dispose();
  }
});

test('winter proxy snow tufts fill only the triangle budget left by the stems, facing the sky', () => {
  const tuft = (x) => ({
    center: [x, 0.3, 0], radiusX: 0.04, radiusY: 0.02, radiusZ: 0.04,
    colorBase: new THREE.Color('#c7d6e8'), colorTop: new THREE.Color('#ebf2f9'),
  });
  const builder = new OrganicMeshBuilder();
  builder.indices.push(...new Array(3 * 92).fill(0));
  const tufts = [0, 1, 2, 3, 4].map(tuft);
  assert.equal(addProxySnowTufts(builder, tufts, 100), 2, 'two 3-triangle tufts fit in 8 free triangles');
  assert.equal(builder.indices.length / 3, 98);
  // Picked evenly across the near tufts, not the first two.
  assert.deepEqual([builder.positions[0], builder.positions[12]].map(Math.round), [0, 2]);
  assert.equal(addProxySnowTufts(builder, tufts, 100), 0, 'a full budget draws none');

  const lone = new OrganicMeshBuilder();
  addProxySnowTufts(lone, [tuft(0)], 100);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(lone.positions, 3));
  geometry.setIndex(lone.indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < normals.count; i += 1) assert.ok(normals.getY(i) > 0.5, 'snow is lit as a top, not an underside');
});

test('rasterizeUvTriangle marks only covered UV texels and handles wrap-around', () => {
  const width = 16;
  const height = 16;
  const mask = new Uint8Array(width * height);
  // Cover only top-left quadrant [0..4, 0..4]
  rasterizeUvTriangle(mask, width, height, [0, 0], [4, 0], [0, 4]);
  assert.equal(mask[0 * width + 0], 1, 'inside corner marked');
  assert.equal(mask[1 * width + 1], 1, 'inside pixel marked');
  assert.equal(mask[12 * width + 12], 0, 'unused far quadrant unmarked');

  // Negative UV wraps cleanly to right/bottom edge
  const wrapMask = new Uint8Array(width * height);
  rasterizeUvTriangle(wrapMask, width, height, [-1, -1], [-0.2, -1], [-1, -0.2]);
  assert.equal(wrapMask[(height - 1) * width + (width - 1)], 1, 'wrapped negative texel marked');
});

test('buildMaterialUvCoverageMask applies KHR_texture_transform and ignores other materials', () => {
  const targetMat = {
    getBaseColorTextureInfo: () => ({
      getTexCoord: () => 0,
      getExtension: (name) => (name === 'KHR_texture_transform'
        ? { getScale: () => [0.5, 0.5], getOffset: () => [0.5, 0.5], getRotation: () => 0 }
        : null),
    }),
  };
  const otherMat = {};
  const uvs = [[0, 0], [1, 0], [0, 1]];
  const fakeDoc = {
    getRoot: () => ({
      listMeshes: () => [{
        listPrimitives: () => [
          {
            getMaterial: () => otherMat,
            getAttribute: () => ({ getCount: () => 3, getElement: (i) => uvs[i] }),
            getIndices: () => null,
          },
          {
            getMaterial: () => targetMat,
            getAttribute: () => ({ getCount: () => 3, getElement: (i) => uvs[i] }),
            getIndices: () => null,
          },
        ],
      }],
    }),
  };

  const mask = buildMaterialUvCoverageMask(fakeDoc, targetMat, 16, 16);
  assert.ok(mask);
  assert.equal(mask[2 * 16 + 2], 0, 'untransformed top-left quadrant remains uncovered');
  assert.equal(mask[9 * 16 + 9], 1, 'transformed bottom-right quadrant [0.5..1, 0.5..1] is covered');
});

test('textured bush proxies reuse the near leaf atlas with cutout UVs and keep the 100-triangle budget', () => {
  const map = new THREE.DataTexture(new Uint8Array([80, 150, 60, 255]), 1, 1);
  const sourceGeometry = new THREE.BoxGeometry(1.2, 1.0, 1.2);
  const sourceMaterial = new THREE.MeshBasicMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide });
  const proxy = createBushProxyPrototype({ geometry: sourceGeometry, material: sourceMaterial }, { config: {} });

  assert.equal(proxy.geometry.getAttribute('position').count / 3, BUSH_PROXY_TRIANGLES);
  const uv = proxy.geometry.getAttribute('uv');
  assert.ok(uv && uv.count === BUSH_PROXY_TRIANGLES * 3, 'per-face UVs assigned');
  for (let i = 0; i < uv.count; i += 1) {
    assert.ok(uv.getX(i) >= 0.03 && uv.getX(i) <= 0.97, 'U stays inside active atlas bounds');
    assert.ok(uv.getY(i) >= 0.03 && uv.getY(i) <= 0.97, 'V stays inside active atlas bounds');
  }
  assert.equal(proxy.material.map, map, 'reuses resident near atlas with zero extra VRAM');
  assert.equal(proxy.material.userData.proxyTexturedCutout, true);
  assert.equal(proxy.material.side, THREE.DoubleSide);
  assert.ok(proxy.material.opacityNode, 'cutout alpha wired');
  // A closed lobe shell cuts stricter than the sparse near cards, so it lets as much sky through.
  assert.ok(proxy.material.alphaTest > 0.35 && proxy.material.alphaTest <= 0.9);
});
