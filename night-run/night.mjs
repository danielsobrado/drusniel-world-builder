import{spawn,spawnSync}from'node:child_process';import fs from'node:fs';
const[,N,,sha]=[0,process.execPath,0,process.argv[2]],U='http://127.0.0.1:5271/',D='tmp/pc-run/'+sha.slice(0,8),W=process.platform=='win32',end=new Date();end.setHours(8,15,0,0);if(end<new Date)end.setDate(end.getDate()+1);
const T='settlement-approach --warmup 10 --burg ',t=T+21,C='chunk-cross --warmup 8',F=C+' --pose core-rainforest',S=C+' --pose coast',V='lod-reversal --warmup 8',z=s=>s.split(' ').map(x=>x+'=0').join('&');
const G=z('gpuDetailRows gpuTownRows gpuStreetGrid gpuWallClip gpuStoneGroups gpuTrimGroups gpuMeadowOrigins gpuMeadowRanks gpuForestPaint gpuTerrainLayers gpuWaterBatches crowdDirtyRows'),L=z('labGrass groveTrees townPlants meadowFlowers'),K=z('groundRelief softBackground treeHiding'),Y='ABBA',Z='ABABAB',J=[],P=[['town',t],['forest',F],['coast',S]];
// id, route, query A, query B, order, GPU burst (0: no timing), keep profile
const c=(...a)=>J.push(a),R=(id,min,...a)=>J.push([id,min,a.map(String)]);
c('warm-town',t,'','','B',0);c('warm-land',F,'','','B',0);
for(const[n,r]of P)c('110-audit-'+n,r,'','auditTransfers=1','B',0);
c('110-audit-control',F,'','auditTransfers=1','B',16);
for(const[n,r]of P)c('110-all-'+n,r,G,'','ABBABAAB',0);
for(const[k,r]of[['gpuDetailRows',F],['gpuDetailRows',S],['gpuTownRows',t],['gpuStreetGrid',t],['gpuWallClip',t],['gpuTrimGroups',t],['crowdDirtyRows',t],['gpuStoneGroups',T+88],['gpuMeadowOrigins',V],['gpuMeadowRanks',V],['gpuForestPaint',F],['gpuTerrainLayers',C],['gpuWaterBatches',S]])c('110-'+k+(r==S?'-coast':''),r,k+'=0','',Y,0);
for(const[n,r]of P){c('110-gpu-'+n,r,G,'',Y,16);c('110-compute-'+n,r,G+'&gpuComputeTimings=1','gpuComputeTimings=1','AB',1)}
c('100-streetCull',t,'streetCull=0','',Y,16);c('103-town',t,K,'',Y,16);c('103-land',C,K,'',Y,16);
c('104-grass',C,'labGrass=0','',Z,16);c('105-trees',C+' --pose core-deciduous','groveTrees=0','',Z,16);c('108-town',t,'townPlants=0','',Z,16);c('108-meadow',C,'meadowFlowers=0','',Z,16);
c('109-land',C,L+'&'+K,'',Z,16);c('109-town',t,L+'&'+K,'',Z,16);
c('107-castles',T+10,'','townCastles=library',Y,16);c('92-visits',t,'','','ABAB',0,1);
for(const[b,r]of[[11,'tavern,house,shop,chapel'],[17,'house']])R('112-rooms-'+b,60,'run-room-light',...`--burg ${b} --rooms ${r} --hours 12,18.6,0 --walk 30 --headed`.split(' '),'--arms','on=;off=interiorShadows=0');
if(fs.existsSync('scripts/run-flicker-qa.mjs'))R('flicker',120,'run-flicker','--resume');
for(const q of[L,''])R('looks-'+(q?'A':'B'),40,'run-environment-look','--url',U+'?'+q,'--no-gates','--only','core-deciduous-off-12,edge-deciduous-grassland-off-12,core-rainforest-off-12,core-taiga-snow-12');
R('102-people',30,'run-people','--races','giant,rakhnid','--camp');
for(const k of['groundRelief','softBackground','treeHiding'])for(const r of[t,C])c('103-'+k+(r==t?'-town':'-land'),r,k+'=0','','AB',16);
c('74-birds',F+' --density dense-forest','','qaEnvironmentLooks=1','B'.repeat(12),16);
if(process.argv[3]){for(const j of J)console.log(j.join(' | '));process.exit()}
fs.mkdirSync(D,{recursive:true});const Q=D+'/state.json',st=fs.existsSync(Q)?JSON.parse(fs.readFileSync(Q)):{},sleep=s=>new Promise(r=>setTimeout(r,s*1e3));
const kill=p=>p&&p.exitCode==null&&(W?spawnSync('taskkill',['/PID',p.pid+'','/T','/F']):p.kill()),go=(a,log)=>{const f=fs.openSync(log,'a');return spawn(N,a,{stdio:['ignore',f,f],windowsHide:true})};
const run=(a,min,log)=>new Promise(r=>{const p=go(a,log),h=setTimeout(()=>kill(p),min*6e4);p.on('exit',x=>{clearTimeout(h);r(x??-1)})});
let srv;async function up(){const ok=async()=>{try{return(await(await fetch(U+'__worldVisualSource')).json()).sourceSha==sha}catch{}};if(await ok())return;kill(srv);srv=go(['scripts/serve-world-visual-snapshot.mjs',sha,'5271'],D+'/server.log');for(let i=0;i<90;i++){await sleep(2);if(await ok())return}throw Error('no server, see server.log')}
// keeps the screen awake while this runs; changes no setting
const awake=W&&spawn('powershell',['-NoProfile','-Command',`$k=Add-Type -PassThru -Name K -MemberDefinition '[DllImport("kernel32.dll")]public static extern uint SetThreadExecutionState(uint e);';while(1){[void]$k::SetThreadExecutionState(3);sleep 30}`],{stdio:'ignore',windowsHide:true});
const med=v=>{v=v.filter(Number.isFinite).sort((a,b)=>a-b);return(v[v.length-1>>1]+v[v.length>>1])/2},rng=v=>v.length?Math.max(...v)-Math.min(...v):0,x2=x=>Number.isFinite(x)?+x.toFixed(2):'-';
function sum(){let o='| Test | Measure | A | B | B-A | Noise | Runs |\n|---|---|---|---|---|---|---|\n';const E=Object.entries(st);for(const[id]of J){const g={A:[],B:[]};for(const[k,v]of E)if(k.startsWith(id+'/')&&v.m&&!v.bad)g[k.split('/')[1][0]].push(v.m);for(const k in g.B[0]){const[a,b]=[g.A,g.B].map(s=>s.map(m=>m[k])),[p,q]=[med(a),med(b)];o+=`| ${id} | ${k} | ${x2(p)} | ${x2(q)} | ${x2(q-p)} | ${x2(Math.max(rng(a),rng(b)))} | ${a.length}+${b.length} |\n`}}
for(const[k,v]of E)if(v.code||v.bad||v.audit)o+=`\n- ${k}: exit ${v.code} ${v.bad||''} ${v.err||''} ${v.audit||''}`;fs.writeFileSync(D+'/summary.md',o)}
function read(f){const r=JSON.parse(fs.readFileSync(f)),d=r.summary.dt,s=r.renderSubmissionCpu,g=r.gpuRender,e=r.capture?.browserErrors,w=r.scenario?.settle,m={p50:d.p50Ms,p95:d.p95Ms,p99:d.p99Ms,max:d.maxMs,hitches:r.summary.hitchCount,submit50:s?.p50Ms,submit95:s?.p95Ms,cpu95:r.cpuUpdate?.p95Ms,gpu50:g?.total?.p50Ms,gpu95:g?.total?.p95Ms,compute50:g?.compute?.total?.p50Ms,settle:w?.waitedSeconds};
for(const[k,v]of Object.entries(r.counters))if(/^(gpu(Det|Str|Wall)|meadow(Gpu|Rank)|forestGpu|terrainArray|streetVisibleB|streetCullCpu|swashC|coastalSwashC|lab[CQ]|renderPipelinesSyncG|distantBird)/.test(k))m[k]=v;
return{m,audit:r.transferAudit&&JSON.stringify(r.transferAudit).slice(0,300),err:e?.count?e.count+' errors: '+Object.keys(e.byMessage)[0]:'',bad:r.capture?.focus?.passed===false?'focus lost':w?.settled===false?'not settled':''}}
try{for(const j of J){const s=Array.isArray(j[2]),arms=s?'S':j[4];for(let i=0;i<arms.length;i++){const k=j[0]+'/'+arms[i]+i;for(let n=0;n<2&&(!st[k]||st[k].bad);n++){
if(new Date>end||fs.existsSync(D+'/STOP'))throw Error('stopped');await up();const f=D+'/'+k.replace('/','-')+(n?'-again':'');let v={},code;console.log(new Date().toLocaleTimeString(),k);
if(s)code=await run([`scripts/${j[2][0]}-qa.mjs`,'--url',U,'--out',D+'/'+j[0],...j[2].slice(1)],j[1],f+'.log');
else{const a=['scripts/run-perf-qa.mjs','--headed','--settle','--duration','20','--url',U+'?'+(arms[i]=='A'?j[2]:j[3]),'--out',f+'.json','--qa',...j[1].split(' ')];if(j[5])a.push('--gpuTimings','1','--gpuTimingBurst',j[5]+'');if(j[6])a.push('--user-data-dir',D+'/profile'+(i>>1));code=await run(a,10,f+'.log');try{v=read(f+'.json')}catch{v={bad:'no report'}}}
st[k]={code,...v};fs.writeFileSync(Q,JSON.stringify(st));sum();await sleep(5)}}}console.log('ALL DONE')}catch(e){console.log(e.message)}finally{kill(srv);kill(awake)}
