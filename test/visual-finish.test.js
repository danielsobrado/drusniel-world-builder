import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { float, normalViewGeometry, vec3 } from 'three/tsl';
import { climateAccent, finish, finishUrl, grass, meadowTrial, paletteFor, pigmentFor, resolveFinish } from '../src/config/VisualFinish.js';
import { applyCrownProfileNormals, crownMacroNormalNode, DEFAULT_CROWN_PROFILES } from '../src/editor/stylized/forest/crownProfile.js';
import { bandStemCount, grassTrianglesPerBlade, lodBandVectors, meadowCardFadeRange } from '../src/editor/stylized/meadow/meadowGrassLayout.js';
import { meadowCalmNormal } from '../src/editor/stylized/meadow/meadowBladeNormals.js';
import { SettlementMaterialCanon } from '../src/editor/world/settlements/view/SettlementMaterialCanon.js';
import { paneFrames } from '../src/labs/paneFrames.js';
import { paneRoom } from '../src/render/materials/PaneRoom.js';
import { roomAtlas } from '../src/render/materials/RoomAtlas.js';
import { reliefMap, surfaceRelief, townPigment } from '../src/render/materials/TownFinish.js';

test('isolated experiments are cleared on switching finish, keeping the world', () => {
  const search = '?finish=realistic&crowns=1&grassGroup=8&seed=90';
  const trial = resolveFinish(search);
  assert.ok(trial.crowns && !trial.edges && !trial.panes && trial.group === 8);
  const url = new URL(finishUrl('https://example.org/' + search, 'drusniel'));
  assert.equal(url.search, '?finish=drusniel&seed=90');
  assert.equal(resolveFinish('?grassGroup=7').group, null);
  assert.deepEqual(climateAccent({}), [1, 1, 1]);
  const [r, g, b] = climateAccent({ wetland: 0.4, boreal: 0.6 });
  assert.ok(Math.abs(r * 0.2126 + g * 0.7152 + b * 0.0722 - 1) < 1e-6);
  assert.equal(paletteFor('__proto__'), paletteFor(null));
  assert.match(pigmentFor(paletteFor(null), 'roof'), /^#[a-f\d]{6}$/i);
});

test('grass trial isolates grouping from segment reduction without changing coverage inputs', () => {
  const lod = { high: { detail: 5, density: 12.6 }, low: { detail: 2, density: 3 } };
  const original = { blades: 1, maxDetail: 3, radius: 0.12 };
  const a = meadowTrial(lod, original, resolveFinish('?finish=realistic'));
  assert.equal(a.lod, lod);
  for (const n of [1, 4, 8, 16]) {
    const b = meadowTrial(lod, original, resolveFinish(`?finish=realistic&grassGroup=${n}`));
    assert.equal(b.lod.high.detail, 5);
    assert.equal(b.clump.blades, n);
    assert.ok(bandStemCount(8, 12.6) - bandStemCount(8, 12.6, n) * n < n);
  }
  const c = meadowTrial(lod, original, resolveFinish('?grassDetail=1'));
  assert.equal(grassTrianglesPerBlade(c.lod.high.detail), 7);
  assert.equal(c.lod.low.detail, 2);
  assert.equal(c.lod.high.density, lod.high.density);
});

test('the lab grass has a setting and a switch of its own, whatever the finish', () => {
  for (const name of ['realistic', 'drusniel']) {
    assert.equal(resolveFinish(`?finish=${name}`).meadow, grass.lab.enabled);
    assert.equal(resolveFinish(`?finish=${name}&labGrass=0`).meadow, false);
    assert.equal(resolveFinish(`?finish=${name}&labGrass=1`).meadow, true);
  }
});

test('blade light and normals follow the lab grass setting, and stay as they were without it', () => {
  const ground = vec3(0, 1, 0), blade = vec3(1, 0, 0), calmed = meadowCalmNormal(blade, ground, float(5));
  assert.equal(calmed === blade, !finish.meadow);
});

const bounds = { min: [-1, -1, -1], max: [1, 1, 1] };
test('crown profiles give unit normals without moving the silhouette', () => {
  for (const profile of Object.values(DEFAULT_CROWN_PROFILES)) {
    const g = new THREE.BoxGeometry(2, 2, 2);
    const before = g.attributes.position.array.slice();
    applyCrownProfileNormals(g, bounds, profile);
    assert.deepEqual(g.attributes.position.array, before);
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5);
  }
});

test('pane projection is local, excludes water and unmatched doors and mirrors with the wall', () => {
  for (const nz of [-1, 1]) {
    const win = { x: 3, z: 0, sill: 1, head: 2, width: 1, nx: 0, nz };
    const result = paneFrames([3.25, 1.5, 0, 3, 1.5, 0, 12, 1, 0], [0, 0, nz, 0, 1, 0, 0, 0, nz], [win], 'smithy', 0);
    assert.deepEqual([...result], [0.25 * nz, 0, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  }
  assert.equal(roomAtlas(), roomAtlas());
  assert.notEqual(reliefMap(true), reliefMap(false));
});

test('different palette owners cannot reuse the wrong graded material', () => {
  const canon = new SettlementMaterialCanon();
  const adopt = roof => canon.adopt({ finishScopes: { roof } }, { roof: new THREE.MeshStandardMaterial() }, true).materials.roof;
  const a = adopt('a');
  assert.equal(a, adopt('a'));
  assert.notEqual(a, adopt('b'));
  canon.clear();
});

for (const Builder of [THREE.WGSLNodeBuilder, THREE.GLSLNodeBuilder]) {
  test(`${Builder.name} generates pane, relief and crown shaders without a GPU`, () => {
    const renderer = new THREE.WebGPURenderer({ canvas: { width: 256, height: 256, style: {}, addEventListener() {} } });
    renderer.hasFeature = () => false;
    renderer._bindings = { getSharedBindGroup: group => group };
    const material = new THREE.MeshStandardNodeMaterial();
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('paneFrame', new THREE.Float32BufferAttribute(new Float32Array(96), 4));
    geometry.setAttribute('houseRelief', new THREE.Float32BufferAttribute(new Float32Array(24), 1));
    material.emissiveNode = paneRoom(vec3(0.5), float(0.5), float(0.5));
    const detail = surfaceRelief(true, normalViewGeometry);
    material.colorNode = townPigment(vec3(0.5), 'roof', paletteFor(null), false, float(1)).mul(detail.gain);
    material.normalNode = detail.normal;
    material.roughnessNode = detail.roughness;
    material.positionNode = crownMacroNormalNode(bounds);
    const builder = new Builder(new THREE.Mesh(geometry, material), renderer);
    builder.camera = new THREE.PerspectiveCamera();
    builder.scene = new THREE.Scene();
    builder.build();
    assert.match(builder.fragmentShader, /textureSampleLevel|textureLod/);
    assert.doesNotMatch(builder.vertexShader + builder.fragmentShader, /NaN|undefined/);
  });
}

test('cards arrive when the first retiring blade band begins to thin', () => {
  const lod = Object.fromEntries(['high', 'medium', 'low', 'veryLow'].map((key, i) =>
    [key, { density: [12, 12, 6, 3][i], distance: [0.12, 0.28, 0.6, 1][i] }]));
  const settings = { lod, tileSize: 8, maxDistance: 50 };
  const control = lodBandVectors(settings);
  for (const fadeScale of [1, grass.fade, 3]) {
    const trial = { ...settings, fadeScale };
    const bands = lodBandVectors(trial);
    const [start, end] = meadowCardFadeRange(trial);
    assert.equal(start, bands[1][0] - bands[1][3]);
    assert.equal(end, 40);
    if (fadeScale === grass.fade) assert.ok(start > settings.tileSize);
    assert.ok(bands[1][3] >= control[1][3]);
    bands.forEach(([distance, count, next, width], i) => {
      assert.deepEqual([distance, count, next], control[i].slice(0, 3));
      assert.ok(width <= distance - (bands[i - 1]?.[0] ?? 0));
    });
  }
});

test('projection preserves window aspect, including upper floors and rotated walls', () => {
  const window = { x: 2, z: -3, nx: 1, nz: 0, width: 1, sill: 3 };
  const project = win => paneFrames([2, 3.5, -3.25], [1, 0, 0], [win], 'bakery', 42);
  assert.deepEqual([...project({ ...window, head: 5 })], [0.25, -0.25, 2, 0.5]);
  assert.ok(Math.abs(project(window)[3] - 1 / 1.3) < 1e-6);
  assert.deepEqual([...project({ ...window, width: 0 })], [0, 0, 0, 0]);
});
