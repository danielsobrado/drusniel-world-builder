import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import sharp from 'sharp';
import yaml from 'js-yaml';
import { sha256 } from './lib/world-visual-report.mjs';
import { measureImageRegion, resolveImageRegions, summarizeRegionMeasurements } from './lib/vegetation-lab-region-metrics.mjs';

const ID=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const HASH=/^[a-f0-9]{64}$/;
const {values}=parseArgs({options:{report:{type:'string'},regions:{type:'string'},out:{type:'string'}}});

async function main(){
  if(!values.report||!values.out)throw new Error('--report <report.json> --out <new-analysis.json> required.');
  const reportPath=path.resolve(values.report),reportBytes=await readFile(reportPath);
  const report=JSON.parse(reportBytes);
  if(report.schemaVersion!==1||report.status!=='captured'||!report.sourceStable||report.errors?.count!==0||
      !Array.isArray(report.captures)||report.captures.length<4)throw new Error('A complete stable-source laboratory report is required.');
  const source=values.regions?yaml.load(await readFile(values.regions,'utf8')):
    {schemaVersion:1,regions:[{id:'full-frame',x:0,y:0,width:1,height:1}]};
  const shots=[],ids=new Set();
  let width,height,regions;
  for(const capture of report.captures){
    if(typeof capture.id!=='string'||!ID.test(capture.id)||ids.has(capture.id)||!HASH.test(capture.sha256??'')){
      throw new Error('Invalid or duplicate capture artifact.');
    }
    ids.add(capture.id);
    const bytes=await readFile(path.join(path.dirname(reportPath),capture.id+'.png'));
    if(sha256(bytes)!==capture.sha256)throw new Error('Capture SHA-256 mismatch: '+capture.id);
    const {data,info}=await sharp(bytes).flatten({background:'#000000'}).toColourspace('srgb')
      .removeAlpha().raw().toBuffer({resolveWithObject:true});
    if(info.channels!==3)throw new Error('Expected RGB capture.');
    if(!regions){
      width=info.width;height=info.height;
      regions=resolveImageRegions(source,width,height);
    }
    if(width!==info.width||height!==info.height)throw new Error('Capture dimensions changed.');
    shots.push({id:capture.id,metrics:Object.fromEntries(regions.map(region=>
      [region.id,measureImageRegion(data,width,height,region)]))});
  }
  const repeatCount=shots.filter(shot=>shot.id.startsWith('baseline-repeat-')).length;
  if(repeatCount!==report.config.baselineRepeats-1)throw new Error('Incomplete baseline repeats.');
  const result={schemaVersion:1,exploratory:true,reportSha256:sha256(reportBytes),source:report.source,
    width,height,regionBounds:regions,regions:summarizeRegionMeasurements(shots,regions),
    interpretation:'Display-referred sRGB measurements, not scene radiance or intrinsic leaf pigmentation. A region needs visual confirmation that it contains the intended foliage.'};
  await writeFile(path.resolve(values.out),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log('Analyzed '+shots.length+' captures across '+regions.length+' regions.');
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
