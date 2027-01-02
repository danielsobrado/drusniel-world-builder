import { Vector3 } from 'three/webgpu';
import settings from '../../../config/mining.yaml?compiled';
import { Mining } from './Mining.js';
import { minedRocks } from './MinedRocks.js';

/** Most seconds between two frames that mining sees. */
const LONGEST = 0.25;

/** Mining for the game: where its player stands, what blocks a click, and its sky, sound and notices. */
export function createMining({ surface, terrainView, store, hud, audioBus, playerController, worldStore, isBlocked, raiseArms }) {
  const eye = new Vector3();
  let before = null;
  const mining = new Mining({
    surface, terrainView, store, minedRocks, settings, raiseArms,
    notify: (notice) => hud.notify({ durationMs: 3200, ...notice }),
    canStrike: () => playerController.pointerLocked && !playerController.uiBlocked && !isBlocked(),
    sky: () => surface.skyView ?? null,
    output: () => audioBus.synthManager.master ?? null,
    world: () => `${worldStore.generator?.toMetadata?.().seed ?? 0}`,
    calm: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  });
  return {
    mining,
    /** @param {number} timestamp of the frame, in milliseconds */
    update(timestamp, state) {
      const seconds = before === null ? 0 : Math.min(LONGEST, (timestamp - before) / 1000);
      before = timestamp;
      const { x, y, z } = playerController.state;
      mining.update(seconds, { ...state, eye: eye.set(x, y, z), now: timestamp });
    },
    dispose() { mining.dispose(); },
  };
}
