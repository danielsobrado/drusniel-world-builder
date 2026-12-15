import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Texture, Vector3 } from 'three/webgpu';
import { tavernCameras } from '../src/editor/performance/qa/tavern/TavernCameras.js';
import { cupMaterial, tableCandle } from '../src/editor/performance/qa/tavern/TavernCup.js';
import { createTavernReview } from '../src/editor/performance/qa/tavern/TavernFixture.js';
import { tavernBatches } from '../src/editor/performance/qa/tavern/TavernGeometry.js';
import { tavernLayout } from '../src/editor/performance/qa/tavern/TavernLayout.js';
import { HOUSE_SHELL } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';

const control = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json'));
const settings = yaml.load(readFileSync('config/qa/marlne-tavern.yaml', 'utf8'));
const study = yaml.load(readFileSync('config/qa/marlne-surfaces.yaml', 'utf8'));
const { building, index } = control.rooms.find(room => room.building.kind === 'tavern');
const room = tavernLayout(building, settings, 'open');
const batches = spec => new Map(tavernBatches(room, null, spec).map(b => [b.materialKey, b]));
const original = batches(null), candidate = batches(study);
const bytes = groups => [...groups.values()].flatMap(Object.values).reduce((sum, a) => sum + (a.byteLength ?? 0), 0);

test('the material study reuses the real threshold with its UVs, opening weights and fire bake', () => {
  const stone = original.get('stone'), film = candidate.get('wet');
  assert.equal(candidate.size, original.size);
  assert.ok(bytes(candidate) < bytes(original));
  assert.equal(candidate.get('stone').indices.length + film.indices.length, stone.indices.length);
  assert.equal(film.indices.length, 24);
  for (const [i, y] of film.positions.entries()) {
    if (i % 3 === 1) assert.ok(Math.abs(y - building.pad - HOUSE_SHELL.floorOffset) < 1e-5);
  }
  for (let i = 0; i < film.positions.length / 3; i++) {
    const j = stone.sky.findIndex((_, n) => [0, 1, 2].every(k => stone.positions[n * 3 + k] === film.positions[i * 3 + k])
      && stone.normals[n * 3 + 1] === 1);
    assert.ok(j >= 0);
    for (const [key, stride] of Object.entries({ uvs: 2, normals: 3, sky: 1, fire: 3, windowFrame: 4, colors: 4 })) {
      assert.deepEqual(film[key].slice(i * stride, (i + 1) * stride), stone[key].slice(j * stride, (j + 1) * stride));
    }
  }
  for (const [role, group] of original) {
    if (!['wet', 'polished', 'stone'].includes(role)) assert.deepEqual(candidate.get(role), group);
  }
});

test('indexed cup has outward winding, unit normals and an open rolled lip', () => {
  const { positions, indices, normals } = candidate.get('polished');
  const { sides, profile } = study.cup;
  assert.equal(positions.length / 3, (profile.length + 1) * sides + 1);
  assert.equal(indices.length / 3, sides * (2 * profile.length - 1));
  for (let i = 0; i < indices.length; i += 3) {
    const points = [], sum = new Vector3();
    for (const index of indices.subarray(i, i + 3)) {
      const n = new Vector3().fromArray(normals, index * 3);
      assert.ok(Math.abs(n.length() - 1) < 1e-6);
      sum.add(n);
      points.push(new Vector3().fromArray(positions, index * 3));
    }
    const [a, b, c] = points;
    assert.ok(b.sub(a).cross(c.sub(a)).dot(sum) > 0, 'Invalid triangle ' + i / 3);
  }
  const capY = positions.at(-2);
  assert.ok(Math.abs(capY - building.pad - HOUSE_SHELL.floorOffset - study.cup.tableHeight - profile.at(-1)[1] / 1000) < 1e-5);
  assert.throws(() => batches({ ...study, cup: { ...study.cup, sides: 0 } }), /Invalid cup/);
});

test('the cup follows its table candle in settlement space and loses its highlight without it', () => {
  const rotated = { ...room, building: { ...building, yaw: Math.PI / 2 } };
  const candle = room.pieces.find(p => p.type === 'candle');
  const source = tableCandle(rotated);
  assert.ok(Math.abs(source.at[0] - building.x - candle.z) < 1e-6);
  assert.ok(Math.abs(source.at[2] + building.z - candle.x) < 1e-6);
  assert.equal(cupMaterial({ ...room, lights: [] }, study.cup).emissiveNode, null);
  assert.equal(cupMaterial(room, { ...study.cup, candleGain: 0 }).emissiveNode, null);
  assert.ok(cupMaterial(room, study.cup).emissiveNode.isNode);
});

test('opt-in views retain the frozen cameras and use separate fly poses at grazing angles', () => {
  const poses = tavernCameras(control, settings, study);
  for (const [key, pose] of Object.entries(tavernCameras(control, settings))) assert.deepEqual(poses[key], pose);
  assert.equal(poses.cupSide.mode, 'player');
  assert.equal(poses.wetOutside.mode, 'fly');
  assert.equal(poses.wetGrazing.heightAboveGround, study.views.wetGrazing.height);
});

test('review loads only with all borrowed stone maps and preserves the closed partition', () => {
  const entry = { settlement: { id: control.town.burgId, name: control.town.name } };
  const style = { key: control.town.style, style: 'limestone', topStyle: 'slate', finishes: ['limewash', 'masonry', 'ochre'] };
  const plan = { profile: { style }, buildings: { [index]: building } };
  const review = createTavernReview(control, settings, 'closed', study)(entry, plan);
  assert.deepEqual(review.solids, tavernLayout(building, settings, 'closed').solids);
  assert.throws(() => review.meshes(null, {}), /complete stone/);
  const stone = { color: new Texture(), normal: new Texture(), arm: new Texture() };
  const meshes = review.meshes(null, { stone });
  try {
    assert.equal(meshes.filter(m => m.userData.interiorKey === 'wet').length, 1);
    assert.ok(meshes.find(m => m.userData.interiorKey === 'polished').material.emissiveNode);
  } finally {
    review.dispose();
    for (const m of meshes.filter(m => !m.userData.reviewShell)) {
      m.material.dispose();
      m.geometry.dispose();
    }
    for (const map of Object.values(stone)) map.dispose();
  }
});
