const FURTHEST = 255;

/**
 * How many cells of air surround each cell of a finished volume, so a ray can cross
 * open air in one stride instead of a cell at a time.
 *
 * A cell's number is its distance in cells, by the longest axis, to the nearest solid one:
 * a ray that moves less than that many cells on every axis meets nothing. It holds for the
 * volume as it was when this was made, so make it once the rock is shaped.
 */
export class AirReach {
  /** Builds it across task boundaries; see `LocationWorkSteps`. */
  static* steps(grid) {
    const { nx, ny, nz, sy, sz, data } = grid;
    const cells = new Uint8Array(data.length);
    for (let index = 0; index < cells.length; index += 1) cells[index] = data[index] < 0 ? 0 : FURTHEST;
    yield;
    // One sweep each way over the half of the neighbours already visited gives the exact distance.
    for (const way of [1, -1]) {
      for (let slab = 0; slab < nz; slab += 1) {
        const k = way > 0 ? slab : nz - 1 - slab;
        for (let row = 0; row < ny; row += 1) {
          const j = way > 0 ? row : ny - 1 - row;
          for (let column = 0; column < nx; column += 1) {
            const i = way > 0 ? column : nx - 1 - column;
            const at = i + j * sy + k * sz;
            let near = cells[at] - 1;
            if (near < 0) continue;
            const left = i > 0, right = i < nx - 1;
            const behind = way > 0 ? i > 0 : i < nx - 1;
            if (behind) near = Math.min(near, cells[at - way]);
            const rowBehind = way > 0 ? j > 0 : j < ny - 1;
            if (rowBehind) {
              const from = at - way * sy;
              near = Math.min(near, cells[from]);
              if (left) near = Math.min(near, cells[from - 1]);
              if (right) near = Math.min(near, cells[from + 1]);
            }
            if (way > 0 ? k > 0 : k < nz - 1) {
              for (let side = -1; side <= 1; side += 1) {
                if (j + side < 0 || j + side >= ny) continue;
                const from = at - way * sz + side * sy;
                near = Math.min(near, cells[from]);
                if (left) near = Math.min(near, cells[from - 1]);
                if (right) near = Math.min(near, cells[from + 1]);
              }
            }
            cells[at] = near + 1;
          }
        }
        if (slab % 8 === 7) yield;
      }
    }
    return new AirReach(grid, cells);
  }

  constructor(grid, cells) {
    this.grid = grid;
    this.cells = cells;
    this.x = grid.min.x; this.y = grid.min.y; this.z = grid.min.z;
    this.perMetre = 1 / grid.voxel;
  }

  /** 0 in rock; otherwise how many cells the nearest rock is away. */
  airCells(x, y, z) {
    const { grid, perMetre } = this;
    const i = Math.floor((x - this.x) * perMetre + 0.5), j = Math.floor((y - this.y) * perMetre + 0.5), k = Math.floor((z - this.z) * perMetre + 0.5);
    if (i < 0 || j < 0 || k < 0 || i >= grid.nx || j >= grid.ny || k >= grid.nz) return grid.open ? 1 : 0;
    return this.cells[i + j * grid.sy + k * grid.sz];
  }
}
