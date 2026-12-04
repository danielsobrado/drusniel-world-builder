import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWorldOverlay } from '../scripts/lib/ez-tree/world-overlay.mjs';

const original = {stylizedSurface: {lod: {impostor: {enabled: true}}, assets: {
  treeVariants: [{scene: '/oak.glb', species: ['broadleaf_round'], tileIds: [6], scale: 0.3, prototypeGroups: [['old']]}],
  bushVariants: [{scene: '/shrub.glb', weight: 1.2, tileIds: [6], scale: 0.7}],
}}};
const mapping = {version: 1, trees: [{scene: '/oak.glb', candidate: 'oak'}], bushes: [{scene: '/shrub.glb', candidate: 'shrub'}]};
const manifest = {records: [
  {id: 'oak', species: 'broadleaf_round', outputs: [{id: 'lod0', file: 'oak/lod0.glb'}]},
  {id: 'shrub', species: 'shrub', outputs: [{id: 'lod0', file: 'shrub/lod0.glb'}]},
]};
test('isolated preview retains ordering and ecological settings without mutating baseline', () => {
  const copy = structuredClone(original);
  const {config, routes} = applyWorldOverlay(original, mapping, manifest, {candidate: true});
  assert.deepEqual(original, copy);
  assert.equal(routes.size, 2);
  const [tree] = config.stylizedSurface.assets.treeVariants;
  assert.deepEqual(tree.species, ['broadleaf_round']);
  assert.deepEqual(tree.tileIds, [6]);
  assert.equal(tree.trunkMaterial, 'EZ bark');
  assert.equal(tree.prototypeGroups, undefined);
  assert.equal(config.stylizedSurface.assets.bushVariants[0].weight, 1.2);
  assert.equal(config.stylizedSurface.lod.impostor.enabled, false);
});
test('control disables impostors equally without replacing assets', () => {
  const {config, routes} = applyWorldOverlay(original, mapping, null, {candidate: false});
  assert.equal(routes.size, 0);
  assert.deepEqual(config.stylizedSurface.assets, original.stylizedSurface.assets);
  assert.equal(config.stylizedSurface.lod.impostor.enabled, false);
});
test('invalid mapping and missing detail fail closed', () => {
  assert.throws(() => applyWorldOverlay(original, mapping, manifest, {candidate: true, detail: 'lod2'}));
  assert.throws(() => applyWorldOverlay(original, {...mapping, trees: [...mapping.trees, ...mapping.trees]}, manifest, {candidate: true}));
});

test('adaptive mode routes every tree level and gives the control the same proxy radius', () => {
  const input = structuredClone(original);
  input.stylizedSurface.lod.tree = {meshRadius: 1, proxyRadius: 1, impostorRadius: 5};
  const all = structuredClone(manifest);
  all.records[0].outputs.push({id: 'lod1'}, {id: 'lod2'});
  all.records[1].outputs.push({id: 'lod1'});
  const candidate = applyWorldOverlay(input, mapping, all, {candidate: true, detail: 'adaptive'});
  const control = applyWorldOverlay(input, mapping, null, {candidate: false, detail: 'adaptive'});
  assert.equal(candidate.routes.size, 4);
  const shrub = candidate.config.stylizedSurface.assets.bushVariants[0];
  assert.equal(shrub.authoredBushLods, true);
  assert.equal(shrub.id, '/shrub.glb');
  assert.equal(candidate.routes.get(shrub.scene).bundle.length, 2);
  assert.equal(candidate.config.stylizedSurface.lod.tree.proxyRadius, 2);
  assert.deepEqual(candidate.config.stylizedSurface.lod, control.config.stylizedSurface.lod);
  assert.deepEqual(Object.keys(candidate.config.stylizedSurface.assets.treeVariants[0].authoredLods), ['proxy', 'fallback']);
});
