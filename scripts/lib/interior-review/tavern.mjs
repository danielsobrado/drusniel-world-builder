import { readFileSync } from 'node:fs';
import { throws } from 'node:assert/strict';
import yaml from 'js-yaml';
import { SettlementCollisionProvider } from '../../../src/editor/collision/providers/SettlementCollisionProvider.js';
import { matchTavern } from '../../../src/editor/performance/qa/tavern/TavernLayout.js';
import { checkIndoorWalk } from './walk.mjs';
import { roomPoint, routeColliders, walkRoute } from './route.mjs';

export function checkTavern(world, control) {
  const { fixture, settlement, plan, town, config, getHeight, provider, capsule } = world;
  const settings = yaml.load(readFileSync('config/qa/marlne-tavern.yaml', 'utf8'));
  const anchor = fixture.rooms.find(room => room.kind === 'tavern');
  const frame = { building: plan.buildings[anchor.index], settlement, tileSize: town.tileSize };
  checkIndoorWalk(world, control, settings, provider, 'control');
  for (const state of ['open', 'closed']) {
    const interiorReview = matchTavern(control, settings, state);
    const terrainView = { worldStore: provider.terrainView.worldStore, interiorReview };
    const source = new SettlementCollisionProvider({ terrainView, chunkWorldSize: provider.chunkWorldSize });
    function walk(points) {
      const path = points.map(p => roomPoint(frame, p));
      const colliders = routeColliders(source, path);
      if (!colliders.length) throw new Error('Empty tavern collision query');
      return walkRoute({ path, colliders, getHeight, player: config.player, capsule, spacing: fixture.sampleSpacing });
    }
    checkIndoorWalk(world, control, settings, source, state);
    const route = walk(anchor.path);
    const branch = [...anchor.path.slice(0, anchor.views.hearth.at), ...settings.storePath];
    if (state === 'open') {
      checkIndoorWalk(world, control, settings, source, 'surfaces');
      checkIndoorWalk(world, control, settings, source, 'joinery');
      checkIndoorWalk(world, control, settings, source, 'frame');
      checkIndoorWalk(world, control, settings, source, 'store');
      console.log('Open store', walk(branch).samples, 'round-trip samples from street');
    } else {
      throws(() => walk(settings.storePath.slice(0, 2)), /Blocked at sample/);
      console.log('Closed store blocks entry');
    }
    console.log(state, 'hall', route.samples, 'round-trip samples');
  }
}
