import {Color} from 'three/webgpu';
import {SKY_LOOK_COLORS,SKY_LOOK_NUMBERS} from '../../stylized/sky/SkyLook.js';

export function staticLightingComponents(editor) {
 const look=editor.skyLooks?.current;if(!look)throw new Error('No resolved static sky look.');
 const values=SKY_LOOK_NUMBERS.map(key=>look[key]);
 for(const key of SKY_LOOK_COLORS)new Color(look[key]).toArray(values,values.length);
 const sky=editor.stylizedSurface.skyView;
 for(const light of [sky?.directional,sky?.hemisphere])if(light){values.push(light.intensity);light.color.toArray(values,values.length);
  light.groundColor?.toArray(values,values.length);}
 values.push(editor.terrainView.scene.environmentIntensity);
 const fog=editor.terrainView.scene.fog;
 if(fog){values.push(fog.density??fog.near,fog.far??0);fog.color.toArray(values,values.length);}
 if(values.some(v=>!Number.isFinite(v)))throw new Error('Nonfinite static lighting component.');
 return values;
}
export function staticLightingChange(a,b) {
 if(!a||a.length!==b.length)return Infinity;
 return Math.max(0,...b.map((v,i)=>Math.abs(v-a[i])));
}

/**
 * One frame of the lighting settle: steady while every component stays within `epsilon`
 * of where the steady window began. Compared frame to frame instead, a slow ease (the
 * day-night look) moves less than epsilon per frame at a high frame rate and passed as
 * settled mid-transition: a 21 h shot then captured dusk light, 20 or 36 luma by chance
 * (2026-12-05).
 */
export function stepLightingSettle(state,current,epsilon=.001) {
 const drift=staticLightingChange(state.anchor,current);
 if(drift<epsilon)state.frames+=1;else{state.anchor=current;state.frames=0;}
 state.drift=drift;
 return state.frames;
}
