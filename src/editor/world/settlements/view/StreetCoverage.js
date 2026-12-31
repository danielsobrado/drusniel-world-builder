import { BackSide, DoubleSide, Matrix4 } from 'three/webgpu';

const NEAR = 0.05;
/** How far past a wall a target must start, in metres, and how much wider than its bounds it is taken to be, in half screens. */
export const DEPTH_SLACK = 0.12, SCREEN_SLACK = 0.002;
const modelView = new Matrix4();
/** x, y and distance ahead of the camera, for a face's corners before and after the near plane cuts it. */
const corners = new Float64Array(12), cut = new Float64Array(18), screen = new Float64Array(12);

/**
 * Which tiles of the screen solid walls cover completely, and how far away.
 *
 * A tile counts only where one wall covers all of it, at the wall's farthest depth there, and a target is hidden
 * only where every tile it touches is covered in front of it. Walls side by side add up. Both roundings can only
 * leave something drawn that could have been hidden.
 */
export class StreetCoverage {
  constructor(width = 48, height = 27) {
    this.width = width;
    this.height = height;
    /** 1 / distance of the nearest cover; 0 where there is none. */
    this.cover = new Float32Array(width * height);
    this.view = new Matrix4();
    this.empty = true;
  }

  begin(camera) {
    this.view.copy(camera.matrixWorld).invert();
    const { elements } = camera.projectionMatrix;
    this.scaleX = elements[0];
    this.scaleY = elements[5];
    this.shiftX = elements[8];
    this.shiftY = elements[9];
    this.near = Math.max(NEAR, camera.near) + DEPTH_SLACK;
    this.cover.fill(0);
    this.empty = true;
  }

  /** Adds a flat convex face of three or four corners, counter-clockwise from its front. Returns whether it covers a tile. */
  add(face, matrix, side) {
    if (this.raster?.clipPipeline) {
      return this.raster.wall(face, matrix, side === DoubleSide ? 0 : side === BackSide ? -1 : 1);
    }
    const count = face.length / 3, e = modelView.multiplyMatrices(this.view, matrix).elements;
    for (let i = 0; i < count; i++) {
      const x = face[i * 3], y = face[i * 3 + 1], z = face[i * 3 + 2];
      corners[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      corners[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      corners[i * 3 + 2] = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
    }
    const ux = corners[3] - corners[0], uy = corners[4] - corners[1], uz = corners[5] - corners[2];
    const vx = corners[6] - corners[0], vy = corners[7] - corners[1], vz = corners[8] - corners[2];
    // The third axis runs away from the camera, so the front of a face looks along minus this normal.
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const plane = nx * corners[0] + ny * corners[1] + nz * corners[2];
    if (plane === 0 || (side !== DoubleSide && (plane > 0) === (side === BackSide))) return false;
    const kept = this.clip(count);
    if (kept < 3) return false;
    // 1 / distance over the screen is a plane: a * x + b * y + c.
    const a = nx / (this.scaleX * plane), b = ny / (this.scaleY * plane);
    return this.fill(kept, a, b, a * this.shiftX + b * this.shiftY + nz / plane);
  }

  /** Cuts the face at the near plane, into `screen`. */
  clip(count) {
    let kept = 0;
    for (let i = 0; i < count; i++) {
      const at = i * 3, next = ((i + 1) % count) * 3;
      const here = corners[at + 2] - this.near, there = corners[next + 2] - this.near;
      if (here >= 0) { cut.set(corners.subarray(at, at + 3), kept * 3); kept++; }
      if ((here >= 0) === (there >= 0)) continue;
      const t = here / (here - there);
      for (let axis = 0; axis < 3; axis++) cut[kept * 3 + axis] = corners[at + axis] + t * (corners[next + axis] - corners[at + axis]);
      kept++;
    }
    for (let i = 0; i < kept; i++) {
      screen[i * 2] = this.scaleX * cut[i * 3] / cut[i * 3 + 2] - this.shiftX;
      screen[i * 2 + 1] = this.scaleY * cut[i * 3 + 1] / cut[i * 3 + 2] - this.shiftY;
    }
    return kept;
  }

  fill(count, a, b, c) {
    const { width, height, cover } = this;
    let area = 0, low = 1, high = -1;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      area += screen[i * 2] * screen[j * 2 + 1] - screen[j * 2] * screen[i * 2 + 1];
      low = Math.min(low, screen[i * 2 + 1]);
      high = Math.max(high, screen[i * 2 + 1]);
    }
    if (area === 0) return false;
    if (this.raster) return this.raster.face(screen, count, Math.sign(area), a, b, c);
    const turn = Math.sign(area), tileX = 2 / width, tileY = 2 / height;
    let covered = false;
    const last = Math.min(height, Math.floor((high + 1) / tileY));
    for (let row = Math.max(0, Math.ceil((low + 1) / tileY)); row < last; row++) {
      const y0 = row * tileY - 1, y1 = y0 + tileY;
      let left = -1, right = 1;
      for (let i = 0; i < count && left < right; i++) {
        const j = (i + 1) % count, x = screen[i * 2], y = screen[i * 2 + 1];
        const dx = turn * (screen[j * 2] - x), dy = turn * (screen[j * 2 + 1] - y);
        // Inside is dx * (Y - y) - dy * (X - x) >= 0, asked at the row's worse edge.
        const room = dx * ((dx > 0 ? y0 : y1) - y);
        if (dy > 0) right = Math.min(right, x + room / dy);
        else if (dy < 0) left = Math.max(left, x + room / dy);
        else if (room < 0) right = left;
      }
      const end = Math.floor((right + 1) / tileX), farY = b * (b > 0 ? y0 : y1) + c;
      for (let column = Math.ceil((left + 1) / tileX); column < end; column++) {
        const nearness = a * ((a > 0 ? column : column + 1) * tileX - 1) + farY, tile = row * width + column;
        if (nearness > cover[tile]) cover[tile] = nearness;
        covered = true;
      }
    }
    if (covered) this.empty = false;
    return covered;
  }

  /** Whether a box lies wholly beyond one side of the view, by its centre and half its size along each axis. */
  outside(e, min, max) {
    const x = (min.x + max.x) / 2, y = (min.y + max.y) / 2, z = (min.z + max.z) / 2;
    const hx = (max.x - min.x) / 2, hy = (max.y - min.y) / 2, hz = (max.z - min.z) / 2;
    const depth = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
    if (depth + Math.abs(e[2]) * hx + Math.abs(e[6]) * hy + Math.abs(e[10]) * hz < 0) return true;
    return this.beyond(e, 0, this.scaleX, this.shiftX, x, y, z, hx, hy, hz, depth)
      || this.beyond(e, 1, this.scaleY, this.shiftY, x, y, z, hx, hy, hz, depth);
  }

  beyond(e, axis, scale, shift, x, y, z, hx, hy, hz, depth) {
    const at = scale * (e[axis] * x + e[axis + 4] * y + e[axis + 8] * z + e[axis + 12]) - shift * depth;
    // `sign * at - edge * depth` is above 0 beyond that side; its reach over the box is the sum over the axes.
    const edge = 1 + SCREEN_SLACK, a = scale * e[axis] + shift * e[2], b = scale * e[axis + 4] + shift * e[6], c = scale * e[axis + 8] + shift * e[10];
    const da = edge * e[2], db = edge * e[6], dc = edge * e[10];
    return at - edge * depth > Math.abs(a + da) * hx + Math.abs(b + db) * hy + Math.abs(c + dc) * hz
      || -at - edge * depth > Math.abs(da - a) * hx + Math.abs(db - b) * hy + Math.abs(dc - c) * hz;
  }

  /** Whether a box placed by `matrix` is off the screen or behind the walls. */
  hides({ min, max }, matrix) {
    const e = modelView.multiplyMatrices(this.view, matrix).elements;
    const { scaleX, scaleY, shiftX, shiftY, width, height, cover } = this;
    if (this.outside(e, min, max)) return true;
    if (this.empty) return false;
    let nearest = Infinity, left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? max.x : min.x, y = i & 2 ? max.y : min.y, z = i & 4 ? max.z : min.z;
      const depth = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
      const sx = scaleX * (e[0] * x + e[4] * y + e[8] * z + e[12]) - shiftX * depth;
      const sy = scaleY * (e[1] * x + e[5] * y + e[9] * z + e[13]) - shiftY * depth;
      if (!(depth > this.near)) return false;
      if (depth < nearest) nearest = depth;
      left = Math.min(left, sx / depth); right = Math.max(right, sx / depth);
      bottom = Math.min(bottom, sy / depth); top = Math.max(top, sy / depth);
    }
    const needed = 1 / (nearest - DEPTH_SLACK);
    const x0 = Math.max(0, Math.floor((left - SCREEN_SLACK + 1) / 2 * width)), x1 = Math.min(width - 1, Math.floor((right + SCREEN_SLACK + 1) / 2 * width));
    const y0 = Math.max(0, Math.floor((bottom - SCREEN_SLACK + 1) / 2 * height)), y1 = Math.min(height - 1, Math.floor((top + SCREEN_SLACK + 1) / 2 * height));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!(cover[y * width + x] > needed)) return false;
    return true;
  }
}
