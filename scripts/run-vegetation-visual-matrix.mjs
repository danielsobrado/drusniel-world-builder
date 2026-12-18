import { writeVegetationReport } from './lib/vegetation-lab-report-write.mjs';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import yaml from 'js-yaml';
import { resolveLabSite } from './lib/vegetation-lab-config.mjs';
import { expandVegetationMatrix, summarizeVegetationRun, verifyMatrixArtifacts } from './lib/vegetation-lab-matrix.mjs';
import { captureVisualSource, visualSourceStayedFixed } from './lib/world-visual-source.mjs';
import { vegetationResponseArg } from './lib/vegetation-response/url.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  url: {type:'string', default:'http://localhost:5248'},
  matrix: {type:'string', default:path.join(ROOT,'config/qa/vegetation-matrix.yaml')},
  catalog: {type:'string', default:path.join(ROOT,'docs/qa/world-surface-context/pr-00/cameras.yaml')},
  sweep: {type:'string', default:path.join(ROOT,'config/qa/foliage-c2-verification.yaml')},
  out: {type:'string'}, cache: {type:'string'}, 'continue-on-error': {type:'boolean', default:false},
  // QA arm of the vegetation response plan, forwarded to every child sweep.
  vegetationResponse: {type:'string'},
} });
const vegetationResponse = vegetationResponseArg(values.vegetationResponse);

function run(args) {
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(ROOT,'scripts/run-vegetation-visual-lab.mjs'),...args],
      {cwd:ROOT,stdio:'inherit',shell:false});
    child.once('error',reject);
    child.once('exit',(code,signal)=>code===0?resolve():reject(new Error('Sweep failed: '+(signal??code))));
  });
}

async function save(out, report) {
  await writeVegetationReport(path.join(out,'matrix.json'),report);
  const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const rows=report.runs.map(job=>'<tr><td>'+escape(job.label)+' / '+job.hour+'</td><td>'+
    (job.status==='captured'?'<a href="'+job.id+'/index.html">Gallery</a>':escape(job.error))+
    '</td><td>'+escape(job.noise?.toFixed(3)??'—')+'</td><td>'+escape(job.preparationMs?.toFixed(0)??'—')+
    '</td><td>'+escape(job.variants?.map(v=>v.id+': '+v.delta.toFixed(3)).join(', ')??'—')+'</td></tr>').join('');
  await writeFile(path.join(out,'index.html'),'<!doctype html><meta charset="utf-8"><title>Vegetation matrix</title><style>body{font:15px system-ui;margin:24px}td,th{padding:8px;text-align:left;border-bottom:1px solid #aaa}table{border-collapse:collapse}</style><h1>Vegetation comparison matrix</h1><p>Exploratory; RGB change is not visual quality. Each gallery has independent A/A calibration.</p><table><thead><tr><th>Location/hour</th><th>Result</th><th>A/A RGB noise</th><th>Preparation ms</th><th>Variant RGB deltas</th></tr></thead><tbody>'+rows+'</tbody></table>');
}

async function main() {
  if (!values.out) throw new Error('--out <new-directory> required.');
  const out=path.resolve(values.out);
  const catalog=yaml.load(await readFile(values.catalog,'utf8'));
  const jobs=expandVegetationMatrix(yaml.load(await readFile(values.matrix,'utf8')),catalog,resolveLabSite);
  const source=await captureVisualSource(values.url,ROOT);
  if (!source.sourceSnapshot?.frozen) throw new Error('Matrix requires frozen source snapshot.');
  await mkdir(path.dirname(out),{recursive:true});
  await mkdir(out);
  const report={schemaVersion:1,exploratory:true,source,status:'running',runs:[]};
  try {
    for (const job of jobs) {
      const dir=path.join(out,job.id);
      try {
        if (!visualSourceStayedFixed(source,await captureVisualSource(values.url,ROOT))) throw new Error('Matrix source changed.');
        const args=['--url',values.url,'--catalog',path.resolve(values.catalog),'--site',job.site,
          '--hour',String(job.hour),'--sweep',path.resolve(values.sweep),'--out',dir];
        if (vegetationResponse) args.push('--vegetationResponse',vegetationResponse);
        if (values.cache) for (const flag of ['candidate-cache','terrain-cache','placement-cache','surface-cache']) args.push('--'+flag,path.resolve(values.cache));
        await run(args);
        const result=JSON.parse(await readFile(path.join(dir,'report.json'),'utf8'));
        if (!visualSourceStayedFixed(source,result.source)) throw new Error('Sweep source mismatch.');
        const summary=summarizeVegetationRun(job,result);
        await verifyMatrixArtifacts(dir,result);
        report.runs.push(summary);
      } catch (error) {
        report.runs.push({...job,status:'failed',error:error.message});
        if (!values['continue-on-error']) throw error;
      } finally {await save(out,report);}
    }
    report.status=report.runs.every(run=>run.status==='captured')?'captured':'failed';
  } catch (error) {report.status='failed';report.error=error.message;}
  finally {await save(out,report);}
  if (report.status!=='captured') process.exitCode=1;
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
