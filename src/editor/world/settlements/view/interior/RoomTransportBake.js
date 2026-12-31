export const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const DIRECTIONS = AXES.length;
export const ROW = 2 + DIRECTIONS * 3;

/** Two ambient coefficients followed by position, normal and albedo per visible face. */
export function bakeTransport(bounce, shell, { floor, height }, [nx, ny, nz]) {
  const { tracer, normals, indices, reflectance } = bounce;
  const data = new Float32Array(nx * ny * nz * ROW * 4);
  let row = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const p = [shell.x0 + (x + 0.5) * (shell.x1 - shell.x0) / nx,
      floor + (y + 0.5) * height / ny, shell.back + (z + 0.5) * (shell.inner - shell.back) / nz];
    for (const n of [AXES[2], AXES[3]]) {
      const light = bounce.gather(p, n);
      const weight = bounce.confidence * 0.5;
      for (let c = 0; c < 3; c++) {
        data[row + c] += weight * light[c];
        data[row + 3] += weight * light[3 + c];
        if (bounce.splitFire) data[row + 4 + c] += weight * light[6 + c];
      }
      data[row + 7] += weight;
    }
    for (let i = 0; i < DIRECTIONS && data[row + 7] > 0; i++) {
      const d = AXES[i];
      if (!tracer.cast(...p, ...d)) continue;
      const first = tracer.triangle * 3;
      const corner = indices[first] * 3;
      if (d[0] * normals[corner] + d[1] * normals[corner + 1] + d[2] * normals[corner + 2] >= 0) continue;
      const at = row + 8 + i * 12;
      for (let c = 0; c < 3; c++) {
        data[at + c] = p[c] + tracer.distance * d[c] - (c === 1 ? floor : 0);
        data[at + 4 + c] = normals[corner + c];
        data[at + 8 + c] = reflectance[corner + c] * (1 - tracer.u - tracer.v)
          + reflectance[indices[first + 1] * 3 + c] * tracer.u + reflectance[indices[first + 2] * 3 + c] * tracer.v;
      }
    }
    row += ROW * 4;
  }
  return data;
}
