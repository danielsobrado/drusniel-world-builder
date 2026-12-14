const clampNdc = value => Math.max(-1, Math.min(1, value));

function axisSpan(center, extent, wMin, wMax) {
  const lower = center - extent, upper = center + extent;
  const min = Math.min(lower / wMin, lower / wMax);
  const max = Math.max(upper / wMin, upper / wMax);
  return Math.max(0, clampNdc(max) - clampNdc(min));
}

/** Diagnostic upper-envelope XY rectangles, not measured fragments or actual visibility. */
export function estimateParticleScreenCoverage(streams, count, matrix) {
  const { vfxA, vfxC, vfxE } = streams;
  const e = matrix.elements;
  const scaleX = Math.hypot(e[0], e[4], e[8]);
  const scaleY = Math.hypot(e[1], e[5], e[9]);
  const scaleW = Math.hypot(e[3], e[7], e[11]);
  let screenRectViewportSum = 0, billowRectViewportSum = 0;
  let offscreenXYInstances = 0, eyeCrossingInstances = 0, invalidCoverageInstances = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const x = vfxA[o], y = vfxA[o + 1], z = vfxA[o + 2], size = Math.abs(vfxA[o + 3]);
    const orientation = Math.floor(vfxE[o]) % 4;
    const extentY = orientation === 1 ? Math.abs(vfxC[o + 3]) : size;
    // For ordinary normalized camera axes, this L1 radius also covers nonorthogonal axial sprites.
    const radius = (size + extentY) * 0.5;
    const cx = e[0] * x + e[4] * y + e[8] * z + e[12];
    const cy = e[1] * x + e[5] * y + e[9] * z + e[13];
    const cw = e[3] * x + e[7] * y + e[11] * z + e[15];
    const dx = radius * scaleX, dy = radius * scaleY, dw = radius * scaleW;
    if (!Number.isFinite(cx + cy + cw + dx + dy + dw)) { invalidCoverageInstances++; continue; }
    const wMin = cw - dw, wMax = cw + dw;
    let area = 0;
    if (wMax <= 0) offscreenXYInstances++;
    else if (wMin <= 0) { area = 1; eyeCrossingInstances++; }
    else {
      area = axisSpan(cx, dx, wMin, wMax) * axisSpan(cy, dy, wMin, wMax) * 0.25;
      if (area === 0) offscreenXYInstances++;
    }
    screenRectViewportSum += area;
    if (vfxE[o + 1] >= 1.5) billowRectViewportSum += area;
  }
  return { coverageSamples: 1, coverageInputInstances: count, screenRectViewportSum, billowRectViewportSum,
    offscreenXYInstances, eyeCrossingInstances, invalidCoverageInstances };
}
