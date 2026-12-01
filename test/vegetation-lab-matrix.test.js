import test from 'node:test';
import assert from 'node:assert/strict';
import { expandVegetationMatrix, summarizeVegetationRun } from '../scripts/lib/vegetation-lab-matrix.mjs';

test('matrix expands fixed site/hour pairs and rejects duplicates and invalid hours',()=>{
  const resolver=(_,site)=>({label:site,expectedBiome:9});
  const input={schemaVersion:1,cases:[{id:'taiga',site:'B05/C01',hours:[8,18.5]}]};
  assert.deepEqual(expandVegetationMatrix(input,{},resolver).map(x=>x.id),['taiga-h8','taiga-h18_5']);
  assert.throws(()=>expandVegetationMatrix({...input,cases:[...input.cases,...input.cases]}, {},resolver));
  assert.throws(()=>expandVegetationMatrix({schemaVersion:1,cases:[{id:'a',site:'x',hours:[24]}]}, {},resolver));
});

test('matrix distinguishes A/A noise from variant changes and requires complete capture',()=>{
  const shot=(id,delta)=>({id,difference:{meanAbsoluteRgb:delta,changedPixelFraction:0.1},timings:{totalMs:10}});
  const report={status:'captured',sourceStable:true,errors:{count:0},config:{baselineRepeats:3},
    preparation:{wallMs:100},captures:[shot('baseline',0),shot('baseline-repeat-1',0.1),
      shot('baseline-repeat-2',0.2),shot('small',0.1),shot('large',1),shot('restored',0.15)]};
  const summary=summarizeVegetationRun({id:'test'},report);
  assert.equal(summary.noise,0.2);
  assert.deepEqual(summary.variants.map(x=>x.aboveNoise),[false,true]);
  assert.throws(()=>summarizeVegetationRun({}, {...report,status:'failed'}));
  assert.throws(()=>summarizeVegetationRun({}, {...report,captures:report.captures.slice(0,-1)}));
});
