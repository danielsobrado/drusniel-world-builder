const TAU = 2 * Math.PI;

/**
 * The backdrop's regular triangle under a canonical point: its three vertices and the point's weights.
 * Matches the published polar mesh's diagonal and chord, including the wrap at spoke zero. Null over the
 * central hole and past the regular rows; a vista refines the rows beyond its split.
 */
export function backdropTriangle(view, x, z) {
  const { radii, angularResolution: spokes } = view;
  const dx = x - view.builtOriginX, dz = z - view.builtOriginZ;
  const step = TAU / spokes;
  const angle = (Math.atan2(dz, dx) + TAU) % TAU;
  const spoke = Math.floor(angle / step) % spokes;
  const radius = Math.hypot(dx, dz) * Math.cos(angle - (spoke + 0.5) * step) / Math.cos(step / 2);
  let lo = 0, hi = view.vista?.split ?? radii.length - 1;
  if (radius < radii[0] || radius > radii[hi]) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (radius < radii[mid]) hi = mid;
    else lo = mid;
  }
  const a = lo * spokes + spoke, b = lo * spokes + (spoke + 1) % spokes;
  const c = a + spokes, d = b + spokes;
  const along = (dx * Math.cos(spoke * step) + dz * Math.sin(spoke * step));
  const across = (radius - along) / (1 - Math.cos(step));
  const t = (radius - radii[lo]) / (radii[hi] - radii[lo]);
  const v = across / radii[lo];
  const w = (across - (1 - t) * radii[lo]) / radii[hi];
  return v + t <= 1 ? { i: a, j: b, k: c, u0: 1 - t - v, u1: v, u2: t }
    : { i: b, j: c, k: d, u0: 1 - t, u1: t - w, u2: w };
}

/** Height of the mesh as it is drawn for a camera; null where `backdropTriangle` is. Twin of `vistaPosition`. */
export function drawnBackdropHeight(view, x, z, camera) {
  const triangle = backdropTriangle(view, x, z);
  if (!triangle) return null;
  const { positions, builtOriginX, builtOriginZ } = view;
  const lifts = view.vista ? view.geometry.getAttribute('vistaLift').array : null;
  const height = v => {
    const y = positions[v * 3 + 1];
    if (!lifts) return y;
    const { fadeStartMeters: near, fadeEndMeters: far } = view.vistaConfig;
    const distance = Math.hypot(positions[v * 3] + builtOriginX - camera.x,
      positions[v * 3 + 2] + builtOriginZ - camera.z);
    const t = Math.min(1, Math.max(0, (distance - near) / (far - near)));
    return y + lifts[v] * (t * t * (3 - 2 * t) - 1);
  };
  const { i, j, k, u0, u1, u2 } = triangle;
  return u0 * height(i) + u1 * height(j) + u2 * height(k);
}
