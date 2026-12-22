import assert from 'node:assert/strict';
import test from 'node:test';

import { FIXTURE_LAYOUT, FIXTURE_ROOM, FIXTURE_SCENES, FIXTURE_SUNS, fixtureSceneId, groundLabel, rayBoxEntry, rayHitsBox } from '../../scripts/lib/vegetation-response/fixtureScene.mjs';
import {
  FIXTURE_ANCHOR, FIXTURE_TILE_ID, canonicalBoxes, createVegetationFixtureDocument, fixtureCameraPose, fixtureCanopyOverlay, fixtureCasterSource,
} from '../../src/editor/performance/qa/vegetationFixture/fixtureWorld.js';
import { FIXTURE_REGIONS, REQUIRED_REGIONS, cameraRays, fixtureCamera, hitRegion, labelFixturePixels, traceFixture } from '../../scripts/lib/vegetation-response/fixturePixels.mjs';
import { regionDifference, repeatNoise, scoreFixtureComparison } from '../../scripts/lib/vegetation-response/fixtureScore.mjs';
import { fixtureShotKey, maskRgb, parseFixtureShots } from '../../scripts/lib/vegetation-response/fixtureShots.mjs';
import { fixtureCommand, fixturePairs, planFixtureGroups, sameFixtureView } from '../../scripts/lib/vegetation-response/fixtureLive.mjs';
import { planVisualCaptures } from '../../scripts/lib/vegetation-response/plan.mjs';
import { loadVegetationResponseManifest } from '../../scripts/lib/vegetation-response/manifest.mjs';
import { registerWscCanopyOverlay, wscCanopyOverlay, wscCanopyOverlayRevision } from '../../src/editor/stylized/groundContact/wscCanopyOverlay.js';

const THRESHOLDS = { minRegionPixels: 256, noiseMultiple: 3, minChangeCodeValues: 1 };

test('rayBoxEntry names the entered face and agrees with rayHitsBox', () => {
  const box = { min: [-1, 0, -1], max: [1, 2, 1] };
  assert.deepEqual(rayBoxEntry([-5, 1, 0], [1, 0, 0], box), { t: 4, axis: 0, sign: -1 });
  assert.deepEqual(rayBoxEntry([0, 5, 0], [0, -1, 0], box), { t: 3, axis: 1, sign: 1 });
  assert.deepEqual(rayBoxEntry([0, 1, 0], [0, 1, 0], box), { t: 0, axis: -1, sign: 0 });
  assert.equal(rayBoxEntry([0, 5, 0], [0, 1, 0], box), null);
  assert.equal(rayHitsBox([0, 5, 0], [0, -1, 0], box), true);
});

test('scenes: every fixture job scene exists; the room camera stands inside the room, in no solid', () => {
  assert.equal(fixtureSceneId({ fixture: 'occlusion', scene: null }), 'occlusion');
  for (const scene of ['dense-fog', 'sealed-room', 'open-doorway']) assert.equal(fixtureSceneId({ fixture: 'visibility', scene }), scene);
  assert.throws(() => fixtureSceneId({ fixture: 'visibility', scene: 'cellar' }));
  const eye = FIXTURE_ROOM.camera.position;
  for (const box of FIXTURE_SCENES['sealed-room'].solids) {
    assert.ok(!(eye.every((v, a) => v >= box.min[a] && v <= box.max[a])), 'camera inside a solid');
  }
  // The doorway: open in one scene, the only gap in the shell; the canopy is never a solid.
  const toward = FIXTURE_ROOM.camera.lookAt.map((v, a) => v - eye[a]);
  assert.ok(FIXTURE_SCENES['open-doorway'].solids.every(box => !rayHitsBox(eye, toward, box)));
  assert.ok(FIXTURE_SCENES['sealed-room'].solids.some(box => rayHitsBox(eye, toward, box)));
  for (const definition of Object.values(FIXTURE_SCENES)) {
    assert.ok(definition.receivers.every(box => definition.solids.includes(box)));
  }
});

test('the fixture document is flat grassland at the anchor height with nothing placed', () => {
  const document = { world: { chunkSize: 64, tileSize: 2, baseTerrain: { kind: 'noise' } }, chunks: [{ x: 0, z: 0 }], objects: [{ id: 1 }] };
  const fixture = createVegetationFixtureDocument(document);
  assert.equal(fixture.world.baseTerrain, null);
  assert.deepEqual(fixture.objects, []);
  assert.deepEqual(fixture.forestEdits.planted, []);
  const heights = fixture.chunks.flatMap(chunk => chunk.heights.map(([, h]) => h));
  const tiles = fixture.chunks.flatMap(chunk => chunk.tiles.map(([, id]) => id));
  assert.ok(heights.length > 0 && heights.every(h => h === FIXTURE_ANCHOR.y));
  assert.ok(tiles.length > 0 && tiles.every(id => id === FIXTURE_TILE_ID));
  const cx = Math.floor(Math.floor(FIXTURE_ANCHOR.x / 2) / 64), cz = Math.floor(Math.floor(-FIXTURE_ANCHOR.z / 2) / 64);
  assert.ok(fixture.chunks.some(chunk => chunk.x === cx && chunk.z === cz), 'the anchor chunk is authored');
});

test('the camera pose faces the layout lookAt under the player YXZ rotation', () => {
  for (const camera of [FIXTURE_LAYOUT.camera, FIXTURE_ROOM.camera]) {
    const pose = fixtureCameraPose(camera);
    assert.equal(pose.x, FIXTURE_ANCHOR.x + camera.position[0]);
    assert.equal(pose.z, FIXTURE_ANCHOR.z + camera.position[2]);
    const forward = [-Math.sin(pose.yaw) * Math.cos(pose.pitch), Math.sin(pose.pitch), -Math.cos(pose.yaw) * Math.cos(pose.pitch)];
    const d = camera.lookAt.map((v, a) => v - camera.position[a]), l = Math.hypot(...d);
    forward.forEach((v, a) => assert.ok(Math.abs(v - d[a] / l) < 1e-12));
  }
});

test('caster feed: the fixture solids join a ready world feed and never vouch alone', () => {
  const boxes = canonicalBoxes(FIXTURE_SCENES.occlusion.solids);
  const roof = boxes[0];
  assert.equal(roof.minX, FIXTURE_ANCHOR.x - 5);
  assert.equal(roof.minY, FIXTURE_ANCHOR.y + 3);
  assert.equal(roof.maxZ, FIXTURE_ANCHOR.z + 2);
  const alone = fixtureCasterSource(null, boxes);
  assert.equal(alone.familiesComplete, false);
  assert.equal(alone.casters(roof).ready, false);
  let revision = 1, ready = true;
  const world = { id: 'collision', familiesComplete: true, revision: () => revision,
    casters: () => ({ ready, boxes: ready ? [{ minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 }] : [] }) };
  const feed = fixtureCasterSource(world, boxes);
  const region = { minX: FIXTURE_ANCHOR.x - 20, maxX: FIXTURE_ANCHOR.x + 20, minY: 0, maxY: 100, minZ: FIXTURE_ANCHOR.z - 20, maxZ: FIXTURE_ANCHOR.z + 20 };
  assert.equal(feed.casters(region).boxes.length, 1 + boxes.length);
  assert.equal(feed.casters({ ...region, minX: 0, maxX: 10 }).boxes.length, 1, 'only overlapping fixture solids');
  const before = feed.revision();
  revision++;
  assert.notEqual(feed.revision(), before);
  ready = false;
  assert.equal(feed.casters(region).ready, false);
});

test('the occlusion scene answers the caster feed alone, so V02 certifies without a walking player', () => {
  const boxes = canonicalBoxes(FIXTURE_SCENES.occlusion.solids);
  const unready = { id: 'collision', familiesComplete: true, revision: () => 1, casters: () => ({ ready: false, boxes: [] }) };
  assert.equal(FIXTURE_SCENES.occlusion.ownsSolids, true);
  const feed = fixtureCasterSource(unready, boxes, { ownsSolids: true });
  const region = { minX: FIXTURE_ANCHOR.x - 20, maxX: FIXTURE_ANCHOR.x + 20, minY: 0, maxY: 100, minZ: FIXTURE_ANCHOR.z - 20, maxZ: FIXTURE_ANCHOR.z + 20 };
  assert.equal(feed.familiesComplete, true);
  assert.deepEqual(feed.casters(region), { ready: true, boxes: [...boxes] });
  for (const id of ['dense-fog', 'sealed-room', 'open-doorway']) assert.ok(!FIXTURE_SCENES[id].ownsSolids, id);
});

test('canopy overlay: 0.9 under the patch, 0 on the rest of the soil, untouched beyond; one colour', () => {
  const overlay = fixtureCanopyOverlay();
  assert.equal(overlay.coverageAt(FIXTURE_ANCHOR.x, FIXTURE_ANCHOR.z), 0.9);
  assert.equal(overlay.coverageAt(FIXTURE_ANCHOR.x + 9, FIXTURE_ANCHOR.z), 0);
  assert.ok(Number.isNaN(overlay.coverageAt(FIXTURE_ANCHOR.x + 13, FIXTURE_ANCHOR.z)));
  const colour = FIXTURE_LAYOUT.canopy.colourLinear.map(v => Math.round(v * 255));
  assert.deepEqual([...overlay.paletteBytes.slice(0, 3)], colour);
  assert.deepEqual([...overlay.paletteBytes.slice(255 * 3)], colour);
  const revision = wscCanopyOverlayRevision();
  const release = registerWscCanopyOverlay(overlay);
  assert.equal(wscCanopyOverlay(), overlay);
  assert.ok(wscCanopyOverlayRevision() > revision);
  release();
  assert.equal(wscCanopyOverlay(), null);
  release();
  assert.equal(wscCanopyOverlayRevision(), revision + 2);
});

test('the WSC texel writer takes the overlay canopy and colour, and only there', async () => {
  const { createWscTexelWriter } = await import('../../src/editor/stylized/groundContact/wscTexelWriter.js');
  const chunkSize = 4, tileSize = 2;
  const slot = { descriptor: { chunkX: 0, chunkZ: 0, originCellX: 0, originCellZ: 0 },
    page: { heights: new Float32Array((chunkSize + 1) ** 2).fill(5), tiles: new Uint8Array(chunkSize * chunkSize).fill(4) } };
  const palette = new Uint8Array(768).fill(100);
  const overlay = { paletteBytes: new Uint8Array(768).fill(7), coverageAt: x => (x < 4 ? 0.9 : Number.NaN) };
  const write = createWscTexelWriter({ soilTable: new Float32Array(768).fill(0.2), forestLitter: [0.1, 0.1, 0.1],
    forestGrassCoreDensity: new Float32Array(256), surfaceEvaluator: null, worldNoisePixels: null,
    slotsByChunk: new Map([['0:0', slot]]), chunkSize, tileSize, chunkWorldSize: chunkSize * tileSize, step: 1,
    canopyPaletteBytes: palette, canopyOverlay: overlay });
  const geo = new Uint16Array(8), base = new Uint8Array(8), eco = new Uint8Array(8), canopy = new Uint8Array(8);
  write(slot, 0, 0, 1, -1, geo, base, eco, 0, 0, canopy);
  write(slot, 0, 0, 6, -1, geo, base, eco, 4, 0, canopy);
  assert.equal(eco[1], Math.round(0.9 * 255));
  assert.deepEqual([...canopy.slice(0, 3)], [7, 7, 7]);
  assert.equal(eco[5], 0);
  assert.deepEqual([...canopy.slice(4, 7)], [100, 100, 100]);
});

test('pixel labels: every required occlusion region is filled at both analytic suns and matches the ground masks', () => {
  for (const sun of Object.values(FIXTURE_SUNS)) {
    const { labels, counts } = labelFixturePixels({ width: 320, height: 180, camera: FIXTURE_LAYOUT.camera, sun, scene: 'occlusion' });
    for (const key of REQUIRED_REGIONS.occlusion) assert.ok(counts[key] > 0, `${key} empty`);
    assert.ok(counts['stone:clear'] + counts['stone:leaf'] + counts['stone:opaque'] > 0, 'stones are seen');
    assert.equal(labels.length, 320 * 180);
    const ray = cameraRays(fixtureCamera(FIXTURE_LAYOUT.camera, 320 / 180));
    for (let i = 0; i < labels.length; i += 97) {
      const key = FIXTURE_REGIONS[labels[i] - 1];
      if (!key?.startsWith('ground:')) continue;
      const { origin, dir } = ray(i % 320, Math.floor(i / 320), 320, 180);
      const hit = traceFixture(origin, dir, FIXTURE_SCENES.occlusion);
      const label = groundLabel(hit.point[0], hit.point[2], sun, { boxes: FIXTURE_SCENES.occlusion.solids });
      const covered = Math.max(Math.abs(hit.point[0]), Math.abs(hit.point[2])) < 6;
      assert.equal(`ground:${label === 'clear' && covered ? 'covered' : label}`, key);
    }
  }
});

test('pixel labels: both captured hours fill every required region, with the low sun\'s canopy shadow beyond the soil', () => {
  // Sun directions recorded by the native captures at 09:00 and 16:00.
  const suns = [[0.28877715809406385, 0.5358267949789967, 0.7934087211177178], [-0.8021129303279357, 0.30901699437494745, 0.5110022937210812]];
  for (const sun of suns) {
    const { counts } = labelFixturePixels({ width: 1600, height: 900, camera: FIXTURE_LAYOUT.camera, sun, scene: 'occlusion' });
    for (const key of REQUIRED_REGIONS.occlusion) assert.ok(counts[key] >= THRESHOLDS.minRegionPixels, `${key} has ${counts[key]}`);
    assert.ok(counts['stone:covered'] >= THRESHOLDS.minRegionPixels);
  }
  const far = (x, z) => ({ kind: 'far', point: [x, 0, z], normal: [0, 1, 0], axis: 1, throughOpening: false });
  assert.equal(hitRegion(far(20.8, -13.2), suns[1], FIXTURE_SCENES.occlusion), 'ground:leaf');
  assert.equal(hitRegion(far(-20, -13), suns[1], FIXTURE_SCENES.occlusion), null, 'other far ground stays unscored');
  assert.equal(hitRegion(far(20.8, -13.2), suns[1], FIXTURE_SCENES['dense-fog']), null);
});

test('pixel labels: open ground, ground under the canopy and the filtered border between them stay apart', () => {
  const sun = FIXTURE_SUNS.east, ground = (x, z) => hitRegion(
    { kind: 'ground', point: [x, 0, z], normal: [0, 1, 0], axis: 1, throughOpening: false }, sun, FIXTURE_SCENES.occlusion);
  assert.equal(ground(4, 4.5), 'ground:covered');
  assert.equal(ground(9, 9), 'ground:clear');
  assert.equal(ground(5.5, 5.5), null);
  assert.equal(ground(6.5, 5.5), null);
});

test('hidden layers: a mesh that streams in while the scene settles is hidden too, or the shot fails', async () => {
  const { Group, Mesh } = await import('three/webgpu');
  const { WorldVisualLayerControls } = await import('../../src/editor/performance/qa/WorldVisualVegetation.js');
  const { keepLayersHidden } = await import('../../src/editor/performance/qa/vegetationFixture/VegetationFixtureStage.js');
  const stage = arrivals => {
    const root = new Group(), late = [];
    root.add(new Mesh());
    const layers = new WorldVisualLayerControls({ stylizedSurface: { treeView: { root } } });
    let settles = 0;
    return { root, late, layers, get settles() { return settles; },
      qa: { setLayers: values => layers.set(values), async settle() {
        settles++;
        if (settles > arrivals) return;
        late.push(new Mesh());
        root.add(late.at(-1));
      } } };
  };
  const streamed = stage(2);
  await keepLayersHidden(streamed.qa, ['trees']);
  assert.equal(streamed.late.length, 2);
  assert.ok(streamed.late.every(mesh => mesh.layers.mask === 0), 'late meshes are hidden');
  assert.equal(streamed.settles, 3, 'one quiet settle ends the wait');
  streamed.layers.restore();
  assert.ok(streamed.late.every(mesh => mesh.layers.mask === 1), 'and shown again afterwards');
  await assert.rejects(keepLayersHidden(stage(Infinity).qa, ['trees']), /kept receiving/);
  const untouched = stage(0);
  await keepLayersHidden(untouched.qa, []);
  assert.equal(untouched.settles, 0);
});

test('pixel labels: the doorway region exists only when the door is open; fog and sealed rooms need none', () => {
  const sun = FIXTURE_SUNS.east;
  const open = labelFixturePixels({ width: 160, height: 90, camera: FIXTURE_ROOM.camera, sun, scene: 'open-doorway' });
  const sealed = labelFixturePixels({ width: 160, height: 90, camera: FIXTURE_ROOM.camera, sun, scene: 'sealed-room' });
  assert.ok(open.counts['doorway:beyond'] > 0);
  assert.equal(sealed.counts['doorway:beyond'], 0);
  assert.deepEqual(REQUIRED_REGIONS['sealed-room'], []);
  assert.throws(() => labelFixturePixels({ width: 4, height: 4, camera: FIXTURE_ROOM.camera, sun: [0, -1, 0], scene: 'sealed-room' }));
  // A face turned from the sun is excluded rather than labelled.
  const hit = { kind: 'stone', point: [0, 0.15, 3.5], normal: [0, 0, -1], axis: 2, throughOpening: false };
  assert.equal(hitRegion(hit, [0, 0.8, 0.6], FIXTURE_SCENES.occlusion), null);
});

const image = (width, height, fill) => {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) data.set(fill(i), i * 3);
  return { data, width, height, channels: 3 };
};

test('scorer: repeat noise, tolerance, green shift and the 256-pixel validity rule', () => {
  const width = 40, height = 20, labels = new Uint8Array(width * height);
  const leaf = FIXTURE_REGIONS.indexOf('ground:leaf') + 1, clear = FIXTURE_REGIONS.indexOf('ground:clear') + 1;
  const opaque = FIXTURE_REGIONS.indexOf('ground:opaque') + 1, covered = FIXTURE_REGIONS.indexOf('ground:covered') + 1;
  for (let i = 0; i < labels.length; i++) labels[i] = i < 300 ? leaf : i < 600 ? clear : i < 700 ? opaque : 0;
  const control = [image(width, height, () => [100, 100, 100]), image(width, height, i => [100, i % 2 ? 101 : 100, 100])];
  const noise = repeatNoise(control, labels);
  assert.ok(Math.abs(noise['ground:leaf'] - 1 / 6) < 1e-9);
  assert.equal(repeatNoise(control.slice(0, 1), labels), null);
  const greener = image(width, height, i => (labels[i] === leaf ? [98, 106, 98] : [100, 100, 100]));
  assert.ok(Math.abs(regionDifference(control[0], greener, labels)['ground:leaf'] - 10 / 3) < 1e-9);
  const score = scoreFixtureComparison({ scene: 'occlusion', control, candidate: [greener], labels, thresholds: THRESHOLDS });
  assert.equal(score.regions['ground:leaf'].tolerance, 1);
  assert.equal(score.regions['ground:leaf'].greenShift, 8);
  assert.equal(score.regions['ground:leaf'].changed, true);
  assert.equal(score.regions['ground:clear'].changed, false);
  assert.equal(score.readings.canopyGreenShift, null, 'the canopy\'s sun shadow is not the ground under it');
  const under = labels.map(code => (code === leaf ? covered : code));
  const tint = scoreFixtureComparison({ scene: 'occlusion', control, candidate: [greener], labels: under, thresholds: THRESHOLDS });
  assert.equal(tint.readings.canopyGreenShift, true);
  assert.equal(tint.readings.stoneGreenShift, null, 'ground does not vouch for stone');
  // 100 opaque pixels: below 256, so the required region is invalid and so is the comparison.
  assert.equal(score.regions['ground:opaque'].valid, false);
  assert.equal(score.valid, false);
  assert.match(score.problems.join(), /ground:opaque has 100 of 256/);
  assert.equal(score.readings.opaqueUnchanged, null);
  const noRepeats = scoreFixtureComparison({ scene: 'occlusion', control: control.slice(0, 1), candidate: [greener], labels, thresholds: THRESHOLDS });
  assert.match(noRepeats.problems.join(), /fewer than two control repeats/);
  assert.throws(() => regionDifference(control[0], image(4, 4, () => [0, 0, 0]), labels));
  assert.equal(maskRgb(labels).length, labels.length * 3);
});

test('the manifest fixture jobs become capture groups and scored pairs, not BLOCKED', async () => {
  const { manifest } = await loadVegetationResponseManifest(new URL('../../', import.meta.url));
  const captures = planVisualCaptures(manifest, 'visual', ['V01', 'V02']).filter(capture => capture.shot.fixture);
  assert.ok(captures.length > 0);
  const groups = planFixtureGroups(captures);
  assert.deepEqual(groups.map(group => group.name), ['base-base', 'off-url', 'V01-url', 'V02-url']);
  const expected = ['occlusion@9', 'occlusion@16', 'dense-fog@12', 'sealed-room@12', 'open-doorway@12'];
  for (const group of groups) assert.deepEqual([...group.shots], expected);
  const pairs = fixturePairs(captures);
  assert.equal(pairs.length, expected.length * 3);
  const control = pairs.find(pair => pair.shot === 'occlusion@9' && pair.comparison === 'control');
  assert.deepEqual([control.control, control.candidate], ['base-base', 'off-url']);
  const arm = pairs.find(pair => pair.shot === 'sealed-room@12' && pair.comparison === 'V02');
  assert.deepEqual([arm.control, arm.candidate, arm.scene], ['off-url', 'V02-url', 'sealed-room']);
  const command = fixtureCommand(groups[2], 'http://localhost:5270', 'out/x', 3);
  assert.deepEqual(command.slice(0, 1), ['scripts/run-vegetation-fixture-qa.mjs']);
  assert.deepEqual(command.slice(-2), ['--vegetationResponse', 'V01']);
  assert.ok(!fixtureCommand(groups[0], 'u', 'd', 3).includes('--vegetationResponse'));
  for (const key of expected) assert.equal(parseFixtureShots(key)[0].key, key);
  assert.equal(fixtureShotKey({ fixture: 'visibility', scene: 'dense-fog', hour: 12 }), 'dense-fog@12');
  assert.throws(() => parseFixtureShots('occlusion@25'));
  assert.throws(() => parseFixtureShots('cellar@12'));
  assert.throws(() => parseFixtureShots('occlusion@9,occlusion@9'));
});

test('two sides share a view only with the same recorded camera and sun', () => {
  const view = { camera: { position: [0, 1.7, 10], forward: [0, -0.07, -0.99], fovDegrees: 68 }, sun: [0.5, 0.8, 0.2] };
  assert.equal(sameFixtureView(view, structuredClone(view)), true);
  assert.equal(sameFixtureView(view, { ...view, sun: [0.5, 0.8, 0.21] }), false);
  assert.equal(sameFixtureView(view, { ...view, camera: { ...view.camera, position: [0, 1.75, 10] } }), false);
});

test('scene placement: solids and canopy in the scene, on the floating origin, in the caster feed and WSC, all released', async () => {
  const THREE = await import('three/webgpu');
  const { FloatingOrigin } = await import('../../src/editor/world/FloatingOrigin.js');
  const { VegetationFixtureScene } = await import('../../src/editor/performance/qa/vegetationFixture/VegetationFixtureScene.js');
  const { registerSunCasterSource, sunCasterSource } = await import('../../src/editor/stylized/forest/sunCasterFeed.js');
  const scene = new THREE.Scene();
  const floatingOrigin = new FloatingOrigin({ threshold: 1, snapSize: 1 });
  let fog = 0.01;
  const sky = { baseFogDensity: 0.01, setFogDensity(value) { this.baseFogDensity = value; fog = value; } };
  const editor = { terrainView: { scene, floatingOrigin }, stylizedSurface: { skyView: sky },
    viewModeController: { camera: new THREE.PerspectiveCamera(68, 16 / 9) } };
  const world = { id: 'collision', familiesComplete: true, revision: () => 1, casters: () => ({ ready: true, boxes: [] }) };
  const releaseWorld = registerSunCasterSource(world);
  try {
    const staged = new VegetationFixtureScene(editor, 'occlusion', FIXTURE_SCENES.occlusion);
    const meshes = staged.group.children;
    assert.equal(meshes.length, FIXTURE_SCENES.occlusion.solids.length + 1);
    assert.ok(meshes.every(mesh => mesh.castShadow));
    assert.equal(staged.group.position.x, FIXTURE_ANCHOR.x);
    assert.equal(staged.group.position.y, FIXTURE_ANCHOR.y);
    floatingOrigin.update({ x: 4096, z: -2048 });
    assert.equal(staged.group.position.x, FIXTURE_ANCHOR.x - floatingOrigin.originX);
    assert.equal(staged.group.position.z, FIXTURE_ANCHOR.z - floatingOrigin.originZ);
    assert.equal(sunCasterSource().id, 'vegetation-fixture');
    assert.ok(wscCanopyOverlay(), 'the canopy reaches the WSC');
    // A collision world re-registering itself is wrapped again.
    registerSunCasterSource({ ...world, id: 'collision-2' });
    assert.equal(staged.ensureCasters(), true);
    assert.equal(sunCasterSource().id, 'vegetation-fixture');
    assert.equal(staged.ensureCasters(), false);
    staged.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(sunCasterSource().id, 'collision-2', 'the world feed is handed back');
    assert.equal(wscCanopyOverlay(), null);

    const foggy = new VegetationFixtureScene(editor, 'dense-fog', FIXTURE_SCENES['dense-fog']);
    assert.equal(foggy.group.children.length, 0);
    assert.equal(wscCanopyOverlay(), null, 'no canopy outside the occlusion scene');
    foggy.applyFog();
    assert.equal(fog, FIXTURE_SCENES['dense-fog'].fogDensity);
    foggy.dispose();
    assert.equal(fog, 0.01);
  } finally {
    releaseWorld();
    registerSunCasterSource(null);
  }
});
