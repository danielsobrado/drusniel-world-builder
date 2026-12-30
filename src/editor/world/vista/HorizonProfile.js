const TAU = Math.PI * 2;
const saturate = x => Math.max(0, Math.min(1, x));
const BATCH = 16;

// The last column neighbours the first. Each row stores crest, flank slope,
// snow retention and cavity light, all linear and independently filterable.
export class HorizonProfile {
  constructor({ columns, radii, ceilingMeters }) {
    this.columns = columns;
    this.radii = radii;
    this.ceiling = ceilingMeters;
    const size = columns * radii.length;
    this.heights = new Float32Array(size);
    this.pixels = new Uint8Array(size * 4);
    this.x = new Float64Array(columns);
    this.z = new Float64Array(columns);
    for (let i = 0; i < columns; i++) {
      this.x[i] = Math.cos(TAU * i / columns);
      this.z[i] = Math.sin(TAU * i / columns);
    }
  }

  sample(job, view, index) {
    const col = index % this.columns;
    const radius = this.radii[Math.floor(index / this.columns)] * view.radius;
    const size = view.worldStore.tileSize;
    const x = Math.floor((job.originX + this.x[col] * radius) / size);
    const z = Math.floor(-(job.originZ + this.z[col] * radius) / size);
    const relief = job.relief;
    const { height, tileId } = relief.sample(x, z, relief.sampleMacroColumn(x, z));
    const rise = tileId ? Math.max(0, height - relief.generator.seaLevel) : 0;
    this.heights[index] = Math.min(rise, this.ceiling);
    this.pixels[index * 4 + 2] = rise > 0 ? Math.round(255 * saturate(Math.max(
      view.snowBiomeCover[tileId] ?? 0, (height - view.snowLine) / view.snowFade,
    ))) : 0;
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
