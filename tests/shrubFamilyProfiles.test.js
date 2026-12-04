import assert from 'node:assert/strict';
import test from 'node:test';
import { SHRUB_FAMILY_PROFILES, resolveBushProxyProfile, shrubFamilyProfile } from '../src/editor/stylized/flora/shrubFamilyProfiles.js';

test('each shrub family is one row: five lobes, a silhouette class and the pre-consolidation weights', () => {
  const weights = Object.fromEntries(Object.values(SHRUB_FAMILY_PROFILES).map((p) => [p.name, [p.crownNormal, p.volume]]));
  assert.deepEqual(weights, {
    default: [1, 0.6], savannaThorn: [0.65, 0.35], borealJuniper: [0.85, 0.55], swampButtonbush: [0.75, 0.7],
    uprightSapling: [0.85, 0.6], lowMound: [0.75, 0.45], tallCane: [0.55, 0.3], broadleafCrown: [0.7, 0.8],
  });
  for (const profile of Object.values(SHRUB_FAMILY_PROFILES)) {
    assert.equal(profile.lobes.length, 5, profile.name);
    assert.ok(['mound', 'open', 'cane', 'fern', 'low', 'stick'].includes(profile.silhouette), profile.name);
  }
  assert.equal(shrubFamilyProfile('unknown'), SHRUB_FAMILY_PROFILES.default);
  assert.equal(shrubFamilyProfile(resolveBushProxyProfile('/assets/bushes/bamboo_bush.glb')).silhouette, 'cane');
});
