import * as THREE from 'three/webgpu';
import { normalizeGeometry, transformGeometry, applyWorkshopProjectedUv } from './ProceduralWorkshopGeometry.js';
import { Surface, tube } from '../craft/Surface.js';
import { member } from '../craft/Member.js';
import { cooperage } from '../craft/Joinery.js';
import { anvil } from '../craft/Hardware.js';
import { drape } from '../craft/Fabric.js';
import { craft } from '../craft/settings.generated.js';
import { fine, seedOf, TAU } from '../craft/finish.js';

export const detailedProp = kit => craft.groups.street && Boolean(kit.recipe) && fine(kit.recipe);

function geometry(surface, transform, projected = true) {
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(surface.positions,3));
  mesh.setAttribute('normal',new THREE.Float32BufferAttribute(surface.normals,3));
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(surface.uvs,2));
  mesh.setIndex(surface.indices);
  const local = transformGeometry(normalizeGeometry(mesh),transform);
  return projected ? applyWorkshopProjectedUv(local) : local;
}

export function addCooperage(kit, x, y, z, radius, height, lying, yaw) {
  const wood = new Surface(), metal = new Surface();
  cooperage(wood,metal,radius,height,14,seedOf(kit.recipe.seed,x,z));
  const transform = { rotation:[0,yaw,lying ? Math.PI/2 : 0] };
  const pair = [geometry(wood,transform,false),geometry(metal,transform,false)];
  const bounds = new THREE.Box3();
  for (const mesh of pair) {
    mesh.computeBoundingBox();
    bounds.union(mesh.boundingBox);
  }
  const center = bounds.getCenter(new THREE.Vector3());
  for (const [i,mesh] of pair.entries()) {
    mesh.translate(x-center.x,y-bounds.min.y,z-center.z);
    kit.add(i ? 'metal' : 'wood',mesh);
  }
}

export function addForgeAnvil(kit, position, yaw) {
  const wood = new Surface(), iron = new Surface();
  anvil(slot => slot === 'wood' ? wood : iron,{seed:kit.recipe.seed});
  const transform = {position,rotation:[0,yaw+Math.PI/2,0],scale:[1.2,0.82/0.7,1.15]};
  kit.add('wood',geometry(wood,transform));
  kit.add('metal',geometry(iron,transform));
}

/** Narrow cloth valance on the stall header, with a cord at each tied corner. */
export function addValance(kit, width, eave, z) {
  const cloth = new Surface(), ties = new Surface();
  const { columns, rows } = craft.fabric;
  const span = width-0.18, grid = drape(span,0.235,kit.recipe.seed,true);
  const at = (u,v) => {
    const [x,y,d] = grid(u,v);
    return [x-span/2,eave-0.055-y-0.043*Math.sin(Math.PI*u)*v-0.016*v**6*Math.cos(4*TAU*u),z+0.064+d];
  };
  for (const sign of [-1,1]) cloth.grid(columns,rows,at,() => [0,0,sign]);
  for (const u of [0,1]) {
    const [x,y,d] = at(u,0);
    tube(ties,t => [x,y-0.12*t,d+0.01*Math.sin(t*Math.PI)],[1,0,0],0.008,4);
  }
  kit.add('recess',geometry(cloth,{},false));
  kit.add('wood',geometry(ties,{}));
}

export function crossRail(x0,x1,y,sag,seed) {
  const beam = new Surface();
  const length = Math.hypot(x1-x0,2*sag);
  member(beam,[-length/2,-0.04,-0.05],[length/2,0.04,0.05],0,
    { seed, warp:craft.wear.twist*3, bevel:craft.wear.railSplit });
  return geometry(beam,{ position:[(x0+x1)/2,y,0.08], rotation:[0,0,Math.atan2(-2*sag,x1-x0)] });
}

export function addFasteners(kit, positions, axis, size = 0.012) {
  if (!positions.length) return;
  const pins = new Surface();
  for (const point of positions) {
    member(pins,point.map(n => n-size),point.map(n => n+size),axis,{bevel:size*0.52});
  }
  kit.add('metal',geometry(pins,{}));
}
