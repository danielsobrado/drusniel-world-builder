import test from 'node:test';
import assert from 'node:assert/strict';
import { withSceneWarmup } from '../src/render/preparation/SceneWarmup.js';

function sceneOf(objects) {
  return { userData: {}, traverse: (visit) => objects.forEach(visit) };
}
const mesh = (name, visible) => ({ name, visible, frustumCulled: true, userData: {} });

test('`only` reveals just the matching objects and restores them afterwards', () => {
  const meadow = mesh('meadow-grass-high-0', false), hiddenRock = mesh('rock', false), shownTree = mesh('tree', true);
  let seen = null;
  withSceneWarmup(sceneOf([meadow, hiddenRock, shownTree]), () => {
    seen = { meadow: meadow.visible, rock: hiddenRock.visible, tree: shownTree.visible };
  }, { only: (o) => o.name.startsWith('meadow-grass'), shouldDefer: () => true });
  assert.deepEqual(seen, { meadow: false, rock: false, tree: true }, 'shouldDefer still applies to revealed objects');

  withSceneWarmup(sceneOf([meadow, hiddenRock, shownTree]), () => {
    seen = { meadow: meadow.visible, rock: hiddenRock.visible, tree: shownTree.visible };
  }, { only: (o) => o.name.startsWith('meadow-grass') });
  assert.deepEqual(seen, { meadow: true, rock: false, tree: true });
  assert.deepEqual([meadow.visible, hiddenRock.visible, shownTree.visible], [false, false, true]);
  assert.equal(hiddenRock.userData.deferInitialPreparation, undefined);
});
