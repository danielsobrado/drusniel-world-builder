import * as THREE from 'three/webgpu';
import { float, uv, vec2, vec4 } from 'three/tsl';
import { meadowGrowthNodes } from '/src/editor/stylized/meadow/meadowGrowthNodes.js';
import { MEADOW_STAND_MAX_HEIGHT } from '/src/editor/stylized/meadow/meadowStandNodes.js';
import { MEADOW_CARD_STATURE, MEADOW_CARD_HEIGHT_CONTRAST, MEADOW_SHORT_FLOOR } from '/src/editor/stylized/meadow/meadowTuftField.js';
import { createMeadowUniforms } from '/src/editor/stylized/meadow/meadowUniforms.js';

/** Numerical readback of the production node recipe at 10000 canonical points. */
export async function measureMeadowGrowth(renderer,settings) {
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,2);
  camera.position.z=1;
  const uniforms=createMeadowUniforms(settings),material=new THREE.MeshBasicNodeMaterial({toneMapped:false});
  const geometry=new THREE.PlaneGeometry(2,2),quad=new THREE.Mesh(geometry,material);scene.add(quad);
  // 128 Float32 RGBA pixels occupy whole 256-byte WebGPU rows.
  const target=new THREE.RenderTarget(128,80,{type:THREE.FloatType,format:THREE.RGBAFormat,depthBuffer:false});
  target.texture.colorSpace=THREE.LinearSRGBColorSpace;
  const checks=[];
  try {
    for(let id=0;id<13;id++) {
      const profile=settings.growth.profiles[settings.growth.table[id]],instance={
        shape:float(settings.growth.shapes[id]),rank:uv().x.mul(10000).floor(),
        growth:float(settings.growth.table[id]),canonical:uv().mul(256).add(vec2(-8000000,4000000)),
      };
      const near=meadowGrowthNodes(uniforms,instance),far=meadowGrowthNodes(uniforms,instance,true);
      // Cancel shared ground, gap and weather responses before comparing card and stem height.
      const low=profile.shortHeight*MEADOW_SHORT_FLOOR,span=profile.tallHeight-low;
      const stem=near.share.mul(span).add(low).mul(near.stand);
      const cardShare=near.share.sub(.5).mul(MEADOW_CARD_HEIGHT_CONTRAST).add(.5);
      const card=cardShare.mul(span).add(low).mul(MEADOW_CARD_STATURE);
      const error=far.height.mul(stem).sub(near.height.mul(card)).abs();
      material.fragmentNode=vec4(near.height,error,near.width,near.density);
      material.needsUpdate=true;renderer.setRenderTarget(target);
      await renderer.render(scene,camera);
      const pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,128,80);
      let minimum=Infinity,maximum=-Infinity,ratioError=0,widthError=0,densityError=0,invalid=0;
      for(let i=0;i<10000;i++) {
        const h=pixels[i*4],residual=pixels[i*4+1],w=pixels[i*4+2],d=pixels[i*4+3];
        if(!Number.isFinite(h+residual+w+d))invalid++;
        minimum=Math.min(minimum,h);maximum=Math.max(maximum,h);
        ratioError=Math.max(ratioError,residual);
        widthError=Math.max(widthError,profile.width*.5-w,w-profile.width);
        densityError=Math.max(densityError,Math.abs(d-profile.density));
      }
      checks.push({id:`biome-${id}-growth-nodes`,samples:10000,minimum,maximum,ratioError,widthError,densityError,invalid,
        passed:invalid===0 && minimum>=0 && (profile.tallHeight===0 || maximum>0)
          && maximum<=profile.tallHeight*MEADOW_STAND_MAX_HEIGHT+1e-6
          && ratioError<1e-6 && widthError<1e-6 && densityError<1e-6});
    }
  }finally{renderer.setRenderTarget(null);target.dispose();geometry.dispose();material.dispose();}
  return checks;
}
