import test from 'node:test';
import assert from 'node:assert/strict';
import { measureImageRegion, resolveImageRegions, summarizeRegionMeasurements } from '../scripts/lib/vegetation-lab-region-metrics.mjs';

const config={schemaVersion:1,regions:[{id:'crown',x:0,y:0,width:1,height:1}]};
const [region]=resolveImageRegions(config,2,2);

test('measure known black and white pixels and vertical display gradient',()=>{
  const pixels=Buffer.from([255,255,255,255,255,255,0,0,0,0,0,0]);
  const result=measureImageRegion(pixels,2,2,region);
  assert.equal(result.meanLinearDisplayLuminance,0.5);
  assert.equal(result.meanSrgbSaturation,0);
  assert.equal(result.shadowClipFraction,0.5);
  assert.equal(result.highlightClipFraction,0.5);
  assert.equal(result.topMinusBottomLuminance,1);
  assert.equal(result.luminanceP10,0);
  assert.equal(result.luminanceP90,1);
});

test('measure saturated color and reject invalid region boundaries',()=>{
  const result=measureImageRegion(Buffer.from(Array(4).fill([255,0,0]).flat()),2,2,region);
  assert.ok(Math.abs(result.meanLinearDisplayLuminance-0.2126)<1e-12);
  assert.equal(result.meanSrgbSaturation,1);
  assert.equal(result.meanSrgbChroma,1);
  assert.throws(()=>resolveImageRegions({...config,regions:[{...config.regions[0],x:0.2}]},2,2));
  assert.throws(()=>resolveImageRegions({...config,regions:[config.regions[0],config.regions[0]]},2,2));
  assert.throws(()=>measureImageRegion(Buffer.alloc(6),2,2,region));
});

test('region summary reports A/A noise and restoration without ranking aesthetics',()=>{
  const shot=(id,value)=>({id,metrics:{crown:{pixels:4,meanLinearDisplayLuminance:value}}});
  const [summary]=summarizeRegionMeasurements([shot('baseline',0.5),shot('baseline-repeat-1',0.625),
    shot('variant',0.75),shot('restored',0.5)],[region]);
  assert.equal(summary.aaMaxAbsoluteDelta.meanLinearDisplayLuminance,0.125);
  assert.equal(summary.shots[1].delta.meanLinearDisplayLuminance,0.25);
  assert.equal(summary.shots[2].delta.meanLinearDisplayLuminance,0);
});
