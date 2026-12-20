import { craft } from './settings.generated.js';
import { noise, tone } from './finish.js';

/** Reuse the two bridge material groups, water-line shading and metre UV projection. */
export function deckBoard(builder,bridge,along,half,base,top,extent,color,index) {
  if (!craft.groups.bridges || bridge.dry || index >= craft.limits.bridgeBoards) {
    builder.addBox(bridge,along,half,base,top,0,extent,color);
    return;
  }
  const key = [bridge.startX,bridge.startZ,index];
  const bow = craft.wear.twist*(noise(...key,'warp')-0.5);
  const cut = Math.min(half*0.2,craft.wear.bevel);
  const end = noise(...key,'end') > 0.5 ? 1 : -1;
  const stops = [-1,-0.58,-0.38,0.38,0.58,1];
  function point(u,v,edge = false) {
    const alongOffset = u*(half-(edge ? cut : 0));
    const wear = Math.abs(v) < 0.7 ? 0.002 : 0;
    const y = top + bow*v - wear - (edge ? 0 : cut);
    return builder.toWorld(bridge,along+alongOffset,y,extent*v);
  }
  const bottom = (u,v) => builder.toWorld(bridge,along+u*half,base,extent*v);
  builder.pushQuad(bottom(-1,-1),bottom(1,-1),bottom(1,1),bottom(-1,1),color);
  for (let i=1; i<stops.length; i++) {
    const a=stops[i-1], b=stops[i];
    const tread = i===2 || i===4;
    builder.pushQuad(point(-1,a,true),point(-1,b,true),point(1,b,true),point(1,a,true),
      tone(color,tread ? 1.09 : 0.99));
    for (const sign of [-1,1]) {
      const [v,w] = sign===1 ? [a,b] : [b,a];
      builder.pushQuad(bottom(sign,v),point(sign,v),point(sign,w),bottom(sign,w),color);
      builder.pushQuad(point(sign,v),point(sign,v,true),point(sign,w,true),point(sign,w),tone(color,1.05));
    }
  }
  for (const v of [-1,1]) {
    const a = -v, b = v;
    const tint = tone(color,v === end ? 0.78 : 0.89);
    builder.pushQuad(bottom(a,v),bottom(b,v),point(b,v),point(a,v),tint);
    builder.pushQuad(point(a,v),point(b,v),point(b,v,true),point(a,v,true),tint);
  }
}
