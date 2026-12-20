import { Vector3 } from 'three';
import { writer, position } from './mesh.mjs';
import { grow, profileFor, stream } from './growth.mjs';
import { frond, spray, twig } from './blade.mjs';

const vector = values => new Vector3().fromArray(values);
const area = (a, b, c) => b.clone().sub(a).cross(c.clone().sub(a));

/** Recover disconnected cards, including triangle soup with a duplicated diagonal. */
function cards(source) {
  const { index, attributes } = source;
  const ids = new Map(), indexOf = [];
  for (let i = 0; i < attributes.position.values.length / 3; ++i) {
    const key = position(source, i).toArray().concat(attributes.uv?.values.slice(i * 2, i * 2 + 2) ?? []).join(',');
    if (!ids.has(key)) ids.set(key, i);
    indexOf.push(ids.get(key));
  }
  const triangles = [], neighbours = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const tri = index.slice(i, i + 3).map(n => indexOf[n]);
    triangles.push(tri);
    for (const id of tri) {
      if (!neighbours.has(id)) neighbours.set(id, []);
      neighbours.get(id).push(i / 3);
    }
  }
  const found = [];
  const allowed = source.role === 'auto' ? new Set(source.leafTriangles ?? []) : null;
  for (const [i, tri] of triangles.entries()) {
    const pair = new Set(tri.flatMap(v => neighbours.get(v)));
    if (pair.size !== 2 || Math.min(...pair) !== i) continue;
    const j = Math.max(...pair), other = triangles[j];
    if (allowed && (!allowed.has(i) || !allowed.has(j))) continue;
    const corners = [...new Set([...tri, ...other])];
    if (corners.length !== 4 || corners.some(v => neighbours.get(v).length > 2)) continue;
    const p = corners.map(id => position(source, id));
    const n = area(...p).normalize();
    if (n.lengthSq() < 0.9 || Math.abs(n.dot(p[3].clone().sub(p[0]))) > 1e-4) continue;
    if (n.dot(area(...other.map(k => position(source, k))).normalize()) < 0.99) continue;
    const edges = [tri, other].flatMap(t => t.map((a, k) => [a, t[(k + 1) % 3]]))
      .filter(([a, b]) => !(neighbours.get(a).length === 2 && neighbours.get(b).length === 2));
    const height = ([a, b]) => position(source, a).y + position(source, b).y;
    edges.sort((a, b) => height(a) - height(b) || a[0] - b[0]);
    if (edges.length !== 4) continue;
    const [a, b] = edges[0], c = edges.find(e => e[0] === b)?.[1], d = edges.find(e => e[1] === a)?.[0];
    if (c === undefined || d === undefined || new Set([a,b,c,d]).size !== 4) continue;
    found.push({ i, j, ids: [a,b,c,d], height: height(edges[0]) });
  }
  return found.sort((a, b) => b.height - a.height || a.i - b.i);
}

function bend(out, source, card, amount, phase) {
  const [a, b, c, d] = card.ids.map(id => position(source, id));
  const axis = d.clone().add(c).sub(a).sub(b).multiplyScalar(0.5);
  const normal = area(a, b, d).normalize();
  const width = a.distanceTo(b), length = axis.length();
  const branch = out.branchAt(a.clone().lerp(b, 0.5));
  const sprayDir = branch.clone().addScaledVector(axis.normalize(), 0.35).normalize();
  const row = [];
  for (let i = 0; i <= 3; ++i) {
    const t = i / 3;
    for (let j = 0; j <= 2; ++j) {
      const u = j / 2;
      const weights = [(1-u)*(1-t), u*(1-t), u*t, (1-u)*t];
      const p = [a,b,c,d].reduce((v, q, k) => v.addScaledVector(q, weights[k]), new Vector3());
      const rib = (1 - Math.abs(2*u - 1)) * Math.sin(Math.PI * t);
      const twist = (phase - 0.5) * (u - 0.5);
      p.addScaledVector(normal, amount * (width * (rib + twist*t) - length*t*t));
      const n = normal.clone().addScaledVector(axis, amount * (2*t - twist)).normalize();
      row.push(out.vertex(p, n, sprayDir, branch, phase, t, card.ids, weights));
      if (i && j) {
        const k = row.length - 1;
        out.indices.push(row[k-4], row[k-3], row[k], row[k-4], row[k], row[k-1]);
      }
    }
  }
}

function scaffold(out, source, name, config, variant, seed, budget, limit) {
  const g = config.growth, age = stream(...seed, 'age', 0)();
  const centres = source.lobes.map(l => vector(l.center));
  const ranked = centres.map((c, i) => ({ i, score: c.distanceTo(out.center) + 0.3*c.y }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const tips = source.tips.map(vector), touched = new Set();
  for (const { i } of ranked.slice(0, Math.min(g.maxLobes[source.tier], limit))) {
    const center = centres[i], radii = vector(source.lobes[i].radii);
    const r = Math.min(...radii.toArray());
    const local = p => p.clone().sub(center).divide(radii);
    const world = p => p.clone().multiply(radii).add(center);
    const tip = tips.slice().sort((a,b) => local(a).lengthSq() - local(b).lengthSq())[0];
    if (!tip || local(tip).lengthSq() > 1 || r < 0.01) continue;
    const outward = out.branchAt(center);
    if (!outward.lengthSq()) outward.y = 1;
    const nodes = grow(config, name, variant === 1, stream(...seed, 'growth', i), local(tip), outward);
    const donor = source.index.reduce((best, id) => position(source, id).distanceToSquared(center)
      < position(source, best).distanceToSquared(center) ? id : best, source.index[0]);
    const used = new Set();
    const ends = nodes.map((n, k) => ({ n, k })).filter(({ n }) => n.parent >= 0 && !n.children.length)
      .sort((a,b) => b.n.at.lengthSq() - a.n.at.lengthSq() || a.k - b.k);
    for (const { n, k } of ends) {
      const path = [];
      for (let j = k; j > 0 && !used.has(j); j = nodes[j].parent) path.push(j);
      const cost = path.length * 8 + Math.max(60, config.profiles[name].leaves * 16);
      if (out.indices.length / 3 + cost > budget) continue;
      const rng = stream(...seed, 'spray', i, k);
      const phase = rng();
      for (const j of path.reverse()) {
        const child = nodes[j], parent = nodes[child.parent];
        twig(out, world(parent.at), world(child.at), r * parent.radius, r * child.radius, donor, phase);
        used.add(j);
      }
      const start = world(nodes[n.parent].at), end = world(n.at);
      if (source.family === 'fern-frond') frond(out, config, start, end, donor, rng);
      else spray(out, config, name, start, end, r, donor, rng, age);
      touched.add(i);
    }
  }
  for (const id of source.index) {
    const p = position(source, id);
    let best = -1, distance = Infinity;
    for (const i of touched) {
      const d = Math.abs(p.clone().sub(centres[i]).divide(vector(source.lobes[i].radii)).length() - 1);
      if (d < distance) { distance = d; best = i; }
    }
    if (best >= 0 && distance < 0.2) p.lerp(centres[best], g.radialContraction);
    out.indices.push(out.original(id, p));
  }
  return touched.size;
}

export function convert(source, config, variant, budget, limit = Infinity) {
  const out = writer(source), name = profileFor(source, config);
  const seed = [config.schema, source.hash, source.key, variant];
  let replaced = 0;
  if (source.lobes.length && !source.mapped) {
    replaced = scaffold(out, source, name, config, variant, seed, budget, limit);
  } else {
    const selected = new Set();
    const max = Math.min(limit, Math.floor(budget / 10), source.tier === 'ground' ? 6 : Infinity);
    for (const card of cards(source)) {
      if (replaced >= max) break;
      bend(out, source, card, config.growth.bend * (variant ? 1 : 0.78), stream(...seed, 'bend', card.i)());
      selected.add(card.i);
      selected.add(card.j);
      ++replaced;
    }
    for (let j = 0; j < source.index.length; ++j) {
      if (!selected.has(Math.floor(j / 3))) out.indices.push(out.original(source.index[j]));
    }
  }
  return { ...out, replaced, profile: name, route: source.lobes.length && !source.mapped ? 'growth' : 'curved-card' };
}
