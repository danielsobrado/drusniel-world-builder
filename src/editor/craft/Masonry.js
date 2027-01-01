import { craft } from './settings.generated.js';
import { noise, patina, tone } from './finish.js';

const { limits, wear } = craft;

/** Bonded facing, clipped to a host face. Mortar remains visible through the gaps. */
export function courses(width, height, finish, face, emit) {
  const rows = Math.min(limits.wallCourses,Math.max(1,Math.round(height/wear.course)));
  const count = Math.min(limits.wallBlocks,Math.max(1,Math.round(width/wear.block)));
  const pitch = width/count;
  for (let j=0; j<rows; j++) {
    const y = height*j/rows, h = height/rows;
    let left = 0;
    for (let i=0; i<count+(j%2); i++) {
      const sample = key => noise(finish.id,face,j,i,key);
      const right = i === count+(j%2)-1 ? width : pitch*(i+1-0.5*(j%2)+0.23*(sample('split')-0.5));
      const gap = Math.min(wear.joint, (right-left)*0.12, h*0.12);
      const cut = Math.min(h*0.15,(right-left)*0.12,wear.nose*(0.5+sample('chip')*finish.age));
      // No corner is worn like the next, and one in eight has lost a piece.
      const cuts = [0,1,2,3].map(k => cut*(sample(`lost${k}`) < 0.13 ? 2.6 : 0.5+sample(`worn${k}`)));
      emit({ left:left+gap/2, right:right-gap/2, bottom:y+gap/2, top:y+h-gap/2,
        cuts, relief:gap*(0.55+0.45*sample('relief')), grain:2*sample('grain')-1, foot:1-y/height });
      left = right;
    }
  }
}

/** Local vertices run along each face with the outside on their right. `faces`: which sides are cut (+z, -x, -z, +x). */
export function plinthSkin(corner, quad, bounds, finish, stone, faces = [0, 1, 2, 3]) {
  const [x0,x1,z0,z1,base,top] = bounds;
  const points = [[x1,z1],[x0,z1],[x0,z0],[x1,z0]];
  for (const face of faces) {
    const [x,z] = points[face], [nx,nz] = points[(face+1)%4];
    const width = Math.hypot(nx-x,nz-z);
    const dx = (nx-x)/width, dz = (nz-z)/width;
    const at = (u,v,d) => corner(x+dx*u+dz*d,base+v,z+dz*u-dx*d);
    courses(width,top-base,finish,face,({left,right,bottom,top:upper,cuts:[a,b,c,d],relief,grain,foot}) => {
      const outer = [at(left,bottom,0),at(right,bottom,0),at(right,upper,0),at(left,upper,0)];
      if (outer.every(v => v.fh === 0)) return;
      const inner = [at(left+a,bottom+a*0.8,relief),at(right-b,bottom+b*0.8,relief),
        at(right-c,upper-c*0.8,relief),at(left+d,upper-d*0.8,relief)];
      const color = patina(stone,finish,{grain,foot});
      quad(inner,tone(color,0.93),color);
      for (let i=0; i<4; i++) {
        const j=(i+1)%4;
        quad([outer[i],outer[j],inner[j],inner[i]],tone(color,0.76),tone(color,0.95));
      }
    });
  }
}

/** Keep the collision height and tread extents exact at the bearing surface. */
export function wornCap(corner, quad, bounds, finish, color, step) {
  const [x0,x1,z0,z1,y] = bounds;
  const e = Math.min(wear.nose,(x1-x0)*0.09,(z1-z0)*0.09);
  const corners = (inset,h) => [[x0+inset,z0+inset],[x1-inset,z0+inset],[x1-inset,z1-inset],[x0+inset,z1-inset]]
    .map(([x,z]) => corner(x,h,z));
  const bottom = corners(0,y-e), rim = corners(e,y);
  for (let i=0; i<4; i++) {
    const j = (i+1)%4;
    quad([bottom[i],bottom[j],rim[j],rim[i]],tone(color,0.76),color);
  }
  if (!step) return quad(rim,color,color);
  const alongX = x1-x0 >= z1-z0;
  const at = (u,v) => corner(x0+e+(x1-x0-2*e)*(alongX ? u : v),y,z0+e+(z1-z0-2*e)*(alongX ? v : u));
  const stops = [0,0.23,0.41,0.66,0.85,1];
  for (let i=1; i<stops.length; i++) {
    const u = stops[i-1], v = stops[i];
    const patch = [at(u,0),at(v,0),at(v,1),at(u,1)];
    const tint = patina(color,finish,{contact:Math.sin(Math.PI*(u+v)/2)**2,grain:noise(finish.id,i)-0.65});
    quad(alongX ? patch : patch.reverse(),tint,tint);
  }
  return undefined;
}
