import { createHash } from 'node:crypto';
import { Vector3 } from 'three';

export function stream(...parts) {
  let seed = createHash('sha256').update(parts.join('|')).digest().readUInt32BE(28);
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let v = Math.imul(seed ^ (seed >>> 15), seed | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

export function profileFor(asset, config) {
  const match = Object.keys(config.patterns).find(key => new RegExp(config.patterns[key], 'i').test(asset.key));
  if (match === 'alpine') return match;
  const family = asset.family === 'default' ? null : config.families[asset.family];
  return family ?? match ?? config.families.default;
}

export function rightAxis(direction, prior) {
  if (prior) {
    const transported = prior.clone().addScaledVector(direction, -prior.dot(direction));
    if (transported.lengthSq() > 1e-8) return transported.normalize();
  }
  const axis = direction.toArray().map(Math.abs);
  return new Vector3().setComponent(axis.indexOf(Math.min(...axis)), 1).cross(direction).normalize();
}

function attractors(name, profile, open, random) {
  const points = [];
  for (let i = 0; i < profile.points * 32 && points.length < profile.points; ++i) {
    const p = new Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
    if (p.lengthSq() > 1 || p.length() < 0.35) continue;
    if (!open) p.set(p.x * 0.78, p.y + 0.1, p.z * 0.78);
    if (name === 'tundra') p.y *= 0.35;
    if (name === 'savanna') p.y *= 0.5;
    if (name === 'alpine') p.x += 0.18 * Math.max(p.y, 0);
    if (p.lengthSq() <= 1) points.push(p);
  }
  return points;
}

export function grow(config, name, open, random, root, outward) {
  const p = config.profiles[name], g = config.growth;
  let points = attractors(name, p, open, random);
  const nodes = [{ at: root.clone(), axis: outward, right: rightAxis(outward), parent: -1, depth: 0, children: [], arc: 0 }];
  for (let round = 0; round < g.iterations && nodes.length <= g.segments; ++round) {
    const groups = nodes.map(() => []);
    points = points.filter(point => {
      let nearest = -1, best = Infinity;
      for (let i = 0; i < nodes.length; ++i) {
        const d = point.distanceToSquared(nodes[i].at);
        if (d < best) { best = d; nearest = i; }
      }
      if (best <= g.kill ** 2) return false;
      if (best <= g.radius ** 2) groups[nearest].push(point.clone().sub(nodes[nearest].at).normalize());
      return true;
    });
    const before = nodes.length;
    for (const [id, directions] of groups.entries()) {
      const parent = nodes[id];
      if (!directions.length || parent.depth >= g.maxDepth || parent.children.length >= 2) continue;
      const plus = [], minus = [];
      for (const d of directions) (d.dot(parent.right) >= 0 ? plus : minus).push(d);
      const fans = Math.min(plus.length, minus.length) >= 3
        ? [plus, minus].sort((a, b) => b.length - a.length) : [directions];
      for (const fan of fans) {
        if (parent.children.length >= 2 || nodes.length > g.segments) break;
        const axis = fan.reduce((v, d) => v.add(d), new Vector3()).divideScalar(fan.length)
          .addScaledVector(parent.axis, 0.3).addScaledVector(outward, 0.12);
        axis.y += p.up - p.droop * (parent.depth / g.maxDepth) ** 2;
        axis.normalize();
        const length = p.step * (parent.children.length === 0 ? 1.10 : 0.85);
        const at = parent.at.clone().addScaledVector(axis, length);
        if (at.lengthSq() > 1 || nodes.some(n => n.at.distanceToSquared(at) < g.spacing ** 2)) continue;
        parent.children.push(nodes.length);
        nodes.push({ at, axis, parent: id, right: rightAxis(axis, parent.right), depth: parent.depth + 1,
          children: [], arc: parent.arc + length });
      }
    }
    if (before === nodes.length) break;
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    n.radius = n.children.length ? Math.min(0.04, Math.hypot(...n.children.map(k => nodes[k].radius))) : g.stemRadius;
  }
  return nodes;
}
