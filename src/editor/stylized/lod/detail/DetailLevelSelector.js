import { frame } from '../../../../config/FrameArchitecture.js';
import { IndirectStorageBufferAttribute, Vector2 } from 'three/webgpu';

/** indexCount, instanceCount, firstIndex, baseVertex, firstInstance. */
const ARGS = 5;
/** A coarser level must be this much better than allowed, so that a standing camera's plants do not flicker. */
export const HYSTERESIS = 0.85;
const scratchSize = new Vector2();

function supportsFirstInstance(renderer) {
  try { return renderer.hasFeature('indirect-first-instance') === true; } catch { return false; }
}

export function drawingBufferHeight(renderer) {
  return renderer?.getDrawingBufferSize?.(scratchSize).y || 0;
}

/** Pixels one metre covers at one metre away (perspective), or anywhere (orthographic). */
export function pixelsPerMeter(camera, viewportHeight) {
  return viewportHeight * Math.abs(camera.projectionMatrix.elements[5]) / 2;
}

/**
 * Picks each plant's coarsest version whose error stays under the allowed pixels, and draws the
 * versions of one prototype as ranges of one mesh: the rows are sorted by level, and one indirect
 * draw covers each. That needs WebGPU's `indirect-first-instance`; without it all stay full.
 */
export class DetailLevelSelector {
  constructor(renderer, maxErrorPixels) {
    this.renderer = renderer;
    this.maxErrorPixels = maxErrorPixels;
    this.supported = null;
    this.previous = new WeakMap();
    this.errors = new WeakMap();
  }

  get enabled() { return this.supported ??= supportsFirstInstance(this.renderer); }

  /** Metres of error of each level all of a prototype's parts have, finest first. */
  errorsOf(parts) {
    let errors = this.errors.get(parts);
    if (!errors) {
      const levels = parts.map(part => part.geometry.userData?.detailLevels ?? [{ error: 0 }]);
      errors = Array.from({ length: Math.min(...levels.map(list => list.length)) },
        (_, level) => Math.max(...levels.map(list => list[level].error)));
      this.errors.set(parts, errors);
    }
    return errors;
  }

  /** The coarsest level allowed where one metre covers `pixels` pixels. */
  level(errors, pixels, previous = 0) {
    for (let level = errors.length - 1; level > 0; level--) {
      const allowed = this.maxErrorPixels * (level <= previous ? 1 : HYSTERESIS);
      if (errors[level] * pixels <= allowed) return level;
    }
    return 0;
  }

  /** `level`, remembering the row's last one. `scale` is how much larger than its prototype the plant stands. */
  levelFor(errors, row, pixels, scale) {
    const level = this.level(errors, pixels * scale, this.previous.get(row.matrix));
    this.previous.set(row.matrix, level);
    return level;
  }

  /** @param {number[]} counts rows of each level, in the order the mesh holds them */
  draw(mesh, counts) {
    const { geometry } = mesh, ranges = geometry.userData.detailLevels ?? [{ start: 0, count: geometry.index.count }];
    if (!geometry.indirect) {
      const indirect = new IndirectStorageBufferAttribute(new Uint32Array(ranges.length * ARGS), ARGS);
      geometry.setIndirect(indirect, []);
      geometry.addEventListener('dispose', () => indirect.dispose?.());
    }
    const args = geometry.indirect.array;
    const previous = geometry.indirectOffset;
    let offsets = frame.reuseDraws && Array.isArray(previous) ? previous : [];
    let drawn = 0, changed = !frame.reuseDraws;
    let first = 0;
    for (const [level, { start, count }] of ranges.entries()) {
      const instances = counts[level] ?? 0;
      const at = level * ARGS;
      if (args[at] !== count || args[at + 1] !== instances || args[at + 2] !== start || args[at + 4] !== first) {
        args[at] = count;
        args[at + 1] = instances;
        args[at + 2] = start;
        args[at + 3] = 0;
        args[at + 4] = first;
        changed = true;
      }
      if (instances > 0) {
        const offset = at * Uint32Array.BYTES_PER_ELEMENT;
        if (offsets[drawn] !== offset) {
          if (offsets === previous) offsets = previous.slice(0, drawn);
          offsets.push(offset);
        }
        drawn++;
      }
      first += instances;
    }
    if (changed) geometry.indirect.needsUpdate = true;
    if (offsets.length !== drawn) offsets = offsets.slice(0, drawn);
    if (previous !== offsets) geometry.indirectOffset = offsets;
  }
}

/** Triangles one instance of `mesh` draws at `level`. */
export function levelTriangles(mesh, level) {
  const { index, attributes, userData } = mesh.geometry;
  return (userData.detailLevels?.[level]?.count ?? index?.count ?? attributes.position.count) / 3;
}
