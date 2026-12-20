import { TAU, noise } from './finish.js';
import { member } from './Member.js';
import { lathe, tube } from './Surface.js';

export function anvil(part,{seed}) {
  const base = part('wood','bark'), iron = part('plain','iron'), steel = part('plain','steel');
  lathe(base,[[0,0.197],[0.31,0.178],[0.45,0.186]],12,{tint:u => 0.85+0.14*Math.cos(TAU*u*5)});
  lathe(iron,[[0.38,0.192],[0.408,0.193]],14,{bottom:false,top:false});
  member(iron,[-0.139,0.45,-0.096],[0.139,0.48,0.096],0);
  lathe(iron,[[0.478,0.096],[0.523,0.069],[0.571,0.063],[0.616,0.098]],10,
    {deform:([x,y,z]) => [x*1.35,y,z]});
  member(iron,[-0.138,0.607,-0.093],[0.22,0.684,0.093],0,{wear:0.6,seed});
  member(steel,[-0.138,0.68,-0.095],[0.224,0.7,0.095],0,{wear:1,bevel:0.005});
  const horn = (u,v) => [-0.132-0.161*v,0.645+0.036*v+(0.04-0.036*v)*Math.sin(TAU*u),
    (0.086-0.081*v)*Math.cos(TAU*u)];
  steel.grid(12,4,horn,u => [0,Math.sin(TAU*u),Math.cos(TAU*u)],undefined,{wrap:true});
  steel.cap(Array.from({length:12},(_,i) => horn(i/12,1)),[-0.293,0.681,0],[-1,0,0]);
}

export function candle(part,{seed}) {
  const wax = part('plain','wax');
  const p = TAU*noise(seed,'wax');
  lathe(wax,[[0,0.023],[0.072,0.021],[0.146,0.022],[0.165,0.023],[0.163,0.014],[0.156,0.008]],10,{
    deform:([x,y,z],u,v) => [x,y+0.005*Math.sin(p+TAU*3*u)*v,z],
    tint:(u,v) => 0.96+0.04*Math.cos(p+TAU*u)*v,
  });
  for (const a of [p,p+2.6]) {
    const c = Math.cos(a), s = Math.sin(a);
    tube(wax,t => [0.021*c,0.158-t*(0.037+0.04*noise(a)),0.021*s],[-s,0,c],0.003,2);
  }
  lathe(part('plain','iron'),[[0.154,0.002],[0.18,0.0016]],5,{bottom:false});
}

export function chain(part,{ links }) {
  const iron = part('plain','iron');
  if (!Number.isInteger(links) || links < 1 || links > 11) throw new RangeError('Invalid suspension length');
  const step = 1/links;
  for (let i=0; i<links; ++i) {
    const alongX = i%2 === 0;
    tube(iron,t => {
      const lateral = 0.024*Math.sin(t*TAU);
      return [alongX ? lateral : 0, (i+0.5)*step+0.62*step*Math.cos(t*TAU), alongX ? 0 : lateral];
    },alongX ? [0,0,1] : [1,0,0],0.006,8,4);
  }
}
