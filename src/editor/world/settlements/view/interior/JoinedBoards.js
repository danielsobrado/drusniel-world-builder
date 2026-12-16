const UP = [0, 1, 0], DOWN = [0, -1, 0];
const BACK = [0, 0, -1], FRONT = [0, 0, 1];
const shade = (color, gain) => color.map(channel => channel * gain);

function quad(indices, a, b, c, d) {
  indices.push(a, b, c);
  indices.push(a, c, d);
}

// Each cut has its own UV island. The end bevel turns the top into the cut face.
function endCap(b, points, side, color, density) {
  const end = [side, 0, 0];
  const order = side < 0 ? [0, 1, 4, 5, 1, 2, 3, 4] : [5, 4, 1, 0, 4, 3, 2, 1];
  for (const offset of [0, 4]) {
    const base = b.reserveVertices(4);
    for (const i of order.slice(offset, offset + 4)) {
      const point = points[i];
      b.vertex(point, i === 2 || i === 3 ? UP : end, color, point[2] * density, point[1] * density);
    }
    quad(b.group.indices, base, base + 1, base + 2, base + 3);
  }
}

function board(b, x0, x1, z0, z1, y, outerBack, outerFront, random, spec, timber) {
  const { thickness, spans } = spec;
  const { boardTone, endTrim, edgeWear, grainScale, crown } = timber;
  const color = shade(timber.oak, boardTone[0] + random() * (boardTone[1] - boardTone[0]));
  const bottom = shade(color, timber.undersideTone);
  const end = shade(color, timber.endTone);
  const worn = shade(color, timber.wornTone);
  const joint = shade(color, timber.seamTone);
  const u = random(), v = random();
  const left = x0 + random() * endTrim, right = x1 - random() * endTrim;
  const maxRadius = Math.min(thickness, z1 - z0, (right - left) / spans) / 8;
  const radius = Math.min(spec.bevel, maxRadius);
  const wear = Math.min(edgeWear, maxRadius);
  const bow = Math.min(crown, maxRadius) * random();
  const tint = [outerBack ? color : joint, outerBack ? worn : joint, color,
    color, outerFront ? worn : joint, outerFront ? color : joint, bottom, bottom];
  const normals = [BACK, BACK, UP, UP, FRONT, FRONT, DOWN, DOWN];
  function write(points, k) {
    // Unwrap across the edge. Grain always follows v along the board.
    const p = points[k < 6 ? k : k === 6 ? 5 : 0];
    const across = p[2] - z0 + (k < 2 ? p[1] - y : k === 4 || k === 5 ? y - p[1] : 0);
    b.vertex(p, normals[k], tint[k], u + across * grainScale, v + (p[0] - x0) * grainScale);
  }
  const count = (spans + 1) * 8;
  const start = count <= b.batches.maxVertices ? b.reserveVertices(count) : null;
  const spacing = spec === timber.table && b.detailContacts?.spacing;
  const tops = spacing ? [] : null;
  let first, previous;
  for (let i = 0; i <= spans; i++) {
    const t = i / spans, x = left + (right - left) * t;
    const inset = bow * 4 * t * (1 - t);
    const lo = z0 + (outerBack ? inset + wear * random() : 0);
    const hi = z1 - (outerFront ? inset + wear * random() : 0);
    const r = radius * (0.75 + 0.25 * random());
    const topX = x + (i === 0 ? r : i === spans ? -r : 0);
    // Adjacent boards share the exact lower edge so rasterisation leaves no pinholes.
    const bottomX = x0 + endTrim + (x1 - x0 - 2 * endTrim) * t;
    const bottomLo = outerBack ? lo : z0 - timber.gap / 2;
    const bottomHi = outerFront ? hi : z1 + timber.gap / 2;
    const points = [
      [bottomX, y - thickness, bottomLo], [x, y - r, lo], [topX, y, lo + r],
      [topX, y, hi - r], [x, y - r, hi], [bottomX, y - thickness, bottomHi],
    ];
    if (!i) first = points;
    if (start !== null) for (let k = 0; k < 8; k++) write(points, k);
    if (previous) for (const k of [0, 1, 2, 3, 4, 6]) {
      if (k === 2 && tops) {
        tops.push([previous[2], previous[3], points[3], points[2]]);
        continue;
      }
      if (start === null) {
        // Small batches cannot share indices across a split.
        const a = b.reserveVertices(4);
        write(previous, k);
        write(points, k);
        write(points, k + 1);
        write(previous, k + 1);
        quad(b.group.indices, a, a + 1, a + 2, a + 3);
      } else {
        const a = start + i * 8 + k;
        quad(b.group.indices, a - 8, a, a + 1, a - 7);
      }
    }
    previous = points;
  }
  if (tops) {
    b.fineContact = true;
    for (const [a, c, d, e] of tops) {
      b.quad(a, c, d, e, UP, color, grainScale, [u + (a[2] - z0) * grainScale, v + (a[0] - x0) * grainScale], spacing);
    }
    b.fineContact = false;
  }
  endCap(b, first, -1, end, grainScale);
  endCap(b, previous, 1, end, grainScale);
}

/** Keep the bearing plane level and the entire silhouette inside the plan. */
export function joinedBoards(b, { x, z, width, depth }, y, random, spec, timber) {
  const { widths, spans, thickness, bevel } = spec;
  const { gap, endTrim } = timber;
  if (!Number.isSafeInteger(spans) || spans < 1
    || ![width, depth, thickness, bevel, gap, endTrim, timber.edgeWear, timber.crown].every(Number.isFinite)
    || !(thickness > 0 && bevel > 0 && gap > 0 && endTrim >= 0 && width > endTrim * 2 && timber.edgeWear >= 0 && timber.crown >= 0)
    || !widths.length || !widths.every(w => w * depth > gap)
    || Math.abs(widths.reduce((sum, w) => sum + w, 0) - 1) > 1e-6) throw new Error('Invalid joined board dimensions');
  b.use('wood');
  let edge = z - depth / 2;
  for (const [i, share] of widths.entries()) {
    const last = i === widths.length - 1;
    const next = edge + depth * share;
    board(b, x - width / 2, x + width / 2, edge + (i ? gap / 2 : 0), next - (last ? 0 : gap / 2),
      y, i === 0, last, random, spec, timber);
    edge = next;
  }
}
