/**
 * What the probes need of a page, as `window.__flickerView`: `camera` (now) and `canvas`, `rest(seconds | null)` to hold what
 * moves by a clock of its own, `walk(metresPerSecond | 0)`, and `turn(radians)`. A test page brings its own; this is the game's.
 */
export function installGameView() {
  const editor = window.__editor, qa = window.__worldVisualQa, player = editor.playerController;
  window.__flickerView = {
    get camera() { return editor.viewModeController.camera; },
    get canvas() { return editor.terrainView.renderer.domElement; },
    get scene() { return editor.locations?.current?.scene ?? editor.terrainView.scene; },
    rest: (seconds) => { qa.setVegetationLabTime(seconds); },
    walk(metresPerSecond) {
      player.setHarnessActive(true);
      player.speedMode.pinSpeeds(metresPerSecond ? { walkSpeed: metresPerSecond } : null);
      player.setHarnessKeys(metresPerSecond ? ['KeyW'] : []);
    },
    turn: (radians) => { player.yaw += radians; },
  };
}

/** In the page: faults made on purpose, in place of any planted before. */
export async function plantInView(kinds) {
  const { plantFaults } = await import('/scripts/fixtures/flicker-plants.mjs');
  window.__flickerView.uproot?.();
  window.__flickerView.uproot = plantFaults(window.__flickerView, kinds);
}
