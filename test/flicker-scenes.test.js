import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { chooseScenes, flickerScenes } from '../scripts/lib/flicker/flicker-scenes.mjs';

const read = (file) => yaml.load(readFileSync(file, 'utf8'));
const screenshots = read('config/screenshots.yaml'), locations = read('config/instanced-locations.yaml').instancedLocations.sites;
const poses = read('config/qa/location-light.yaml').sites, { buildings } = read('config/qa/flicker.yaml');
const scenes = flickerScenes({ screenshots, locations, poses, buildings });

test('every reference scene, showcase location and kind of building is looked at, each place once', () => {
  const ids = scenes.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of Object.keys(screenshots.scenes)) assert.ok(ids.includes(id), id);
  for (const [site, { showcase }] of Object.entries(locations)) if (showcase) assert.ok(scenes.some((scene) => scene.site === site), site);
  for (const kind of buildings.kinds) assert.ok(scenes.some(({ room }) => room === kind), kind);
  const noon = scenes.filter(({ kind, hour }) => kind === 'site' && hour === screenshots.defaults.hour).map(({ site, pose }) => `${site} ${pose}`);
  assert.equal(new Set(noon).size, noon.length);
});

test('scenes are chosen by name, and a name that fits none is refused', () => {
  assert.equal(chooseScenes(scenes).length, scenes.length);
  assert.ok(chooseScenes(scenes, 'town-*').every(({ id }) => id.startsWith('town-')));
  assert.equal(chooseScenes(scenes, 'mine,mine').length, 1);
  assert.throws(() => chooseScenes(scenes, 'nowhere*'), /nowhere/);
});
