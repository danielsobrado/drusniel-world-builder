import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { createPlayerState, stepPlayerPhysics } from '../../../src/editor/player/PlayerPhysics.js';
import { TavernWalk, tavernRoute } from '../../../src/editor/performance/qa/tavern/TavernWalk.js';
import { parseQaParams } from '../../../src/editor/performance/qa/parseQaParams.js';
import { routeColliders, routeMotor } from './route.mjs';

export function checkIndoorWalk({ getHeight, capsule, config }, control, settings, provider, variant) {
  const spec = yaml.load(readFileSync('config/qa/marlne-walk.yaml', 'utf8'));
  const player = { ...config.player, walkSpeed: spec.walkSpeed };
  const route = tavernRoute(control, settings, variant);
  const colliders = routeColliders(provider, route.path);
  if (!colliders.length) throw new Error('Empty indoor collision query');
  const { durationSeconds } = parseQaParams('?qa=marlne-tavern');
  for (const hz of [30, 60, 120]) {
    const walk = new TavernWalk(route, spec);
    const motor = routeMotor({ colliders, getHeight, player, capsule });
    const { x, z } = route.approach;
    const groundHeight = getHeight(x, z);
    let state = createPlayerState({ x, z, groundHeight, eyeHeight: player.eyeHeight });
    motor.reset({ x, z, y: groundHeight });
    let yaw = route.approach.yaw;
    for (let frame = 0; frame < durationSeconds * hz; frame++) {
      const input = walk.update(state, yaw, frame * 1000 / hz);
      if (!input) break;
      yaw = input.yaw;
      player.walkSpeed = input.speed;
      state = stepPlayerPhysics({
        state, deltaSeconds: 1 / hz, config: player, input: { forward: Number(input.forward), right: 0 },
        forward: { x: -Math.sin(yaw), z: -Math.cos(yaw) }, right: { x: Math.cos(yaw), z: -Math.sin(yaw) },
        getGroundHeight: getHeight, resolveHorizontalMotion: request => motor.move(request),
      });
      if (!state.grounded || !state.collisionReady || state.collisionBlocked || state.collisionStepped || motor.getStatus().slopeConstrained) {
        throw new Error(variant + ' blocked before waypoint ' + walk.index + ' at ' + hz + ' Hz');
      }
    }
    if (!walk.done || walk.failure) throw new Error(variant + ': ' + (walk.failure ?? 'route timed out'));
  }
  console.log(variant, 'steered round trip at 30, 60 and 120 Hz');
}
