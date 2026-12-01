const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HISTOGRAM_BINS = 256;
const SRGB_LINEAR = Array.from({length:256}, (_,i)=>{
  const value=i/255;
  return value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4;
});

export function resolveImageRegions(source, width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<2 || height<2 ||
      source?.schemaVersion!==1 || !Array.isArray(source.regions) ||
      !source.regions.length || source.regions.length>32) throw new Error('Invalid image region configuration.');
  const ids=new Set();
  return source.regions.map(region=>{
    const {id,x,y,width:w,height:h}=region??{};
    if (typeof id!=='string' || !ID.test(id) || ids.has(id) ||
        ![x,y,w,h].every(Number.isFinite) || x<0 || y<0 || w<=0 || h<=0 || x+w>1 || y+h>1) {
      throw new Error('Invalid or duplicate image region: '+id);
    }
    ids.add(id);
    const left=Math.floor(x*width),top=Math.floor(y*height);
    const right=Math.ceil((x+w)*width),bottom=Math.ceil((y+h)*height);
    if (right-left<2 || bottom-top<2) throw new Error('Image region is too small: '+id);
    return {id,left,top,right,bottom};
  });
}

function quantile(histogram,count,fraction) {
  const rank=Math.max(1,Math.ceil(count*fraction));
  let sum=0;
  for(let i=0;i<histogram.length;i++){
    sum+=histogram[i];
    if(sum>=rank)return i/(histogram.length-1);
  }
  return 1;
}

export function measureImageRegion(data,width,height,region) {
  const {left,top,right,bottom}=region;
  if(data.length!==width*height*3 || ![left,top,right,bottom].every(Number.isInteger) ||
      left<0 || top<0 || right>width || bottom>height || right-left<2 || bottom-top<2) {
    throw new Error('Invalid RGB image region.');
  }
  const histogram=new Uint32Array(HISTOGRAM_BINS);
  let sum=0,saturation=0,chroma=0,shadowClip=0,highlightClip=0,topSum=0,bottomSum=0;
  let topCount=0,bottomCount=0;
  const split=top+Math.floor((bottom-top)/2);
  for(let y=top;y<bottom;y++){
    for(let x=left;x<right;x++){
      const i=(y*width+x)*3,r=data[i],g=data[i+1],b=data[i+2];
      const max=Math.max(r,g,b),min=Math.min(r,g,b);
      const luminance=0.2126*SRGB_LINEAR[r]+0.7152*SRGB_LINEAR[g]+0.0722*SRGB_LINEAR[b];
      histogram[Math.round(luminance*(HISTOGRAM_BINS-1))]++;
      sum+=luminance;
      saturation+=max?(max-min)/max:0;
      chroma+=(max-min)/255;
      shadowClip+=Number(max<=3);
      highlightClip+=Number(max>=252);
      if(y<split){topSum+=luminance;topCount++;}
      else{bottomSum+=luminance;bottomCount++;}
    }
  }
  const count=(right-left)*(bottom-top);
  return {pixels:count,meanLinearDisplayLuminance:sum/count,
    luminanceP10:quantile(histogram,count,0.1),luminanceP50:quantile(histogram,count,0.5),
    luminanceP90:quantile(histogram,count,0.9),meanSrgbSaturation:saturation/count,meanSrgbChroma:chroma/count,
    shadowClipFraction:shadowClip/count,highlightClipFraction:highlightClip/count,
    topMean:topSum/topCount,bottomMean:bottomSum/bottomCount,
    topMinusBottomLuminance:topSum/topCount-bottomSum/bottomCount};
}

export function summarizeRegionMeasurements(shots,regions) {
  if(shots[0]?.id!=='baseline' || shots.at(-1)?.id!=='restored')throw new Error('Missing baseline or restoration.');
  const baseline=shots[0],repeats=shots.filter(shot=>shot.id.startsWith('baseline-repeat-'));
  if(!repeats.length)throw new Error('Missing repeatability measurements.');
  return regions.map(({id})=>{
    const initial=baseline.metrics[id];
    const keys=Object.keys(initial).filter(key=>key!=='pixels');
    const noise=Object.fromEntries(keys.map(key=>[key,Math.max(...repeats.map(shot=>Math.abs(shot.metrics[id][key]-initial[key])))]));
    return {id,baseline:initial,aaMaxAbsoluteDelta:noise,
      shots:shots.slice(1).map(shot=>({id:shot.id,metrics:shot.metrics[id],
        delta:Object.fromEntries(keys.map(key=>[key,shot.metrics[id][key]-initial[key]]))}))};
  });
}
