const UP = [0, 1, 0], DOWN = [0, -1, 0];

/** Each grid covers one unpartitioned shell. Never filter light across a closed divider. */
export function bakeRoomProbes(bounce, shell, { floor, height }) {
  const [nx, ny, nz] = bounce.landmark.probeGrid;
  const samples = new Float32Array(nx * ny * nz * 4);
  let i = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const p = [shell.x0 + (x + 0.5) * (shell.x1 - shell.x0) / nx,
      floor + (y + 0.5) * height / ny, shell.back + (z + 0.5) * (shell.inner - shell.back) / nz];
    const upper = bounce.gather(p, UP), lower = bounce.gather(p, DOWN);
    for (let c = 0; c < 3; c++) samples[i++] = (upper[9 + c] + lower[9 + c]) * 0.5;
    samples[i++] = 1;
  }
  return samples;
}
