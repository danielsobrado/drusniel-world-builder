import { BufferAttribute } from 'three/webgpu';

// Keep the outside polygon at each plane. Only the remainder reaches the next plane.
function split(indices, distance, interpolate) {
  const inside = [], outside = [];
  let a = indices.at(-1), da = distance(a);
  for (const b of indices) {
    const db = distance(b);
    if (da * db < 0) {
      const cut = interpolate(a, b, da / (da - db));
      inside.push(cut);
      outside.push(cut);
    }
    if (db >= 0) inside.push(b);
    if (db <= 0) outside.push(b);
    a = b;
    da = db;
  }
  return { inside, outside };
}

/** Cuts only a private workshop mesh. Workshop +X runs opposite footprint +X. */
export function cutEntrance(geometry, shell, floor, top) {
  const { position } = geometry.attributes;
  const planes = [[0, -shell.doorRight, 1], [0, -shell.doorLeft, -1], [1, floor, 1], [1, top, -1], [2, shell.inner, 1]];
  const source = geometry.index?.array;
  const count = source?.length ?? position.count;
  const result = [];
  const streams = Object.entries(geometry.attributes).map(([name, attribute]) => ({ name, attribute, extra: [] }));
  const coords = streams.find(s => s.name === 'position');
  const read = ({ attribute, extra }, i) => i < attribute.array.length ? attribute.array[i] : extra[i - attribute.array.length];
  const interpolate = (a, b, t) => {
    const id = position.count + coords.extra.length / 3;
    for (const stream of streams) {
      const n = stream.attribute.itemSize;
      for (let j = 0; j < n; j++) {
        const first = read(stream, a * n + j);
        stream.extra.push(first + t * (read(stream, b * n + j) - first));
      }
    }
    return id;
  };
  const emit = polygon => {
    for (let i = 2; i < polygon.length; i++) result.push(polygon[0], polygon[i - 1], polygon[i]);
  };
  const distances = planes.map(([axis, limit, sign]) => index => sign * (read(coords, index * 3 + axis) - limit));
  for (let i = 0; i < count; i += 3) {
    const face = source ? [source[i], source[i + 1], source[i + 2]] : [i, i + 1, i + 2];
    if (distances.some(d => face.every(v => d(v) <= 0))) {
      emit(face);
      continue;
    }
    let pending = face;
    for (const distance of distances) {
      const { inside, outside } = split(pending, distance, interpolate);
      emit(outside);
      pending = inside;
      if (pending.length < 3) break;
    }
  }
  for (const { name, attribute, extra } of streams) {
    if (!extra.length) continue;
    const array = new attribute.array.constructor(attribute.array.length + extra.length);
    array.set(attribute.array);
    array.set(extra, attribute.array.length);
    geometry.setAttribute(name, new BufferAttribute(array, attribute.itemSize, attribute.normalized));
  }
  geometry.setIndex(result);
  return geometry;
}
