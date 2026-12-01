import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three/webgpu';
import { buildWinterVegetationPrototypes } from '../src/editor/stylized/flora/winterVegetationPrototypes.js';
import { BUSH_PROXY_TRIANGLES, createBushProxyPrototype } from '../src/editor/stylized/BushRenderAssets.js';
import { rasterizeUvTriangle, buildMaterialUvCoverageMask } from '../scripts/lib/uv-atlas-coverage.mjs';

const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test('winter shrub prototypes record vertex-color ramps and their proxies match near luminance instead of green palette', () => {
  const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;
  const prototypes = buildWinterVegetationPrototypes(config);
  assert.equal(prototypes.length, 4);

  for (const proto of prototypes) {
    const ramp = proto.material.userData.proxyDirectRamp;
    assert.ok(ramp, `${proto.id} publishes proxyDirectRamp`);
    assert.equal(ramp.base.length, 3);
    assert.equal(ramp.tip.length, 3);

    const proxy = createBushProxyPrototype(proto, {
      config,
      tileId: proto.paletteTileId,
      biomeLook: true,
    });
    assert.ok(proxy.material.isMeshLambertNodeMaterial);
    assert.equal(proxy.material.foliageWrapDiffuseNode.value, ramp.wrap);

    // Sample proxy base/tip color ramp directly: mid-height luminance should stay close
    // to the winter vertex-color mean (~0.11–0.16), far below palette 10's bright green (~0.23).
    const avgLuma = (luma(ramp.base) + luma(ramp.tip)) * 0.5;
    assert.ok(avgLuma > 0.09 && avgLuma < 0.18, `${proto.id} ramp luma ${avgLuma} stays dormant`);
    // Dormant winter shrubs are neutral/brown/straw (red >= green), never bright green.
    assert.ok(ramp.tip[0] >= ramp.tip[1], `${proto.id} tip stays dormant (${ramp.tip})`);
  }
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
  assert.ok(proxy.material.alphaTest >= 0.24 && proxy.material.alphaTest <= 0.35);
});
