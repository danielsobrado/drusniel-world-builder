import { HalfFloatType, StorageTexture, Vector3 } from 'three/webgpu';
import { Fn, If, float, smoothstep, instanceIndex, int, ivec2, textureLoad, textureStore, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { canSubmitSynchronousCompute, submitSynchronousCompute } from '../../../../../render/preparation/SynchronousComputeSubmission.js';
import { blockerDepth } from './RoomVisibility.js';
import { FRAME_SPAN, SIDE_PANE } from './WindowFrame.js';

const WIDTH = SIDE_PANE.halfWidth * 2;

/** Parallel rays from the illuminated pane, in floor-relative room metres. */
export class PaneDepth {
  constructor(visibility, { depthSide, sunStep }) {
    this.side = depthSide;
    this.step2 = sunStep ** 2;
    this.origin = uniform(new Vector3());
    this.direction = uniform(new Vector3());
    this.depth = new StorageTexture(depthSide, depthSide);
    this.depth.type = HalfFloatType;
    this.depth.generateMipmaps = false;
    this.dispatches = 0;
    this.kernel = Fn(() => {
      const id = int(instanceIndex);
      const pixel = ivec2(id.mod(int(depthSide)), id.div(int(depthSide)));
      const p = vec2(pixel).add(0.5).div(depthSide).sub(0.5).mul(vec2(WIDTH, SIDE_PANE.height));
      const start = this.origin.add(vec3(0, p.y, p.x));
      const distance = blockerDepth(visibility, start, this.direction, FRAME_SPAN);
      textureStore(this.depth, pixel, vec4(distance.mul(this.direction.x.abs()), 0, 0, 1));
    })().compute(depthSide * depthSide, [64]).setName('room-window-depth');
  }

  update(renderer, room, direction) {
    if (!canSubmitSynchronousCompute(renderer) || this.failed === room) return false;
    if (this.room === room && this.direction.value.distanceToSquared(direction) < this.step2) return true;
    const { x0, x1, inner, back } = room.shell;
    const x = direction.x < 0 ? x1 - SIDE_PANE.inset : x0 + SIDE_PANE.inset;
    this.origin.value.set(x, SIDE_PANE.sill + SIDE_PANE.height / 2, (inner + back) / 2);
    this.direction.value.copy(direction);
    try {
      submitSynchronousCompute(renderer, this.kernel);
      this.dispatches++;
      this.room = room;
      return true;
    } catch (error) {
      this.failed = room;
      console.warn('Window depth unavailable for this room', error);
      return false;
    }
  }

  load(hit) {
    const uv = hit.div(vec2(WIDTH, SIDE_PANE.height)).add(0.5);
    return textureLoad(this.depth, ivec2(uv.mul(this.side).clamp(0, this.side - 1))).r;
  }

  transmission(hit, across, active) {
    return Fn(() => {
      const light = float(1).toVar();
      If(active.greaterThan(0), () => {
        const depth = this.load(hit);
        const width = across.mul(0.006).add(0.008);
        light.assign(smoothstep(width.negate(), width, depth.sub(across).add(width)));
      });
      return light;
    })();
  }

  reset() {
    this.room = this.failed = null;
  }

  dispose() {
    this.reset();
    this.kernel.dispose();
    this.depth.dispose();
  }
}
