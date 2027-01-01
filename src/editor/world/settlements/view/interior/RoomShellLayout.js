/** The six inner faces of a room, unfolded into one texture. Lengths in metres, positions in texels. */
export const SHELL_LAYERS = 3;
export const SHELL_CHANNELS = 4;

export function shellExtent(shell, height) {
  return [shell.x1 - shell.x0, height, shell.inner - shell.back];
}

/** Floor and ceiling share the first row, then back and front walls, then left and right. */
export function shellLayout([width, height, depth], { side, texel }) {
  const cells = (length, size) => Math.ceil(length / size - 1e-9);
  let size = Math.max(texel, 2 * Math.max(width, depth) / side, (depth + 2 * height) / side);
  while (2 * cells(Math.max(width, depth), size) > side || cells(depth, size) + 2 * cells(height, size) > side) size *= 1.01;
  const column = cells(Math.max(width, depth), size), rows = cells(depth, size), rise = cells(height, size);
  return { size, column, rows, rise, used: rows + 2 * rise };
}

/** Each face in the room's own frame: its axes, its plane, its inward normal and its place in the texture. */
export function shellFaces([width, height, depth], { size, column, rows, rise }) {
  const face = (u, v, across, up, plane, n, x, y) => ({ u, v, across, up, plane, n, x, y,
    columns: Math.ceil(across / size - 1e-9), lines: Math.ceil(up / size - 1e-9) });
  return [
    face(0, 2, width, depth, 0, [0, 1, 0], 0, 0),
    face(0, 2, width, depth, height, [0, -1, 0], column, 0),
    face(0, 1, width, height, 0, [0, 0, 1], 0, rows),
    face(0, 1, width, height, depth, [0, 0, -1], column, rows),
    face(2, 1, depth, height, 0, [1, 0, 0], 0, rows + rise),
    face(2, 1, depth, height, width, [-1, 0, 0], column, rows + rise),
  ];
}

/** Whether a vertex lies on the shell closely enough to take its light from the map. The shader applies the same rule. */
export function onShell(point, n, { shell, floor, height }, { facing, floorReach, wallReach }) {
  const y = point[1] - floor;
  if (Math.abs(n[1]) > facing) return (n[1] > 0 ? Math.abs(y) : Math.abs(height - y)) < floorReach;
  if (Math.abs(n[0]) > facing) return (n[0] > 0 ? point[0] - shell.x0 : shell.x1 - point[0]) < wallReach;
  if (Math.abs(n[2]) > facing) return (n[2] > 0 ? point[2] - shell.back : shell.inner - point[2]) < wallReach;
  return false;
}
