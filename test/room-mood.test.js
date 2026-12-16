import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { SETTLEMENT_BUILDINGS, buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';
import { NEUTRAL_MOOD, roomMood, validateMoods } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { LORE_REALM_CATALOG } from '../src/worldIdentity/VisualIdentityCatalog.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const { moods } = load('interior-moods');
const { bounce } = load('qa/interior-bounce');
const tavern = { kind: 'tavern', x: 20, z: 12, yaw: 0.4, pad: 40, variant: 0, door: buildingDoor('granite-slate', 'tavern', 0) };
const table = { default: { fill: 0.5, bounce: 1, fire: [1, 1, 1], daylight: 1 },
  realms: { north: { fill: 0.5, fire: [2, 1, 0.5] }, bright: { fill: 4 } }, kinds: { tavern: { fill: 0.8, daylight: 0.5, fire: [1, 0.5, 1] } } };

test('an area and a use each change only what they name', () => {
  assert.deepEqual(roomMood(table, 'north', 'tavern'), { fill: 0.2, bounce: 1, fire: [2, 0.5, 0.5], daylight: 0.5 });
  assert.deepEqual(roomMood(table, 'north', 'house'), { fill: 0.25, bounce: 1, fire: [2, 1, 0.5], daylight: 1 });
  assert.deepEqual(roomMood(table, null, 'house'), table.default);
  assert.deepEqual(roomMood(table, 'constructor', 'toString'), table.default);
  assert.equal(roomMood(table, 'bright', 'house').fill, 1);
});

test('every lore realm has a mood of its own, and rows name real realms and buildings', () => {
  validateMoods(moods);
  assert.deepEqual(Object.keys(moods.realms).sort(), Object.keys(LORE_REALM_CATALOG).sort());
  for (const kind of Object.keys(moods.kinds)) assert.ok(SETTLEMENT_BUILDINGS[kind], kind);
  const seen = Object.keys(moods.realms).map(realm => JSON.stringify(roomMood(moods, realm, 'tavern')));
  assert.equal(new Set(seen).size, seen.length);
});

test('misspelt, missing and impossible values are refused', () => {
  const withRealm = row => ({ ...table, realms: { north: row } });
  for (const row of [{ glow: 1 }, { fill: -1 }, { fire: 1 }, { fire: [1, 1] }, { daylight: NaN }, { fill: [1] }]) {
    assert.throws(() => validateMoods(withRealm(row)), /Invalid interior mood north/);
  }
  assert.throws(() => validateMoods({ ...table, default: { fill: 1 } }), /Incomplete/);
});

/** Mean of the fire channels and of the opening weights over a tavern's timber. */
function light(mood) {
  const [group] = drainJob(interiorCellJob([tavern], null, 64, mood && { bounce, moods: [mood] })).groups.filter(g => g.materialKey === 'wood');
  const fire = [0, 1, 2].map(channel => group.fire.reduce((sum, value, i) => sum + (i % 3 === channel ? value : 0), 0));
  const sky = new Uint8Array(group.sky.buffer, group.sky.byteOffset, group.sky.byteLength);
  return { fire, daylight: sky.reduce((sum, value, i) => sum + (i % 4 < 3 ? value : 0), 0), group };
}

test('each control does what its name says to a baked room', () => {
  const plain = light(NEUTRAL_MOOD);
  const change = values => light({ ...NEUTRAL_MOOD, ...values });
  const filled = change({ fill: 1 }), half = change({ fill: 0.5 });
  assert.ok(filled.fire[0] > half.fire[0] && half.fire[0] > plain.fire[0]);
  assert.ok(change({ bounce: 2 }).fire[0] > plain.fire[0]);
  const blue = change({ fire: [0.5, 1, 2] });
  [0.5, 1, 2].forEach((factor, channel) => assert.ok(Math.abs(blue.fire[channel] / plain.fire[channel] - factor) < 0.01));
  assert.equal(blue.daylight, plain.daylight);
  const dim = change({ daylight: 0.5 });
  assert.ok(Math.abs(dim.daylight / plain.daylight - 0.5) < 0.05);
  assert.deepEqual(dim.fire, plain.fire);
  for (const { group } of [filled, blue, dim]) for (const field of ['positions', 'indices', 'colors']) assert.deepEqual(group[field], plain.group[field]);
});

test('a full fill without the bounce is the standard room', () => {
  const standard = light(null).group, same = light({ fill: 1, bounce: 0, fire: [1, 1, 1], daylight: 1 }).group;
  assert.deepEqual(same.fire, standard.fire);
  assert.deepEqual(same.sky, standard.sky);
});

test('a cell is sent with one mood per building, from its realm or the one under review', () => {
  const sent = [];
  const site = profile => ({ props: null, plan: { profile } });
  const buildings = [tavern, { ...tavern, kind: 'chapel' }];
  const start = (lighting, profile) => {
    const streamer = new InteriorCellStreamer(load('qa/interior-cells'), () => ({ postMessage: data => sent.push(structuredClone(data)), terminate() {} }), lighting);
    streamer.start(site(profile), { buildings }, null, 0);
    streamer.reset();
    return sent.at(-1).lighting;
  };
  const stonehold = { hasRegionalIdentity: true, identity: { loreRealm: 'stonehold' } };
  const expected = realm => ({ bounce, moods: ['tavern', 'chapel'].map(kind => roomMood(moods, realm, kind)) });
  assert.equal(start(null, stonehold), null);
  assert.deepEqual(start({ bounce, moods }, stonehold), expected('stonehold'));
  assert.deepEqual(start({ bounce, moods }, { ...stonehold, hasRegionalIdentity: false }), expected(null));
  assert.deepEqual(start({ bounce, moods }, undefined), expected(null));
  assert.deepEqual(start({ bounce, moods, realm: 'umbrakor' }, stonehold), expected('umbrakor'));
  assert.throws(() => new InteriorCellStreamer(load('qa/interior-cells'), undefined, { bounce, moods: { ...moods, kinds: { tavern: { glow: 1 } } } }));
});
