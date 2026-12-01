import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sha256 } from '../scripts/lib/world-visual-report.mjs';
import { expandVegetationMatrix, summarizeVegetationRun, verifyMatrixArtifacts } from '../scripts/lib/vegetation-lab-matrix.mjs';

test('matrix expands fixed site/hour pairs and rejects duplicates and invalid hours',()=>{
  const resolver=(_,site)=>({label:site,expectedBiome:9});
  const input={schemaVersion:1,cases:[{id:'taiga',site:'B05/C01',hours:[8,18.5]}]};
  assert.deepEqual(expandVegetationMatrix(input,{},resolver).map(x=>x.id),['taiga-h8','taiga-h18_5']);
  assert.throws(()=>expandVegetationMatrix({...input,cases:[...input.cases,...input.cases]}, {},resolver));
  assert.throws(()=>expandVegetationMatrix({schemaVersion:1,cases:[{id:'a',site:'x',hours:[24]}]}, {},resolver));
});

const job={id:'test',site:'B05/C01',hour:12,expectedBiome:9};
function fixture(){
  const shot=(id,delta,requested=null)=>({id,requested,difference:{meanAbsoluteRgb:delta,changedPixelFraction:0.1},timings:{totalMs:10}});
  const captures=[shot('baseline',0),shot('baseline-repeat-1',0.1),shot('baseline-repeat-2',0.2),
    shot('small',0.1,{}),shot('large',1,{crownFill:1.2}),shot('restored',0.15)];
  return {status:'captured',sourceStable:true,errors:{count:0},site:{pose:{id:'b05-c01'}},
    config:{baselineRepeats:3,lighting:{hour:12},variants:[{id:'small',parameters:{}},{id:'large',parameters:{crownFill:1.2}}]},
    preparation:{wallMs:100,state:{biome:9}},captures,baselineRestoration:captures.at(-1).difference};
}

test('matrix distinguishes A/A noise from variant changes and requires complete capture',()=>{
  const report=fixture();
  const summary=summarizeVegetationRun(job,report);
  assert.equal(summary.noise,0.2);
  assert.deepEqual(summary.variants.map(x=>x.aboveNoise),[false,true]);
  assert.throws(()=>summarizeVegetationRun(job, {...report,status:'failed'}));
  assert.throws(()=>summarizeVegetationRun(job, {...report,captures:report.captures.slice(0,-1)}));
});

test('matrix rejects missing variants, wrong pose, hour, biome and restoration',()=>{
  for(const mutate of [
    report=>report.captures.splice(3,1),
    report=>report.captures[3].requested={crownFill:1.1},
    report=>report.site.pose.id='b06-c01',
    report=>report.config.lighting.hour=18,
    report=>report.preparation.state.biome=8,
    report=>report.baselineRestoration={},
    report=>report.captures[3].difference.changedPixelFraction=2,
  ]){
    const report=fixture();mutate(report);
    assert.throws(()=>summarizeVegetationRun(job,report));
  }
});

test('matrix verifies PNG hashes before accepting a child report',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'vegetation-matrix-'));
  try{
    const bytes=Buffer.from('capture');
    const report={captures:[{id:'baseline',sha256:sha256(bytes)}]};
    await writeFile(path.join(directory,'baseline.png'),bytes);
    await verifyMatrixArtifacts(directory,report);
    await writeFile(path.join(directory,'baseline.png'),'changed');
    await assert.rejects(verifyMatrixArtifacts(directory,report),/missing or changed/);
    await assert.rejects(verifyMatrixArtifacts(directory,{captures:[{id:'../baseline',sha256:sha256(bytes)}]}));
  }finally{await rm(directory,{recursive:true,force:true});}
});
