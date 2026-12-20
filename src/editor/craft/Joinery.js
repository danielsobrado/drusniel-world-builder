import { craft } from './settings.generated.js';
import { noise, TAU } from './finish.js';
import { member } from './Member.js';
import { lathe, radial, tube } from './Surface.js';

export function chest(part,{ seed, near }) {
  const box = part('wood','heartwood'), oak = part('wood','oak');
  const iron = part('plain','iron');
  member(box,[-0.41,0,-0.245],[0.41,0.352,0.245],0,{seed});
  for (const sign of [-1,1]) {
    const z = sign*0.25, count = near ? 4 : 2;
    for (let i=0; i<count; i++) {
      const y = 0.006+i*0.34/count;
      member(oak,[-0.42,y,z-0.012],[0.42,y+0.34/count-0.002,z+0.012],0,
        {seed:seed+i,bevel:0.004,wear:0.7});
    }
  }
  const ridge = v => 0.392 + 0.108*Math.sin(Math.PI*v);
  const lid = (u,v) => [(u-0.5)*0.87,ridge(v),0.55*(v-0.5)];
  oak.grid(1,8,lid,() => [0,1,0],(_,v) => 0.87+0.12*Math.sin(Math.PI*v));
  for (const side of [0,1]) {
    const sign = 2*side-1;
    box.grid(8,1,(u,v) => [sign*0.435,0.35+(ridge(u)-0.35)*v,0.55*(u-0.5)],() => [sign,0,0]);
    member(box,[-0.435,0.35,sign*0.267-0.008],[0.435,0.392,sign*0.267+0.008],0,{bevel:0.003});
    iron.grid(1,8,(u,v) => [sign*0.28+(u-0.5)*0.052,ridge(v)+0.004,0.55*(v-0.5)],() => [0,1,0]);
    for (const z of [-0.267,0.267]) {
      member(iron,[sign*0.28-0.026,0.015,z-0.01],[sign*0.28+0.026,0.396,z+0.01],1,{bevel:0.003});
    }
    for (const y of [0.07,0.322]) {
      const x = sign*0.28;
      member(iron,[x-0.011,y-0.011,0.276],[x+0.011,y+0.011,0.287],2,{bevel:0.005});
    }
  }
  member(part('plain','brass'),[-0.05,0.26,0.259],[0.05,0.394,0.283],1,{wear:1});
  tube(iron,t => [0.024*Math.sin(t*TAU),0.311+0.028*Math.cos(t*TAU),0.292],[0,0,1],0.009,10);
}

/** Shared stave profile, used at workshop scale and at room scale. */
export function cooperage(wood,metal,radius,height,count,seed) {
  const r = v => radius*(0.84+0.14*Math.sin(Math.PI*v));
  const split = 0.018/count;
  for (let i=0; i<count; i++) {
    const tone = 0.84+0.16*noise(seed,i);
    wood.grid(3,5,(u,v) => {
      const theta = TAU*(i/count+split+u*(1/count-2*split));
      const d = r(v)*(u === 0 || u === 1 ? 0.987 : 1);
      return [Math.cos(theta)*d,v*height,Math.sin(theta)*d];
    },u => radial((i+u)/count),(u,v) => tone*(u === 0 || u === 1 ? 0.68 : 1)*(0.86+0.14*v),
    {width:TAU*radius/count,height});
  }
  // The recessed shell closes the stave joints. Keep the bottom exactly on the support.
  lathe(wood,Array.from({ length:6 },(_,i) => [i*height*0.195, r(i/5)*0.966]),count*2,{ tint:() => 0.49 });
  for (const v of [0.105,0.33,0.67,0.895]) {
    const band = 0.026;
    lathe(metal,[-band,0,band].map(d => [(v+d)*height,r(v+d)+radius*(d ? 0.011 : 0.019)]),count*2,
      {bottom:false,top:false,tint:(u,t) => 0.82+0.14*t+0.04*Math.sin(u*TAU*count)});
  }
}

export function cask(part,{ seed }) {
  cooperage(part('wood','oak'),part('plain','iron'),0.293,0.78,12,seed);
}

export function firewood(part,{ seed, near }) {
  const wood = part('wood','bark'), ends = part('wood','sapwood');
  const sides = near ? 10 : 8;
  const r = 0.091;
  for (let row=0; row<3; row++) for (let i=0; i<3-row; i++) {
    const x = (2*i+row-2)*r;
    const radiusAt = (u,v) => r*(1-0.025*v+0.018*Math.sin(seed+TAU*u*3));
    const rest = row ? r : Math.max(...Array.from({ length:sides },(_,j) =>
      -radiusAt(j/sides,0)*Math.sin(TAU*j/sides)));
    const y = rest+Math.sqrt(3)*r*row;
    const length = 0.41+0.06*noise(seed,row,i);
    const split = noise(seed,row,i,'split') > 0.4;
    const rim = (u,v) => {
      const dx = Math.cos(TAU*u), dy = Math.sin(TAU*u);
      const radius = radiusAt(u,v);
      return [x+radius*dx,y+radius*(split && row===2 ? Math.min(0.52,dy) : dy),
        0.195-length*(1-v)-craft.wear.railSplit*Math.cos(3*TAU*u+seed)];
    };
    wood.grid(sides,1,rim,u => [Math.cos(TAU*u),Math.sin(TAU*u),0],
      u => 0.82+0.13*Math.sin(TAU*u*3+seed),{wrap:true,width:TAU*r,height:length});
    for (const v of [0,1]) {
      const points = Array.from({length:sides},(_,j) => rim(j/sides,v));
      const at = [x,y,0.195-length*(1-v)];
      ends.cap(points,at,[0,0,2*v-1],0.75+0.2*noise(seed,row,i,v));
    }
  }
}
