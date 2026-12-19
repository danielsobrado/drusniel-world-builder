/**
 * In-page side of the vegetation response motion clips. Each function is passed to
 * `page.evaluate` and runs in the game page: it holds the render loop and steps it one
 * frame at a time on a fixed clock, so a clip is the same sequence of frames every run.
 */

/** Hold the render loop; frames are then drawn only by `stepFrames`. */
export function holdRenderLoop() {
  const renderer = window.__editor.terrainView.renderer, animation = renderer._animation;
  const loop = animation.getAnimationLoop();
  if (!loop) throw new Error('The world has no render loop to hold.');
  animation.stop();
  window.__motionClip = { animation, loop, timestamp: performance.now() };
  return true;
}

export function releaseRenderLoop() {
  const held = window.__motionClip;
  if (!held) return false;
  window.__motionClip = null;
  held.animation.start();
  return true;
}

/** Draw `count` frames, each 1/60 s of game time later than the last. */
export async function stepFrames(count) {
  const held = window.__motionClip, renderer = window.__editor.terrainView.renderer;
  if (!held) throw new Error('The render loop is not held.');
  for (let index = 0; index < count; index++) {
    held.timestamp += 1000 / 60;
    const { animation } = held;
    if (animation.info.autoReset === true) animation.info.reset();
    animation.nodes.nodeFrame.update();
    animation.info.frame = animation.nodes.nodeFrame.frameId;
    held.loop(held.timestamp);
    await renderer.backend.device?.queue.onSubmittedWorkDone();
  }
  return held.timestamp;
}

/**
 * Put the scene in the state of one scheduled frame: clock, camera yaw and the advance along
 * the starting heading, in free flight at the pose's eye height. A `rebase` frame moves the
 * floating origin by one snap, exactly as walking past the threshold does.
 */
export function applyClipFrame({ base, frame, clock }) {
  const e = window.__editor, qa = window.__worldVisualQa;
  qa.setVegetationLabTime(clock + frame.time);
  const camera = e.viewModeController.freeFly?.camera;
  if (!camera || e.viewModeController.mode !== 'fly') throw new Error('Motion clips run in free flight.');
  const origin = e.terrainView.floatingOrigin;
  if (frame.rebase) {
    const threshold = origin.threshold;
    origin.threshold = origin.snapSize / 2;
    try {
      const shift = e.terrainView.updateFloatingOrigin({ x: origin.snapSize, z: 0 });
      if (!shift) throw new Error('The origin did not move.');
      e.cameraCutCoordinator.shiftWorld(shift);
    } finally { origin.threshold = threshold; }
  }
  const x = base.x + Math.sin(base.yaw) * -frame.advance, z = base.z + Math.cos(base.yaw) * -frame.advance;
  const render = origin.toRender(x, z);
  camera.position.set(render.x, e.terrainView.getWorldHeight(render.x, render.z) + base.heightAboveGround, render.z);
  camera.rotation.set(base.pitch ?? 0, base.yaw + frame.yaw, 0, 'YXZ');
  e.viewModeController.freeFly.euler?.copy(camera.rotation);
  camera.updateMatrixWorld();
  return { origin: origin.getState(), render };
}
