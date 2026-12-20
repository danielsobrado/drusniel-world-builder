import { TAU } from './finish.js';

const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit = v => {
  const d = Math.hypot(...v);
  if (!(d > 1e-12)) throw new Error('Degenerate craft surface');
  return v.map(n => n/d);
};

/** Indexed local geometry. Each grid shares normals internally and splits at material seams. */
export class Surface {
  positions = [];
  normals = [];
  uvs = [];
  indices = [];
  tones = [];

  vertex(p, n, u, v, tint = 1) {
    this.positions.push(...p);
    this.normals.push(...n);
    this.uvs.push(u, v);
    this.tones.push(tint);
    return this.tones.length - 1;
  }

  face(points, outward, tint = 1) {
    const [a,b,,d = points[2]] = points;
    const u = sub(b,a), v = sub(d,a);
    let n = unit(cross(u,v));
    const reverse = dot(n,outward) < 0;
    if (reverse) n = n.map(x => -x);
    const start = this.tones.length;
    points.forEach((p,i) => this.vertex(p, n, i === 1 || i === 2 ? Math.hypot(...u) : 0,
      i > 1 ? Math.hypot(...v) : 0, tint));
    for (let i = 2; i < points.length; i++) {
      this.indices.push(start, start + (reverse ? i : i-1), start + (reverse ? i-1 : i));
    }
  }

  grid(cols, rows, position, outward, tint = () => 1, { wrap = false, width = 1, height = 1 } = {}) {
    const step = cols + 1;
    const points = Array.from({ length: step * (rows + 1) }, (_, i) =>
      position((i % step)/cols, Math.floor(i/step)/rows));
    const point = (x,y) => points[y*step+x];
    const start = this.tones.length;
    for (let y = 0; y <= rows; ++y) for (let x = 0; x <= cols; ++x) {
      const a = point(x,y), u = x/cols, v = y/rows;
      const du = sub(point(x === cols ? (wrap ? 1 : cols) : x+1,y), point(x ? x-1 : wrap ? cols-1 : 0,y));
      const dv = sub(point(x,Math.min(rows,y+1)), point(x,Math.max(0,y-1)));
      const n = unit(cross(du,dv));
      const reverse = dot(n, outward(u,v)) < 0;
      const i = this.vertex(a, reverse ? n.map(k => -k) : n, u*width, v*height, tint(u,v));
      if (!x || !y) continue;
      const j = i-step-1;
      if (reverse) this.indices.push(j, i, j+1, j, i-1, i);
      else this.indices.push(j, j+1, i, j, i, i-1);
    }
    return start;
  }

  cap(points, center, outward, tint = 1) {
    for (let i = 0; i < points.length; ++i) this.face([center,points[i],points[(i+1)%points.length]], outward, tint);
  }

  finish() {
    const { positions, normals, uvs, indices, tones } = this;
    return { positions: Float32Array.from(positions), normals: Float32Array.from(normals),
      uvs: Float32Array.from(uvs), indices: Uint32Array.from(indices), tones: Float32Array.from(tones) };
  }
}

export const radial = u => [Math.cos(TAU*u),0,Math.sin(TAU*u)];

/** Rings may drift or deform. Preserve the same boundary for caps and side walls. */
export function lathe(mesh, rings, sides, { deform = p => p, tint, bottom = true, top = true } = {}) {
  const last = rings.length - 1;
  const point = (u,v) => {
    const [y, r] = rings[Math.round(v*last)];
    return deform([r*Math.cos(TAU*u),y,r*Math.sin(TAU*u)],u,v);
  };
  // A hollow lip turns back down the inside. Orient by the profile tangent on both walls.
  const outward = (u,v) => {
    const i = Math.round(v*last);
    const [y0,r0] = rings[Math.max(0,i-1)], [y1,r1] = rings[Math.min(last,i+1)];
    return [(y1-y0)*Math.cos(TAU*u),r0-r1,(y1-y0)*Math.sin(TAU*u)];
  };
  mesh.grid(sides,last,point,outward,tint,{ wrap:true, width:TAU*rings[0][1], height:rings[last][0]-rings[0][0] });
  for (const v of [0,1]) {
    if (v ? !top : !bottom) continue;
    const rim = Array.from({length:sides},(_,i) => point(i/sides,v));
    mesh.cap(rim, [0,1,2].map(k => rim.reduce((s,p) => s+p[k],0)/sides), [0,v ? 1 : -1,0]);
  }
}

/** Sweep a circular cross section along a planar path. */
export function tube(mesh, at, plane, radius, segments, sides = 5) {
  function offset(u,v) {
    const tangent = sub(at(Math.min(1,v+0.001)), at(Math.max(0,v-0.001)));
    const side = unit(cross(tangent,plane));
    return side.map((s,i) => s*Math.cos(u*TAU) + plane[i]*Math.sin(u*TAU));
  }
  mesh.grid(sides,segments,(u,v) => {
    const n = offset(u,v);
    return at(v).map((value,k) => value+n[k]*radius);
  },offset,undefined,{wrap:true});
}
