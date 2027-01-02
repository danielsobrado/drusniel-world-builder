import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {createServer} from 'vite';
import viteConfig from '../vite.config.js';
import {compileYamlModule} from '../scripts/compiled-yaml-plugin.mjs';
import {validateFoliageCutoutEdgeAir} from '../src/editor/stylized/forest/foliageCutoutEdgeConfig.js';
import {hashGenerators} from '../scripts/lib/generator-hash.mjs';
import {applyVegetationReleaseIds,parseVegetationReleaseIds} from '../scripts/lib/vegetation-response/release.mjs';

// QA-only immutable source/atlas snapshot. Never changes the shared checkout.
const root=process.cwd(),revision=execFileSync('git',['rev-parse',process.argv[2]??'HEAD'],{encoding:'utf8'}).trim();
const port=Number(process.argv[3]??5176);
// Optional 3rd argument: a harness revision whose scripts/fixtures replace the frozen ones, so an A/B shares one fixture while src stays frozen.
const harnessRevision=process.argv[4]?execFileSync('git',['rev-parse',process.argv[4]],{encoding:'utf8'}).trim():null;
// Optional 4th argument: a rebake commit with atlases compatible with the frozen runtime.
const atlasRevision=process.argv[5]?execFileSync('git',['rev-parse',process.argv[5]],{encoding:'utf8'}).trim():null;
const files=new Map(),fileHashes={},digest=createHash('sha256');
const normalize=file=>path.resolve(file).replaceAll('\\','/');
const isFixture=name=>name.startsWith('scripts/fixtures/');
function readArchive(rev,paths,accept) {
const archive=execFileSync('git',['archive','--format=tar',rev,...paths],{maxBuffer:192*1024*1024});let paxPath=null;
for(let offset=0;offset+512<=archive.length;) {
 const header=archive.subarray(offset,offset+512),string=(start,end)=>header.subarray(start,end).toString().replace(/\0.*$/s,'');
 const size=parseInt(string(124,136).trim()||'0',8),type=string(156,157),prefix=string(345,500);
 const filename=paxPath??(prefix?`${prefix}/`:'')+string(0,100),bytes=archive.subarray(offset+512,offset+512+size);
 offset+=512+Math.ceil(size/512)*512;
 if(type==='x'||type==='g'){paxPath=bytes.toString().match(/\d+ path=([^\n]+)/)?.[1]??null;continue;}
 paxPath=null;if(type==='5'||!filename||!accept(filename))continue;
 files.set(normalize(filename),bytes);fileHashes[filename]=createHash('sha256').update(bytes).digest('hex');
}
}
readArchive(revision,['src','config','scripts','editor.config.yaml','index.html','package.json','package-lock.json','assets/runtime-asset-manifest.json','public/assets/impostors/trees'],name=>!harnessRevision||!isFixture(name));
if(harnessRevision)readArchive(harnessRevision,['scripts/fixtures'],isFixture);
if(atlasRevision)readArchive(atlasRevision,['public/assets/impostors/trees'],name=>name.startsWith('public/assets/impostors/trees/'));
if (execFileSync('git', ['ls-tree', revision, 'public/assets/close-foliage'], {encoding:'utf8'}).trim()) {
 readArchive(revision, ['public/assets/close-foliage'], name => name.startsWith('public/assets/close-foliage/'));
}
for(const name of execFileSync('git',['diff','--name-only',revision,'--','src'],{encoding:'utf8'}).trim().split(/\r?\n/)){const bytes=readFileSync(name);files.set(normalize(name),bytes);fileHashes[name]=createHash('sha256').update(bytes).digest('hex');console.log('changed',name);}
const edgeOverride=process.env.DRUSNIEL_QA_FOLIAGE_EDGE_AIR;
if(edgeOverride!==undefined) {
 const value=Number(edgeOverride),filename='editor.config.yaml',key=normalize(filename);
 if(!edgeOverride.trim())throw new Error('Empty foliage edge air override.');
 validateFoliageCutoutEdgeAir(value);
 const original=files.get(key).toString();
 const field=/^  foliageCutoutEdgeAir: [\d.]+\r?$/gm;
 if([...original.matchAll(field)].length!==1)throw new Error('Frozen config needs one foliageCutoutEdgeAir setting.');
 const bytes=Buffer.from(original.replace(field,`  foliageCutoutEdgeAir: ${value}`));
 files.set(key,bytes);fileHashes[filename]=createHash('sha256').update(bytes).digest('hex');
}
// QA-only release fixture: QA_VEGETATION_RELEASE_IDS=V01,V02 enables exactly those vegetation
// response effects in the archived YAML, before hashes are computed (plan V00/V10).
const releaseIdsOverride=process.env.QA_VEGETATION_RELEASE_IDS;
let vegetationReleaseIds;
if(releaseIdsOverride!==undefined) {
 vegetationReleaseIds=parseVegetationReleaseIds(releaseIdsOverride);
 const filename='editor.config.yaml',key=normalize(filename);
 const bytes=Buffer.from(applyVegetationReleaseIds(files.get(key).toString(),vegetationReleaseIds));
 files.set(key,bytes);fileHashes[filename]=createHash('sha256').update(bytes).digest('hex');
}
const interiorControl='docs/plans/interior-hybrid-gi/fixtures/marlne.json';
if(execFileSync('git',['ls-tree','--name-only',revision,'--',interiorControl],{encoding:'utf8'}).trim()) {
 const bytes=execFileSync('git',['show',revision+':'+interiorControl]);
 files.set(normalize(interiorControl),bytes);
 fileHashes[interiorControl]=createHash('sha256').update(bytes).digest('hex');
}
const scanDirectory='public/assets/textures/bark/scans';
if(execFileSync('git',['ls-tree','-r','--name-only',revision,'--',scanDirectory],{encoding:'utf8'}).trim())readArchive(revision,[scanDirectory],()=>true);
const allowLocalAssets=process.env.QA_ALLOW_LOCAL_ASSETS==='1';
const impostorSignatureOverride=allowLocalAssets?process.env.QA_IMPOSTOR_SIGNATURE?.trim()||null:null;
if(impostorSignatureOverride) {
 const manifestFile='public/assets/impostors/trees/manifest.json',key=normalize(manifestFile);
 const parsed=JSON.parse(files.get(key).toString());
 parsed.sourceSignature=impostorSignatureOverride;
 const bytes=Buffer.from(`${JSON.stringify(parsed,null,2)}\n`);
 files.set(key,bytes);fileHashes[manifestFile]=createHash('sha256').update(bytes).digest('hex');
}
const runtimeAssets=JSON.parse(files.get(normalize('assets/runtime-asset-manifest.json')));
let localAssetOverrides=0;
for(const asset of runtimeAssets.assets) {
 if(!normalize(asset.output).startsWith(`${normalize(root)}/public/assets/`)||!/^[0-9a-f]{64}$/.test(asset.cacheKey))throw new Error(`Invalid frozen asset: ${asset.scene}`);
 // shortcut: optimizer cache v2; update this path if its cache layout changes.
 const candidates=[asset.output,path.join('tmp','runtime-asset-cache','v2',asset.cacheKey,'output.glb')];
 let bytes,actualHash=asset.outputSha256;
 for(const file of candidates)if(existsSync(file)) {
  const candidate=readFileSync(file);
  if(createHash('sha256').update(candidate).digest('hex')===asset.outputSha256){bytes=candidate;break;}
 }
 if(!bytes&&allowLocalAssets&&existsSync(asset.output)) {
  bytes=readFileSync(asset.output);
  actualHash=createHash('sha256').update(bytes).digest('hex');
  localAssetOverrides+=1;
 }
 if(!bytes)throw new Error(`Frozen asset missing or changed: ${asset.scene}. Restore its optimizer cache before capturing.`);
 files.set(normalize(asset.output),bytes);fileHashes[asset.output]=actualHash;
}
for(const name of Object.keys(fileHashes))digest.update(name).update(files.get(normalize(name)));
// The snapshot uses these live tooling inputs rather than their archived copies.
const candidateCacheEnvironment=createHash('sha256').update(JSON.stringify([
 process.version,process.platform,process.arch,
 ...['vite.config.js','scripts/compiled-yaml-plugin.mjs','scripts/content-library-plugin.mjs',
 'src/editor/ui/workspace/WorkspaceConfig.js','package-lock.json'].map(name=>[
  name,createHash('sha256').update(readFileSync(path.join(root,name))).digest('hex'),
 ]),
])).digest('hex');
const manifest={schemaVersion:1,candidateCacheEnvironment,frozen:true,sourceSha:revision,harnessSha:harnessRevision,atlasSha:atlasRevision,sha256:digest.digest('hex'),
 // What a browser's derived caches were made by: a kept QA profile reuses them only while this is unchanged.
 generatorSha256:hashGenerators(Object.keys(fileHashes),name=>files.get(normalize(name))),files:fileHashes,capturedAt:new Date().toISOString(),
 ...(localAssetOverrides?{localAssetOverrides}:{}),
 ...(impostorSignatureOverride?{impostorSignatureOverride}:{}),
 ...(edgeOverride===undefined?{}:{configOverrides:{foliageCutoutEdgeAir:Number(edgeOverride)}}),
 ...(vegetationReleaseIds===undefined?{}:{vegetationReleaseIds})};
const mime=file=>file.endsWith('.png')?'image/png':file.endsWith('.json')?'application/json':file.endsWith('.ktx2')?'image/ktx2':'application/octet-stream';
const snapshot={name:'immutable-world-visual-snapshot',enforce:'pre',
 // Vite resolves imports on disk, so it cannot find a file that only the frozen revision has.
 resolveId(source,importer) {
  const [request]=source.split('?'),query=source.slice(request.length);
  const candidate=request.startsWith('/')?path.join(root,request)
   :request.startsWith('.')&&importer?path.resolve(path.dirname(importer.split('?')[0]),request):null;
  if(!candidate)return null;
  const resolved=normalize(candidate);
  return files.has(resolved)&&!existsSync(resolved)?resolved+query:null;
 },
 load(id) {
  const [filename,query='']=id.split('?'),resolved=normalize(filename),bytes=files.get(resolved);
  if(!bytes) {
   if(['src','config','scripts'].some(dir=>resolved.startsWith(`${normalize(root)}/${dir}/`)))throw new Error(`Source is absent from frozen revision ${revision}: ${filename}`);
   return null;
  }
  const source=bytes.toString();
  if(query.includes('compiled')&&filename.endsWith('.yaml'))return compileYamlModule(source,filename);
  if(query.includes('raw'))return `export default ${JSON.stringify(source)};`;
  if(query.includes('url'))return null;
  return /\.(js|mjs|ts|json|css)$/.test(filename)?source:null;
 },
 transformIndexHtml:{order:'pre',handler:(html,ctx)=>files.get(normalize(ctx.filename))?.toString()??html},
 configureServer(server) {
  server.middlewares.use((req,res,next)=>{
   const url=new URL(req.url,'http://localhost');
   if(url.pathname==='/__worldVisualSource'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(manifest));return;}
   if(url.pathname.startsWith('/assets/')) {
    const file=`public${decodeURIComponent(url.pathname)}`,bytes=files.get(normalize(file));
    if(!bytes){if(url.pathname.startsWith('/assets/impostors/trees/') || url.pathname.startsWith('/assets/close-foliage/')){res.statusCode=404;res.end('Atlas missing from frozen revision');return;}next();return;}
    res.setHeader('Content-Type',mime(file));res.end(bytes);return;
   }
   next();
  });
 },
};
const base=typeof viteConfig==='function'?await viteConfig({command:'serve',mode:'development',isSsrBuild:false,isPreview:false}):viteConfig;
const server=await createServer({...base,configFile:false,root,cacheDir:`tmp/world-visual-quality/vite-${revision.slice(0,8)}-${port}`,
 plugins:[snapshot,...base.plugins],server:{host:'0.0.0.0',port,strictPort:true,hmr:false,watch:{ignored:['**/*']}}});
await server.listen();console.log(JSON.stringify({sourceSha:revision,harnessSha:harnessRevision,sha256:manifest.sha256,files:files.size,port}));server.printUrls();
