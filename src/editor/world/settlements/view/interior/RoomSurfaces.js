import { InteriorBuilder } from './InteriorBuilder.js';

const DISCARD = Object.freeze({ push() {} });

/**
 * Draws a room like InteriorBuilder, but keeps what light can fall on: triangles in
 * the footprint frame with their bare reflectance. Whatever a recipe draws takes
 * part in the bounce without a second description of it.
 */
export class RoomSurfaces extends InteriorBuilder {
  positions = [];
  normals = [];
  reflectance = [];
  indices = [];

  constructor(means) {
    super();
    this.means = means;
  }

  box(x0, x1, z0, z1, bottom, top, color, options) {
    this.boxes?.push([Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1), bottom, top]);
    super.box(x0, x1, z0, z1, bottom, top, color, options);
  }

  reserveVertices() {
    this.mean = this.means ? this.means[this.materialKey] : 0;
    this.group = { indices: this.mean === undefined ? DISCARD : this.indices };
    return this.positions.length / 3;
  }

  vertex(point, n, color) {
    const { mean } = this;
    if (mean === undefined) return;
    this.positions.push(point[0], point[1], point[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.reflectance.push(color[0] * mean, color[1] * mean, color[2] * mean);
  }

  store() {}

  /**
   * Flame and spark cards are self-lit and thin: light neither falls on them nor
   * stops at them. Left out whole, since `store` keeps no vertex of theirs and
   * their indices would point past the positions.
   */
  card() {}
}
