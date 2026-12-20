import { craft } from './settings.generated.js';
import { noise } from './finish.js';

/** A board, stone or forging swept along its long axis. End planes stay fixed at the joints. */
export function member(mesh, low, high, axis, { bevel = craft.wear.bevel, seed = 0, warp = 0, taper = 0, wear = 0 } = {}) {
  const a = (axis+1)%3, b = (axis+2)%3;
  const size = high.map((v,i) => v-low[i]);
  if (size.some(d => !(d > 0))) throw new RangeError('Invalid member extent');
  const w = size[a]/2, h = size[b]/2, c = Math.min(bevel, w*0.65, h*0.65);
  const corners = c > 0 ? [[-w+c,-h],[w-c,-h],[w,-h+c],[w,h-c],[w-c,h],[-w+c,h],[-w,h-c],[-w,-h+c]]
    : [[-w,-h],[w,-h],[w,h],[-w,h]];
  const center = low.map((v,i) => v+size[i]/2);
  const ring = t => corners.map(([u,v]) => {
    const p = center.slice();
    p[axis] = low[axis]+size[axis]*t;
    p[a] += u*(1-t*taper);
    p[b] += v*(1-t*taper) + 4*t*(1-t)*warp*(noise(seed,'bow')-0.5);
    return p;
  });
  const dir = [0,0,0];
  dir[axis] = 1;
  let previous = ring(0);
  mesh.cap(previous, low.map((v,i) => i === axis ? v : center[i]), dir.map(k => -k), 0.83);
  for (const t of warp ? [0.5,1] : [1]) {
    const next = ring(t);
    for (let i = 0; i < corners.length; i++) {
      const j = (i+1)%corners.length;
      const n = [0,0,0];
      n[a] = corners[i][0]+corners[j][0];
      n[b] = corners[i][1]+corners[j][1];
      mesh.face([previous[i],previous[j],next[j],next[i]],n,
        0.95 + 0.08*noise(seed,i) + (c && i%2 ? wear*0.16 : 0));
    }
    previous = next;
  }
  mesh.cap(previous, high.map((v,i) => i === axis ? v : center[i]),dir,0.94);
}
