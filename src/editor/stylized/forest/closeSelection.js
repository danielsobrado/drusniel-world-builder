export function projectedDiameter(radius, depth, camera) {
  return 1080 * Math.abs(camera.projectionMatrix.elements[5]) * radius
    / (camera.isOrthographicCamera ? 1 : Math.max(depth, camera.near));
}

export function eligible(tier, pixels, distance, resident) {
  const i = resident ? 1 : 0;
  return pixels >= tier.pixels[i] && distance <= tier.metres[i];
}

export function advanceFade(value, selected, deltaSeconds, duration) {
  const change = Math.max(0, deltaSeconds) / duration;
  return selected ? Math.min(1, value + change) : Math.max(0, value - change);
}

const compare = (a,b) => b.rank - a.rank || a.distance - b.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function insertBest(items, item, cap) {
  if (!cap || (items.length >= cap && compare(item, items.at(-1)) >= 0)) return;
  let lo = 0, hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compare(item, items[mid]) < 0) hi = mid;
    else lo = mid + 1;
  }
  items.splice(lo, 0, item);
  if (items.length > cap) items.pop();
}
