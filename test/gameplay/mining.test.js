import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Color, Group, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import * as lab from '@drusniel/procedural-stone/mining';
import * as looks from '@drusniel/procedural-stone/mining/webgpu';
import { MinedGoods } from '../../src/editor/mining/MinedGoods.js';
import { MinedRocks } from '../../src/editor/mining/MinedRocks.js';
import { rockMaterial, toolOf } from '../../src/editor/mining/rockMaterial.js';
import { Rubble } from '../../src/editor/mining/Rubble.js';
import { RockTargets } from '../../src/editor/mining/RockTargets.js';
import { rockMesh } from '../../src/editor/mining/rockSolid.js';
import { createItemDefinitions } from '../../src/editor/inventory/itemCatalogSchema.js';
import { ItemCatalog } from '../../src/editor/inventory/ItemCatalog.js';
import { GEOLOGICAL_ROCK_FAMILIES } from '../../src/editor/stylized/rockGeologicalFamilies.js';
import { waitFor } from '../helpers/async.js';

const LAB = { ...looks, ...lab };
const config = (name) => yaml.load(readFileSync(new URL(`../../config/${name}.yaml`, import.meta.url), 'utf8'));
const MINING_SETTINGS = config('mining');
const FAR = 120_000;

/** A boulder far out in the world, as the views give it. */
function boulder(material = { host: 'sandstone', ore: 'iron' }, hide = () => {}) {
  const at = new Vector3(FAR, 12, -FAR);
  const matrix = new Matrix4().compose(at, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7), new Vector3(0.5, 0.4, 0.5));
  return { id: 'rock:1', chunk: '0:0', geometry: new IcosahedronGeometry(1, 2), matrix, at, breadth: 1, material, tint: new Color(1, 1, 1), snow: null, hide };
}

test('every material that mining can find is an item, and every tool can be owned', () => {
  const catalog = new ItemCatalog(createItemDefinitions(config('items')));
  const { hosts, ores, items, tools } = MINING_SETTINGS, { materials } = lab.MATERIAL_CONFIG;
  for (const family of Object.values(GEOLOGICAL_ROCK_FAMILIES)) assert.ok(materials[hosts[family.id]], `${family.id} is rock of the lab`);
  for (const [host, shares] of Object.entries(ores)) {
    for (const ore of Object.keys(shares)) assert.equal(materials[ore].host, host, `${ore} runs through ${host}`);
  }
  for (const material of [...Object.values(hosts), ...Object.values(ores).flatMap(Object.keys)]) assert.ok(catalog.require(items[material]), material);
  const owned = config('player-starting-loadout').items.map(({ itemKey }) => toolOf(catalog.require(itemKey), MINING_SETTINGS)).filter(Boolean);
  assert.ok(owned.length && owned.every((tool) => Object.values(tools).includes(tool)));
});

test('the same rock is always of the same material, and ore keeps to its share', () => {
  const settings = { hosts: { f: 'h' }, ores: { h: { a: 0.2, b: 0.1 } } }, count = { a: 0, b: 0, null: 0 };
  for (let at = 0; at < 5000; at += 1) {
    const { host, ore } = rockMaterial(`rock:${at}`, 'f', settings);
    assert.equal(host, 'h');
    assert.equal(rockMaterial(`rock:${at}`, 'f', settings).ore, ore);
    count[ore] += 1;
  }
  assert.ok(Math.abs(count.a / 5000 - 0.2) < 0.03 && Math.abs(count.b / 5000 - 0.1) < 0.03, JSON.stringify(count));
});

test('a mined rock stays gone in its world, and only there', () => {
  const kept = new Map(), storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  const rocks = new MinedRocks(storage), told = [];
  rocks.subscribe((id) => told.push(id));
  rocks.enter('1');
  rocks.add('rock:1', '4:5');
  assert.ok(rocks.has('rock:1') && rocks.revisionOf('4:5') === 1 && rocks.revisionOf('4:6') === 0);
  rocks.enter('2');
  assert.ok(!rocks.has('rock:1'));
  assert.equal(rocks.revisionOf('4:5'), 2, 'its chunk is made again');
  const later = new MinedRocks(storage);
  later.enter('1');
  assert.ok(later.has('rock:1'));
  assert.deepEqual(told, ['rock:1', 'rock:1']);
});

test('parts of a unit add up, and what does not fit is told', () => {
  const given = [], notices = [];
  const store = { catalog: { require: (label) => ({ label }) }, addItem: (key, count) => { given.push([key, count]); return { ok: true, rejected: key === 'gem' ? count : 0 }; } };
  const goods = new MinedGoods({ items: { rock: 'stone', blue: 'gem' }, store, notify: (notice) => notices.push(notice) });
  goods.add({ rock: 0.6, unknown: 9 });
  assert.deepEqual(given, []);
  goods.add({ rock: 0.6, blue: 1 });
  assert.deepEqual(given, [['stone', 1], ['gem', 1]]);
  goods.update(2);
  assert.match(notices[0].title, /1 stone/);
  assert.match(notices[0].subtitle, /full/);
});

test('a ray far from the origin finds the rock where it stands', () => {
  const targets = new RockTargets({ surface: {}, terrainView: {}, minedRocks: new MinedRocks(null) }), target = boulder();
  const hit = targets.cast([target], target.at.clone().add(new Vector3(0, 0, 3)), new Vector3(0, 0, -1), 4);
  assert.ok(Math.abs(hit.distance - 2.5) < 0.05, `${hit.distance}`);
  assert.ok(hit.normal.z > 0.5);
  assert.equal(targets.cast([target], target.at.clone().add(new Vector3(0, 0, 3)), new Vector3(0, 0, 1), 4), null);
});

test('blows crack a rock, break it into pieces that fall, and the pieces are picked up as goods', async () => {
  let hidden = 0;
  const won = {}, broken = [], target = boulder(undefined, () => { hidden += 1; }), frame = { x: FAR, z: -FAR };
  const quiet = new Proxy({ budget: { pieces: 100 } }, { get: (own, key) => own[key] ?? (() => {}) });
  const rubble = new Rubble({
    lab: LAB, looks: { overlay: () => null, stone: () => null, prepare() {} }, effects: quiet, group: new Group(), frame, heightAt: () => 11.9, targetsNear: () => [],
    builder: { break: async (solid, damage) => ({ shards: lab.breakSolid(solid, { strike: damage.marks[0], damage }), cracks: lab.previewBreak(solid, damage).cracks }) },
    animator: lab.createBallisticAnimator(), settings: MINING_SETTINGS,
    onWon: (worth) => { for (const [key, value] of Object.entries(worth)) won[key] = (won[key] ?? 0) + value; },
    onBroken: ({ id }) => broken.push(id), onStanding() {},
  });
  const { lump } = rubble.open(target), far = new Vector3(0, 13, 30);
  const { positions } = rockMesh(target);
  assert.ok(positions.length / 3 < target.geometry.attributes.position.count, 'its corners are shared');
  const impact = lab.DEFAULT_PHASES.contact('pickaxe', 'iron');
  for (let blow = 0; blow < 60 && !broken.length; blow += 1) {
    rubble.land({ lump, point: new Vector3(0, 0.1, 0.45), normal: new Vector3(0, 0, 1), way: new Vector3(0, 0, -1) }, 'pickaxe', impact);
    await waitFor(() => !lump.feed || lump.feed.shards || lump.feed.failed);
    for (let step = 0; step < 4; step += 1) rubble.update(1 / 30, far);
  }
  assert.deepEqual(broken, ['rock:1']);
  assert.ok(hidden > 0);
  assert.ok(rubble.pieces.length > 1, `${rubble.pieces.length} pieces`);
  const whole = lab.meshVolume(lump.solid.mesh);
  assert.ok(rubble.pieces.reduce((sum, { volume }) => sum + volume, 0) <= whole * 1.02);
  for (let step = 0; step < 60; step += 1) rubble.update(1 / 30, far);
  for (const piece of rubble.pieces) assert.ok(piece.position.y > 11 && Math.hypot(piece.position.x, piece.position.z) < 12, 'pieces lie by the rock');
  const pickups = rubble.pieces.filter(({ pickup }) => pickup), before = won.sandstone ?? 0;
  for (const piece of pickups) rubble.collect(piece);
  if (pickups.length) assert.ok((won.sandstone ?? 0) + (won.iron ?? 0) > before);
  rubble.dispose();
  assert.equal(rubble.group.children.length, 0);
});
