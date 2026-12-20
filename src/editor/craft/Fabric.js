import { craft } from './settings.generated.js';
import { noise, TAU } from './finish.js';

const spec = craft.fabric;

/** Static distance-constraint relaxation with a pinned heading and optional side fixings. */
export function drape(width, height, seed, sidePins = false) {
  const { columns, rows, gravity, depth, folds, iterations } = spec;
  const stride = columns+1, dx = width/columns, dy = height/rows;
  const phase = noise(seed, 'fold')*TAU;
  const points = [], links = [], pinned = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x <= columns; x++) {
    const i = points.length, u = x/columns, v = y/rows;
    const wave = Math.sin(phase + u*TAU*folds + v*0.7);
    points.push([u*width, v*height, depth*(1 + wave*(0.6+0.4*v))]);
    pinned.push(y === 0 || (sidePins && (x === 0 || x === columns)));
    if (x) links.push([i-1,i,dx*1.025]);
    if (y) links.push([i-stride,i,dy]);
    if (x && y) links.push([i-stride-1,i,Math.hypot(dx,dy)]);
  }
  for (let pass = 0; pass < iterations; ++pass) {
    points.forEach((p,i) => { if (!pinned[i]) p[1] += gravity; });
    for (const [a,b,length] of links) {
      const weights = Number(!pinned[a])+Number(!pinned[b]);
      if (!weights) continue;
      const d = points[b].map((p,k) => p-points[a][k]);
      const correction = (1-length/Math.max(1e-8, Math.hypot(...d)))/weights;
      for (let k=0; k<3; ++k) {
        if (!pinned[a]) points[a][k] += d[k]*correction;
        if (!pinned[b]) points[b][k] -= d[k]*correction;
      }
    }
  }
  return (u,v) => points[Math.round(v*rows)*stride+Math.round(u*columns)];
}
