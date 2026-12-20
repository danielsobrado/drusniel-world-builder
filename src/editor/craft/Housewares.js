import { lathe, tube } from './Surface.js';
import { member } from './Member.js';
import { noise, TAU } from './finish.js';

export function bucket(part,{seed}) {
  const metal = part('plain','iron');
  lathe(part('wood','oak'),[[0,0.12],[0.31,0.145],[0.32,0.14],[0.32,0.13],[0.023,0.107]],24,
    {tint:u => 0.77+0.22*noise(seed,Math.floor((u%1)*12))});
  for (const [y,r] of [[0.03,0.126],[0.268,0.145]]) {
    lathe(metal,[[y,r],[y+0.024,r+0.002]],24,{bottom:false,top:false});
  }
  tube(metal,t => [0.145*Math.cos(t*Math.PI),0.28+0.14*Math.sin(t*Math.PI),0],[0,0,1],0.007,12);
}

export function basket(part,{seed}) {
  const body = part('cloth','ochre');
  const radius = t => 0.159+0.056*Math.sin(2.2*t);
  const rings = Array.from({length:9},(_,i) => [0.024*i,radius(i/8)]);
  rings.push([0.2,0.2],[0.2,0.189],[0.095,0.184],[0.018,0.151]);
  lathe(body,rings,32,{
    deform:([x,y,z],u,v) => {
      const weave = 1+0.015*Math.sin(u*TAU*8+seed)*Math.cos(12*Math.PI*v);
      return [x*weave,y,z*weave*0.92];
    },
    tint:(u,v) => 0.89+0.11*Math.cos(12*Math.PI*v)*Math.sin(u*TAU*8+seed),
  });
  tube(body,t => [0.196*Math.cos(t*Math.PI),0.18+0.14*Math.sin(t*Math.PI),0],[0,0,1],0.011,12);
}

export function tableware(part,{seed}) {
  const ware = part('wood','sapwood');
  lathe(ware,[[0,0.085],[0.015,0.132],[0.025,0.134],[0.028,0.125],[0.014,0.081]],20,
    {tint:u => 0.91+0.08*Math.sin(u*TAU*3+seed)});
  lathe(part('wood','heartwood'),[[0.014,0.041],[0.038,0.067],[0.078,0.077],[0.078,0.068],[0.024,0.038]],16);
  lathe(part('plain','steel'),[[0,0.038],[0.012,0.038],[0.02,0.013],[0.06,0.01],[0.078,0.046],
    [0.144,0.049],[0.144,0.043],[0.082,0.04],[0.072,0.019]],14,
  {deform:([x,y,z]) => [x+0.24,y,z+0.08]});
}

export function stool(part,{seed}) {
  lathe(part('wood','oak'),[[0.396,0.176],[0.403,0.19],[0.447,0.19],[0.46,0.179]],16);
  const frame = part('wood','heartwood');
  for (const x of [-0.102,0.102]) for (const z of [-0.094,0.094]) {
    member(frame,[x-0.027,0,z-0.027],[x+0.027,0.4,z+0.027],1,{seed,taper:0.14});
  }
  for (const z of [-0.094,0.094]) member(frame,[-0.1,0.138,z-0.015],[0.1,0.17,z+0.015],0);
  member(frame,[-0.016,0.14,-0.09],[0.016,0.168,0.09],2);
}

export function crate(part,{seed}) {
  const wood = part('wood','oak'), rails = part('wood','heartwood');
  member(rails,[-0.28,0,-0.28],[0.28,0.53,0.28],0);
  for (let i=0; i<4; i++) {
    const start = -0.3+i*0.15;
    member(wood,[start,0.524,-0.298],[start+0.148,0.55,0.298],2,{seed:i+seed});
    for (const side of [-1,1]) {
      const face = side*0.286;
      member(wood,[start,0,face-0.014],[start+0.148,0.525,face+0.014],1,{seed:i+seed});
      member(wood,[face-0.014,0,start*0.9],[face+0.014,0.525,(start+0.148)*0.9],1,{seed:i+seed});
    }
  }
  for (const z of [-0.305,0.305]) for (const y of [0.045,0.428]) {
    member(rails,[-0.31,y,z-0.012],[0.31,y+0.076,z+0.012],0,{seed,wear:0.8});
  }
}

/** Backed pew, normalized along the seat for the room's authored length. */
export function bench(part,{seed}) {
  const oak = part('wood','oak'), end = part('wood','heartwood');
  member(oak,[-0.5,0.4,-0.16],[0.5,0.46,0.16],0,{seed,wear:1});
  for (const x of [-0.403,0.403]) {
    member(end,[x-0.03,0,-0.139],[x+0.03,0.4,0.14],1,{seed,taper:0.15});
    member(end,[x-0.025,0.46,0.126],[x+0.025,0.9,0.169],1,{seed});
  }
  for (const y of [0.53,0.72]) member(oak,[-0.5,y,0.093],[0.5,y+0.156,0.132],0,{seed,wear:0.6});
}
