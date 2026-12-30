const TAU = Math.PI * 2;
const saturate = x => Math.max(0, Math.min(1, x));
const BATCH = 16;
const ARID = new Set(['plateau', 'dunes', 'badlands']);
const BLOCKER_STEPS = [1, 2, 4, 8];

function blockingAngle(heights, row, n, col, sign, spacing, h) {
  let slope = 0;
  for (const step of BLOCKER_STEPS) {
    const neighbour = heights[row + (col + n + sign * step) % n];
    slope = Math.max(slope, (neighbour - h) / (step * spacing));
  }
  return Math.round(255 * Math.atan(slope) / (Math.PI / 2));
}

// The last column neighbours the first. Each row stores crest, flank slope,
// snow retention and cavity light, all linear and independently filterable.
export class HorizonProfile {
  constructor({ columns, radii, ceilingMeters, quality, radialSearchMeters }) {
    this.columns = columns;
    this.radii = radii;
    this.ceiling = ceilingMeters;
    const size = columns * radii.length;
    this.heights = new Float32Array(size);
    this.pixels = new Uint8Array(size * 4);
    this.detail = quality === 'high' ? new Uint8Array(size * 4) : null;
    this.search = radialSearchMeters ?? 0;
    this.x = new Float64Array(columns);
    this.z = new Float64Array(columns);
    for (let i = 0; i < columns; i++) {
      this.x[i] = Math.cos(TAU * i / columns);
      this.z[i] = Math.sin(TAU * i / columns);
    }
  }

  column(job, size, col, radius) {
    const x = Math.floor((job.originX + this.x[col] * radius) / size);
    const z = Math.floor(-(job.originZ + this.z[col] * radius) / size);
    job.horizonSamples = (job.horizonSamples ?? 0) + 1;
    return job.relief.sample(x, z, job.relief.sampleMacroColumn(x, z));
  }

  sample(job, view, index) {
    const col = index % this.columns;
    const layer = Math.floor(index / this.columns);
    const ratio = this.radii[layer];
    const radius = ratio * view.radius;
    const size = view.worldStore.tileSize;
    const sea = job.relief.generator.seaLevel;
    let winner = this.column(job, size, col, radius);
    let rise = winner.tileId ? Math.max(0, winner.height - sea) : 0;
    const p = index * 4;
    if (this.detail) {
      let radial = 0.45;
      if (rise > 0 && layer < 2 && this.search > 0) {
        const gap = Math.min(ratio - (this.radii[layer - 1] ?? 1), (this.radii[layer + 1] ?? Infinity) - ratio);
        const delta = Math.min(this.search, 0.2 * gap * view.radius);
        const near = this.column(job, size, col, radius - delta);
        const far = this.column(job, size, col, radius + delta);
        if (near.tileId && far.tileId) radial = (far.height - near.height) / (2 * delta);
        const a = near.tileId ? (near.height - sea) * radius / (radius - delta) : 0;
        const b = far.tileId ? (far.height - sea) * radius / (radius + delta) : 0;
        if (a > rise) { rise = a; winner = near; }
        if (b > rise) { rise = b; winner = far; }
      }
      this.detail[p] = Math.round(255 * saturate(0.5 + radial * 0.5));
    }
    this.heights[index] = Math.min(rise, this.ceiling);
    const snow = saturate(Math.max(view.snowBiomeCover[winner.tileId] ?? 0,
      (winner.height - view.snowLine) / view.snowFade));
    // The high tier uses opposite ends of a continuous channel for dry rock and snow.
    const dry = ARID.has(job.relief.profiles?.[winner.tileId]);
    const cover = this.detail ? (dry && !snow ? 0 : 0.2 + 0.8 * snow) : snow;
    this.pixels[p + (this.detail ? 3 : 2)] = rise > 0 ? Math.round(255 * cover) : 0;
    if (rise > 0) {
      job.hasHorizon = true;
      job.peakMeters = Math.max(job.peakMeters ?? 0, this.heights[index]);
    }
  }

  shade(view, index) {
    const n = this.columns;
    const col = index % n;
    const h = this.heights[index];
    const left = this.heights[col ? index - 1 : index + n - 1];
    const right = this.heights[col === n - 1 ? index + 1 - n : index + 1];
    const spacing = TAU * view.radius * this.radii[Math.floor(index / n)] / n;
    const slope = (right - left) / (2 * spacing);
    const cavity = saturate(((left + right) * 0.5 - h) / spacing);
    const p = index * 4;
    if (this.detail) {
      const code = Math.round(65535 * h / this.ceiling);
      this.pixels[p] = code >> 8;
      this.pixels[p + 1] = code & 255;
      this.pixels[p + 2] = Math.round(255 * saturate(0.5 + slope * 0.5));
      this.detail[p + 1] = Math.round(255 * cavity);
      this.detail[p + 2] = blockingAngle(this.heights, index - col, n, col, -1, spacing, h);
      this.detail[p + 3] = blockingAngle(this.heights, index - col, n, col, 1, spacing, h);
      return;
    }
    this.pixels[p] = Math.round(255 * h / this.ceiling);
    this.pixels[p + 1] = Math.round(255 * saturate(0.5 + slope * 0.5));
    this.pixels[p + 3] = Math.round(255 * (1 - cavity * view.vistaConfig.cavityStrength));
  }

  advance(job, view, shouldYield) {
    const size = this.heights.length;
    let cursor = job.horizonCursor ?? 0;
    do {
      const end = Math.min(cursor + BATCH, size * 2);
      for (; cursor < end; cursor++) {
        if (cursor < size) this.sample(job, view, cursor);
        else this.shade(view, cursor - size);
      }
      job.horizonCursor = cursor;
    } while (cursor < size * 2 && !shouldYield?.());
    return cursor === size * 2;
  }
}
