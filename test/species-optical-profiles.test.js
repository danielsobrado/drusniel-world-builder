import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSpeciesOpticalProfile, validateSpeciesOpticalProfiles } from '../src/editor/stylized/forest/speciesOpticalProfiles.js';
import { resolveTreeFoliageSettings } from '../src/editor/stylized/forest/treeSurfaceSettings.js';
import { treeImpostorBakeConfiguration } from '../src/editor/stylized/impostor/TreeImpostorManifest.js';

test('exact prototype species overrides family traits without changing other species', () => {
  const trees = { foliageLighting: { enabled: true, thickness: 0.4,
    species: { conifer: { thickness: 0.7, normalBlend: 0.6 } },
    bySpecies: { conifer_narrow: { thickness: 0.85, transmissionColor: '#aabbcc' } } } };
  const narrow = resolveTreeFoliageSettings(trees, 'conifer_narrow');
  const wide = resolveTreeFoliageSettings(trees, 'conifer_wide');
  assert.equal(narrow.thickness, 0.85);
  assert.equal(narrow.normalBlend, 0.6);
  assert.equal(narrow.transmissionColor, '#aabbcc');
  assert.equal(wide.thickness, 0.7);
  assert.equal(resolveTreeFoliageSettings(trees, 'broadleaf_round').thickness, 0.4);
  assert.deepEqual(resolveTreeFoliageSettings(trees, ['conifer_narrow','conifer_wide']), narrow);
  assert.equal(Object.hasOwn(narrow, 'bySpecies'), false);
  assert.deepEqual(resolveTreeFoliageSettings({foliageLighting:narrow}), narrow);
});

test('empty profiles preserve settings and invalid profiles are rejected even when not selected', () => {
  assert.deepEqual(resolveTreeFoliageSettings({}),resolveTreeFoliageSettings({foliageLighting:{bySpecies:{}}}));
  for (const input of [null, [], {bad:{thickness:1.01}}, {bad:{crownProfile:'conifer'}},
    {bad:{absorption:0}}, {bad:{transmissionColor:'red'}}, {bad:{enabled:true}},
    JSON.parse('{"__proto__":{"normalBlend":0.8}}')]) {
    assert.throws(()=>validateSpeciesOpticalProfiles(input));
  }
  assert.deepEqual(resolveSpeciesOpticalProfile({custom_tree:{normalBlend:0.4}},'other'),{});
  assert.throws(()=>resolveTreeFoliageSettings({foliageLighting:{bySpecies:{unselected:{rimGlow:NaN}}}}));
});

test('new optical profiles participate in impostor bake configuration', () => {
  const before = {trees:{foliageLighting:{enabled:true}}};
  const after = {trees:{foliageLighting:{enabled:true,bySpecies:{conifer_narrow:{thickness:0.85}}}}};
  assert.notDeepEqual(treeImpostorBakeConfiguration(before),treeImpostorBakeConfiguration(after));
  assert.deepEqual(treeImpostorBakeConfiguration(after).trees.foliageLighting.bySpecies,
    after.trees.foliageLighting.bySpecies);
});

test('biome-specialist asset profile overrides species and family without changing siblings', () => {
  const trees={foliageLighting:{enabled:true,species:{conifer:{thickness:0.7}},bySpecies:{conifer_narrow:{thickness:0.8}}}};
  const specialist=resolveTreeFoliageSettings(trees,'conifer_narrow',{thickness:0.9,wrapDiffuse:0.3});
  assert.equal(specialist.thickness,0.9);
  assert.equal(specialist.wrapDiffuse,0.3);
  assert.equal(resolveTreeFoliageSettings(trees,'conifer_narrow').thickness,0.8);
  assert.throws(()=>resolveTreeFoliageSettings(trees,'conifer_narrow',{normalBlend:2}));
  const base={trees,assets:{treeVariants:[{scene:'/tree.glb',tileIds:[9]}]}};
  const candidate={trees,assets:{treeVariants:[{scene:'/tree.glb',tileIds:[9],opticalProfile:{thickness:0.9}}]}};
  assert.notDeepEqual(treeImpostorBakeConfiguration(base),treeImpostorBakeConfiguration(candidate));
});
