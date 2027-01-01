import { craft } from './settings.generated.js';
import { noise, TAU } from './finish.js';
import { member } from './Member.js';
import { lathe } from './Surface.js';
import { drape } from './Fabric.js';

const spec = craft.fabric;
const up = () => [0,1,0];
// Metres a rug's pile and a banner's embroidery stand over the cloth: enough to tell apart across a room or a street.
const NAP = 0.005, STITCH = 0.003;

export function rug(part, { seed, fur }) {
  const shape = (u,v) => {
    const x = 2*u-1, z = 2*v-1;
    const wave = Math.sin(TAU*(v*2+seed*0.19));
    const edge = Math.max(Math.abs(x),Math.abs(z));
    const radius = fur ? 0.69 + 0.19*Math.sin(3*Math.PI*v)**2 + 0.065*wave : 1;
    const fringe = fur ? 0.03*Math.sin(TAU*(u*5+seed)) : 0.004*wave;
    return [x*radius/2, 0.011 + spec.curl*edge**8*(0.6+0.4*wave), z*(0.48+fringe)];
  };
  const border = (u,v) => Math.min(u,v,1-u,1-v);
  part('cloth',fur ? 'fur' : 'ochre').grid(spec.columns,spec.rows,shape,up,(u,v) =>
    (border(u,v) < 0.08 ? 0.68 : 1) - 0.11*Math.sin(Math.PI*u)**6);
  if (!fur) {
    const panel = (u,v) => {
      const [x,y,z] = shape(u,v);
      return [x,y+NAP,z];
    };
    // Use the same grid at the border so the weave follows the worn nap.
    part('cloth','dye').grid(spec.columns-2,spec.rows-2,(u,v) =>
      panel((1+u*(spec.columns-2))/spec.columns,(1+v*(spec.rows-2))/spec.rows),
    up,(u,v) => (Math.abs(u-0.5)+Math.abs(v-0.5) <= 0.35 ? 1.28 : 0.91));
  }
}

export function banner(part,{ seed }) {
  const cloth = drape(0.72,1.02,seed);
  member(part('wood','heartwood'),[-0.42,1.02,0.004],[0.42,1.08,0.049],0,{seed});
  function at(u,v) {
    const [x,y,z] = cloth(u,v);
    const hem = (1-Math.abs(2*u-1))*0.16 - spec.cut*noise(seed,u);
    return [x-0.36,1.045-y-v**5*hem,0.026+z];
  }
  const front = () => [0,0,1];
  part('cloth','dye').grid(spec.columns,spec.rows,at,front,(u,v) =>
    1-0.19*v**5+0.1*Math.cos(u*TAU*spec.folds));
  const trim = part('cloth','ochre');
  // Embroidery follows the same triangulation as the hanging fabric.
  for (let j=0; j<spec.rows; j++) for (let i=0; i<spec.columns; i++) {
    if (j !== spec.rows-1 && Math.abs(i+0.5-spec.columns/2)+Math.abs(j+0.5-spec.rows/2) > 2) continue;
    const patch = [[i,j],[i+1,j],[i+1,j+1],[i,j+1]].map(([x,y]) => {
      const p = at(x/spec.columns,y/spec.rows);
      p[2] += STITCH;
      return p;
    });
    trim.face(patch,front());
  }
}

function cushion(mesh, x, z, width, length, bottom, height, seed) {
  const edge = (u,v) => Math.max(Math.abs(2*u-1),Math.abs(2*v-1));
  const top = (u,v) => {
    const seam = edge(u,v)**4;
    const sag = Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
    return [x+width*(u-0.5),bottom+height*(1-0.34*seam)-spec.squash*sag,z+length*(v-0.5)];
  };
  mesh.grid(8,6,top,up,(u,v) => 0.96 + 0.04*noise(seed,u,v));
  for (const i of [0,1]) for (const axis of [0,2]) {
    const normal = [0,0,0];
    normal[axis] = i*2-1;
    mesh.grid(axis === 0 ? 6 : 8,2,(u,v) => {
      const p = axis === 0 ? top(i,u) : top(u,i);
      p[1] = bottom+(p[1]-bottom)*v;
      p[axis] += Math.sin(Math.PI*v)*normal[axis]*0.009;
      return p;
    },() => normal,(_,v) => 0.8+0.2*v);
  }
  return top;
}

export function bed(part,{ seed, near }) {
  const frame = part('wood','heartwood'), boards = part('wood','oak');
  for (const x of [0,0.92]) {
    member(frame,[x,0.2,0.06],[x+0.08,0.36,1.94],2,{ seed,wear:0.6 });
    for (const z of [0,1.92]) member(frame,[x,0,z],[x+0.08,z ? 0.55 : 0.95,z+0.08],1,{ seed, taper:0.08 });
  }
  for (const z of [0.02,1.94]) {
    const count = near ? 4 : 1;
    for (let i=0; i<count; i++) {
      const x = 0.075+0.85*i/count;
      member(boards,[x,0.19,z],[x+0.85/count-0.002,z>1 ? 0.5 : 0.89,z+0.04],1,{ seed:i+seed });
    }
  }
  member(boards,[0.07,0.31,0.065],[0.93,0.36,1.935],2);
  const linen = part('cloth','linen');
  const top = cushion(linen,0.5,1,0.86,1.84,0.36,0.14,seed);
  cushion(linen,0.5,0.28,0.69,0.31,0.455,0.139,seed);
  const blanket = part('cloth','fur');
  const cover = (u,v) => {
    const p = top(u,0.29+0.695*v);
    p[1] += 0.016 + 0.007*Math.cos((u*3+v*0.4+seed)*TAU)+0.021*(1-v)**8;
    return p;
  };
  blanket.grid(12,6,cover,up,(u,v) => v<0.18 ? 1.17 : 1-0.16*u);
  for (const edge of [0,1]) {
    const sign = 2*edge-1;
    blanket.grid(6,3,(u,v) => {
      const [x,y,z] = cover(edge,u);
      return [x+sign*0.064*Math.min(1,3*v), y-0.115*v*v*(1+0.12*Math.sin(TAU*u)), z];
    },() => [sign,0.4,0]);
  }
}

export function sack(part,{ seed }) {
  const cloth = part('cloth','linen');
  const deform = ([x,y,z],u,v) => {
    const pressure = 1+0.055*Math.cos(TAU*(u*5+v+seed/3))*(0.4+v);
    return [x*pressure+0.015*v, y, z*pressure*0.86];
  };
  lathe(cloth,[[0,0.165],[0.045,0.223],[0.2,0.26],[0.36,0.23],[0.48,0.125],[0.51,0.062],[0.59,0.097]],14,
    { deform, tint:(u,v) => 0.78+0.16*v+0.06*Math.sin(u*TAU*5) });
  lathe(part('cloth','ochre'),[[0.499,0.091],[0.51,0.073],[0.521,0.077]],14,{
    deform:([x,y,z]) => [x+0.012,y,z*0.86], bottom:false, top:false,
  });
}
