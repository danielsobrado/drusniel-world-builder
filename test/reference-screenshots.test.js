import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { sceneKind } from '../scripts/lib/qa-scene-stage.mjs';
import { guideOf, versionFolder } from '../scripts/lib/reference-screenshots.mjs';

const table = yaml.load(readFileSync('config/screenshots.yaml', 'utf8'));
const { sites } = yaml.load(readFileSync('config/qa/location-light.yaml', 'utf8'));

test('every reference scene can be placed and says what it shows', () => {
  for (const [id, row] of Object.entries(table.scenes)) {
    const scene = { id, ...table.defaults, ...row };
    const kind = sceneKind(scene);
    assert.ok(scene.shows, `${id} says nothing`);
    if (kind === 'site') assert.ok(sites[scene.site]?.[scene.pose], `${id} has no pose`);
    if (kind === 'world') assert.ok(scene.at || scene.burg !== undefined, `${id} has no place`);
  }
  assert.throws(() => sceneKind({ id: 'nowhere' }), /nowhere/);
});

test('the file beside a picture gives the version, the place and both ways to take it', () => {
  assert.equal(versionFolder('0.11.3'), '0.11');
  const scene = { id: 'mine', kind: 'site', site: 'a-mine', pose: 'fork', hour: 18.6, weather: 'rain', shows: 'A mine' };
  const text = guideOf({ scene, camera: 'stand()', version: '0.11.3', commit: 'abc', size: [10, 5], adapter: 'x', query: '?a=1' });
  for (const part of ['a-mine', 'fork', '18:36', 'rain', '0.11.3', 'abc', '--only mine', '/?a=1', 'stand()']) assert.ok(text.includes(part), part);
});
