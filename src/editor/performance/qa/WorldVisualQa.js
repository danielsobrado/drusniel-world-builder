import { resolveAuthoredPropPoses } from './AuthoredPropPoses.js';
import { GpuVisualSampleWindow } from './GpuVisualSampleWindow.js';
import { VegetationGraphExperiment, validateVegetationGraphMode } from './VegetationGraphExperiment.js';
import { VegetationFrameCapture } from './VegetationFrameCapture.js';
import { refreshVegetationLabShadows, resetVegetationLabHistory, vegetationLabRenderState } from './VegetationLabRenderState.js';
import { setVegetationVisualTime, vegetationVisualTimeOverride } from '../../stylized/VegetationVisualClock.js';
import { WorldVisualMotion,WORLD_VISUAL_MOTION_SCHEMA_VERSION } from './WorldVisualMotion.js';
import { QA_MOVEMENT_SPEEDS } from './qaMovementSpeeds.js';
import { staticLightingComponents,stepLightingSettle } from './WorldVisualLighting.js';
import { worldVisualPreparation } from './WorldVisualPreparation.js';
import { PerfCounters } from './PerfCounters.js';
import { SettleProgress, settleBlockers, settleProgressDigest } from './SettleProgress.js';
import { setReviewLighting } from './ReviewLighting.js';
import { PLAYER_MODE_FLY } from '../../player/playerConstants.js';
import { trackedWorldResources } from './WorldVisualResources.js';
import { treeImpostorIntegrity } from '../../stylized/impostor/TreeImpostorIntegrity.js';
import { worldVisualNeighborhood } from './WorldVisualNeighborhood.js';
import { setWaterTimeOverride } from '../../water/WaterVisualClock.js';
import { WorldVisualLayerControls, worldVisualVegetation } from './WorldVisualVegetation.js';
import { biomeSurfacePoseHolds, findBiomeSurfacePose, holdStagedGrass, liveDryHeading, stageSurfaceDemo } from './WorldVisualSurfaceDemo.js';
import { findCanopyPose, habitatAt } from './WorldVisualCanopyPose.js';
import { WorldVisualDiagnostics } from './WorldVisualDiagnostics.js';
import { resolveSettlementLabPoses } from './SettlementVisualLabPoses.js';
// Per-settle deltas: active preparation and upload work, versus the wall time a pose waited.
// Preparation CPU, queue wait and compile wait (ready delay), pipelines by path, and uploads.
const SETTLE_TIMING_COUNTERS=['streamedDrawPreparationMs','streamedDrawPassCpuMs','streamedInitialUploadCpuMs','streamedDrawsPrepared',
  'streamedDrawQueueWaitMs','streamedDrawReadyDelayMs','streamedDrawCostDeferredFrames','streamedDrawAtomicOverrunMs',
  'streamedDrawPreparationFailures','streamedDrawAsyncPipelineRejections','streamedDrawAsyncFailedDraws',
  'minimapPixelsShaded','minimapPixelsReused',
  'renderPipelinesAsync','renderPipelinesSyncPreparation','renderPipelinesSyncGameplay','renderPipelinesCreatedCpuMs',
  'streamedDrawInitialUploadBytes','textureBytesUploaded','attributeBytesUploaded'];
import { getArchitectureGrammarHash } from '../../world/settlements/SettlementArchitectureGrammar.js';
import { getSettlementVisualQualityHash } from '../../../config/SettlementVisualQualityConfig.js';
import { sampleGroundContactCpu, groundContactUniforms } from '../../stylized/groundContact/GroundContactState.js';
import { setFoliageVisualOverride, foliageVisualState } from '../../stylized/forest/foliageLight.js';
import { setVegetationResponseOverride, vegetationResponseState } from '../../stylized/forest/vegetationResponse.js';
import { formatWorldVisualRunStatus, formatWorldVisualStamp, worldVisualSource, worldVisualStamp, WorldVisualStampOverlay } from './WorldVisualStamp.js';
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

/** Dev-only browser adapter. Navigation uses the engine's transaction, never private predictor fields. */
export class WorldVisualQa {
  constructor(editor, { gpuProfiler = null } = {}) { this.editor=editor; this.gpuProfiler=gpuProfiler; this.disposed=false;this.weatherSimulationSeconds=0;this.motionSchemaVersion=WORLD_VISUAL_MOTION_SCHEMA_VERSION;this.layers=new WorldVisualLayerControls(editor);this.visualDiagnostics=new WorldVisualDiagnostics(editor);
    this.world='procedural';this.source='working tree';worldVisualSource().then(source=>{this.source=source;});
    this.stampOverlay=typeof document==='undefined'?null:new WorldVisualStampOverlay(()=>[formatWorldVisualRunStatus(this.runStatus),...this.stampLines()].filter(Boolean)); }
  async loadWorld(name) {
    if(name!=='ilondar')throw new Error(`Unknown visual fixture world: ${name}`);
    // Release transient previous-world caches before parsing and importing the
    // large Azgaar map so V8 does not peak over the tab heap limit.
    const e=this.editor;
    e.terrainView?.preparedPlacement?.reset?.();
    e.stylizedSurface?.rockView?.manifestStore?.reset?.();
    e.stylizedSurface?.treeView?.manifestStore?.invalidateAll?.();
    e.terrainView?.worldStore?.derivedCache?.memory?.clear?.();
    // Same preparation as the import worker, so ?mountainMorphology=1 reaches visual QA.
    // Each step is timed: a world switch that took ~7 min (2026-12-19) must say where.
    const timings={},lap=(key,start)=>{timings[key]=Math.round(performance.now()-start);return performance.now();};
    let start=performance.now();
    const {prepareAzgaarImport}=await import('../../import/PrepareAzgaarImport.js');
    const response=await fetch('/maps/Ilondar%20Full%202026-07-23-20-37.json');
    if(!response.ok)throw new Error('Cannot fetch the frozen imported map.');
    const json=await response.json();start=lap('fetchMs',start);
    this.setRunPhase('preparing import');
    const document=await prepareAzgaarImport(json,this.editor.config);start=lap('prepareMs',start);
    this.setRunPhase('loading document');
    await this.editor.controller.loadDocument(document);lap('loadDocumentMs',start);
    this.world=name;
    return timings;
  }
  /** What the look harness is doing, for the corner text; null clears it. */
  setRunStatus(status) { this.runStatus=status?{...status,since:Date.now()}:null; return this.runStatus; }
  setRunPhase(phase) { if(this.runStatus)this.runStatus={...this.runStatus,phase,since:Date.now()}; }
  async loadSynthetic() {
    const {createVisualSyntheticDocument,selectVisualSyntheticRoute,VISUAL_SYNTHETIC}=await import('./WorldVisualSynthetic.js');
    await this.editor.controller.loadDocument(createVisualSyntheticDocument(this.editor.controller.toDocument()));
    this.world='synthetic';
    const {centerX,centerZ}=VISUAL_SYNTHETIC;
    await this.cut({x:centerX-64,z:centerZ+40,yaw:0,pitch:-.08,mode:'player'});await this.settle();
    return {...VISUAL_SYNTHETIC,...selectVisualSyntheticRoute(this.editor)};
  }
  async loadWscFixture() {
    const {createWscFixtureDocument,WSC_FIXTURE,WSC_FIXTURE_CAMERAS}=await import('./WorldVisualWscFixture.js');
    await this.editor.controller.loadDocument(createWscFixtureDocument(this.editor.controller.toDocument()));
    this.world='wsc';
    await this.cut(WSC_FIXTURE_CAMERAS.quadJunction);
    await this.settle({minimumMs:8000});
    return {fixture:WSC_FIXTURE,cameras:WSC_FIXTURE_CAMERAS};
  }
  /** Vegetation response V10 occlusion/visibility fixture: stages one scene (vegetationFixture/). */
  async loadVegetationFixture(options) {
    const {stageVegetationFixture}=await import('./vegetationFixture/VegetationFixtureStage.js');
    return stageVegetationFixture(this,options);
  }
  vegetationFixtureState() { return this.vegetationFixture?.describe()??null; }
  async setInteriorConstruction(enabled, scope = 'all') {
    if (typeof enabled !== 'boolean' || !['all', 'nearby'].includes(scope)) throw new Error('Invalid interior construction mode');
    const request = this.constructionRequest = Symbol();
    const review = enabled ? await import('./InteriorConstructionReview.js') : null;
    const nearby = enabled && scope === 'nearby';
    const { terrainView } = this.editor;
    const current = terrainView.interiorResidency;
    const detail = nearby && (!current || current.settings.lightOnly) ? await review.nearbyConstruction() : current;
    const residency = nearby ? detail : terrainView.interiorCells?.refinement ?? null;
    if (this.disposed || this.constructionRequest !== request) return;
    if (terrainView.interiorReview && enabled) throw new Error('Load an ordinary world before comparing interiors');
    const factory = enabled && !nearby ? review.reviewConstruction : null;
    if (factory && terrainView.interiorCells) throw new Error('Turn interior streaming off before building the whole town in detail');
    if ((terrainView.interiorConstruction ?? null) === factory && (terrainView.interiorResidency ?? null) === residency) return;
    terrainView.settlementView?.reset();
    terrainView.interiorResidency = residency;
    terrainView.interiorConstruction = factory;
  }
  /** Traced bounce can cover every room for stills (true) or only the approached room ('nearby'). */
  async setInteriorStreaming(enabled, { bounce = false, realm = null, sunlight = false, indoor = false } = {}) {
    if (typeof enabled !== 'boolean' || ![true, false, 'nearby'].includes(bounce) || (realm !== null && !bounce)) throw new Error('Invalid interior streaming mode');
    if (typeof sunlight !== 'boolean' || (sunlight && !bounce)) throw new Error('Sunlight requires interior bounce');
    if (typeof indoor !== 'boolean' || (indoor && (!sunlight || bounce !== 'nearby'))) throw new Error('Indoor review needs nearby sunlight');
    const request = this.streamingRequest = Symbol();
    const { terrainView } = this.editor;
    const current = terrainView.interiorCells ?? null;
    const cells = !enabled ? null : current && (current.refinement ? 'nearby' : Boolean(current.lighting)) === bounce && (current.lighting?.realm ?? null) === realm
      && Boolean(current.lighting?.sunReturn) === sunlight && Boolean(current.budget) === indoor ? current
      : await (await import('./InteriorConstructionReview.js')).streamedCells(bounce, realm, sunlight, indoor);
    if (this.disposed || this.streamingRequest !== request) return;
    if (enabled && (terrainView.interiorReview || terrainView.interiorConstruction)) {
      throw new Error('Interior streaming needs an ordinary world with standard rooms');
    }
    if (current === cells) return;
    terrainView.settlementView?.reset();
    if (!terrainView.interiorResidency || terrainView.interiorResidency.settings.lightOnly) {
      terrainView.interiorResidency = cells?.refinement ?? null;
    }
    terrainView.interiorCells = cells;
  }
  interiorStreamingStatus() {
    const { interiorCells, settlementView } = this.editor.terrainView;
    if (!interiorCells) return { enabled: false };
    const cells = [...(settlementView?.sites.values() ?? [])].flatMap(site => site.interiorCells ?? []);
    const { active, needed, residentBytes } = interiorCells;
    return {
      enabled: true,
      bounce: interiorCells.refinement ? 'nearby' : Boolean(interiorCells.lighting),
      realm: interiorCells.lighting?.realm ?? null,
      sunlight: Boolean(interiorCells.lighting?.sunReturn),
      indoorFrames: interiorCells.budget?.frames ?? 0,
      landUpdatesDeferred: interiorCells.budget?.deferredFrames ?? 0,
      proxyRootsSkipped: interiorCells.budget?.proxyRootsSkipped ?? 0,
      indoorExposure: interiorCells.budget?.adaptation.scale ?? 1,
      outdoorObjectsSkipped: interiorCells.budget?.culled ?? 0,
      phase: !active ? 'idle' : active.job ? 'preparing' : 'baking',
      cells: cells.length,
      resident: cells.filter(cell => cell.meshes).length,
      failed: cells.filter(cell => cell.failed).length,
      needed,
      residentBytes,
      fallbacks: PerfCounters.get('interiorCellFallbacks'),
    };
  }
  setInteriorTorch(enabled) {
    const field = this.editor.terrainView.settlementView?.playableRooms?.atlas?.transport;
    if (!field || typeof enabled !== 'boolean') throw new Error('Expected a boolean and active WebGPU room transport');
    field.torch = enabled;
  }
  setInteriorEmitters(hearth, candles) {
    const { interiorResidency, interiorCells, settlementView } = this.editor.terrainView;
    const owner = interiorResidency ?? settlementView?.playableRooms;
    if (!owner || (!owner.profile && !interiorCells?.refinement)) throw new Error('Enable nearby bounce first');
    owner.setEmitters(hearth, candles);
  }
  interiorConstructionStatus() {
    const { interiorResidency: review, interiorConstruction, settlementView } = this.editor.terrainView;
    const interiorResidency = review ?? settlementView?.playableRooms;
    if (!interiorResidency) return { scope: interiorConstruction ? 'all' : 'off' };
    const state = interiorResidency.state;
    const room = state?.room;
    return {
      scope: interiorResidency.profile?.mode ?? (interiorResidency.settings.lightOnly ? 'lighting' : 'nearby'),
      heldLight: Boolean(interiorResidency.atlas?.transport?.held),
      shadowDispatches: interiorResidency.atlas?.transport?.shadowDispatches ?? 0,
      shadowTreeTexels: interiorResidency.atlas?.transport?.visibility.tree?.end.value ?? 0,
      shadowTreeUploadBytes: interiorResidency.atlas?.transport?.visibility.tree?.uploadBytes ?? 0,
      shadowBoxes: interiorResidency.atlas?.transport?.visibility.count.value ?? 0,
      dividerBoxes: interiorResidency.atlas?.transport?.visibility.walls.value ?? 0,
      ageingDispatches: interiorResidency.atlas?.transport?.wear?.dispatches ?? 0,
      ageingActive: Boolean(interiorResidency.atlas?.transport?.wear?.ready.value),
      ageingInputs: interiorResidency.atlas?.transport?.wear?.counts.value.toArray().slice(0, 3) ?? [],
      roomExposure: interiorResidency.air?.adaptation.scale ?? 1,
      beamDensity: interiorResidency.air?.shaft.density.value ?? 0,
      windowDepthDispatches: interiorResidency.air?.shaft.pane.dispatches ?? 0,
      transportWeight: interiorResidency.atlas?.transport?.enabled.value ?? 0,
      transportDispatches: interiorResidency.atlas?.transport?.dispatches ?? 0,
      transportMaterials: interiorResidency.atlas?.transport?.actors ?? 0,
      torchPower: interiorResidency.atlas?.transport?.source.value.w ?? 0,
      atlasTexels: interiorResidency.atlas?.used ?? 0,
      atlasLastUploadBytes: interiorResidency.atlas?.uploadBytes ?? 0,
      atlasBytes: interiorResidency.atlas?.data.byteLength ?? 0,
      colouredVertices: interiorResidency.atlas?.coloured ?? 0,
      probes: Boolean(interiorResidency.atlas?.probes.enabled.value),
      lightBytes: state?.light?.bytes ?? 0,
      cacheBytes: interiorResidency.cacheBytes ?? 0,
      cacheHit: state?.cacheHit ?? false,
      diskHit: state?.diskHit ?? false,
      phase: !state ? 'idle' : state.patch ? interiorResidency.handoff.settled ? 'visible' : 'exchanging' : state.waiting ? 'baking' : 'preparing',
      settlementId: room?.site.id,
      buildingIndex: room && room.site.plan.buildings.indexOf(room.building),
      frameBytes: state?.bytes ?? 0,
      standardCopyBytes: state?.standardBytes ?? 0,
      backupBytes: state?.patch?.bytes ?? 0,
      fallbacks: PerfCounters.get('interiorFrameFallbacks'),
    };
  }
  async loadMarlneTavern(state = 'closed', study = null) {
    if (!['open', 'closed'].includes(state)) throw new Error('Expected open or closed store');
    const [{ createTavernReview }, { tavernCameras }, { default: control }, { default: settings }] = await Promise.all([
      import('./tavern/TavernFixture.js'),
      import('./tavern/TavernCameras.js'),
      import('../../../../docs/plans/interior-hybrid-gi/fixtures/marlne.json'),
      import('../../../../config/qa/marlne-tavern.yaml?compiled'),
    ]);
    const { tavernStudy } = await import('./tavern/TavernStudies.js');
    const surfaceSettings = tavernStudy(study);
    const review = createTavernReview(control, settings, state, surfaceSettings);
    const result = await this.loadStillmeadow(control.town.burgId, review);
    const cameras = tavernCameras(control, settings, surfaceSettings);
    await this.cut(cameras.approach);
    return { state, study, cameras, settlement: result.settlementFixture };
  }
  async loadStillmeadow(burgId=18, review = null) {
    const { loadSettlementApproach } = await import('./SettlementApproachFixture.js');
    const { terrainView, controller, config } = this.editor;
    return loadSettlementApproach({ controller, terrainView, config, burgId }, review);
  }
  setDiagnosticMode(mode='D00') { return this.visualDiagnostics.setMode(mode); }
  getDiagnosticMode() { return this.visualDiagnostics.getMode(); }
  /** WSC PR 1 parity: the GPU sampler read back against the CPU mirror on the live window. */
  async wscGpuParity() {
    const {measureWscGpuParity}=await import('./WscGpuParity.js');
    return measureWscGpuParity(this.editor.terrainView.renderer);
  }
  sampleGroundContactField(canonicalX,canonicalZ) {
    const field=this.editor.stylizedSurface?.groundContactField;
    const res=field?.resolution??128;
    const origin=groundContactUniforms.canonicalOrigin.value;
    const baseHeight=groundContactUniforms.baseHeight.value;
    const s=sampleGroundContactCpu(canonicalX,canonicalZ,{canonical:true,resolution:res});
    const isMissingFallback=s.windowInside>0&&s.texelValidity<0.5;
    return {active:s.active,inside:s.valid,validity:s.validity,texelValidity:s.texelValidity,windowInside:s.windowInside,
      u:s.u,v:s.v,resolution:res,span:field?.span??128,origin:[origin.x,origin.y],baseHeight,height:s.height,normal:s.normal,
      soilLinear:s.albedo,albedo:s.albedo,roughness:s.roughness,contact:s.contact,canopy:s.canopy,
      litter:s.litter,vegetationCoverage:s.vegetationCoverage,isMissingFallback};
  }
  renderStats() {
    const info=this.editor.terrainView?.renderer?.info;
    return info?{calls:info.render?.calls??null,triangles:info.render?.triangles??null,
      geometries:info.memory?.geometries??null,textures:info.memory?.textures??null}:null;
  }
  settlementLabFoundationStatus(burgId=18) {
    const field=this.editor.terrainView.worldStore.generator.ensureSettlementField();
    const entry=field.entries.find(item=>Number(item.settlement.id)===Number(burgId));
    if(!entry)throw new Error(`Settlement lab burg ${burgId} is absent from the loaded world.`);
    const {plan}=field.ensurePlan(entry);
    return {unresolvedEntrances:plan.foundationPlan?.unresolvedEntrances ?? null, unresolvedAccessRoutes:plan.unresolvedAccessRoutes ?? null};
  }
  settlementLabPoses(burgId=18) {
    const store=this.editor.terrainView.worldStore;
    const field=store.generator.ensureSettlementField();
    const entry=field.entries.find(item=>Number(item.settlement.id)===Number(burgId));
    if(!entry)throw new Error(`Settlement lab burg ${burgId} is absent from the loaded world.`);
    const {plan}=field.ensurePlan(entry);
    const tileSize=store.tileSize??this.editor.config.map.tileSize;
    const sampleHeight=(px,pz)=>store.generator.sampleHeight(entry.settlement.cellX+px/tileSize,entry.settlement.cellZ+pz/tileSize);
    return resolveSettlementLabPoses({settlement:entry.settlement,plan,tileSize,sampleHeight});
  }
  /** Poses of the scenes the authored props stand in, for one burg (AuthoredPropPoses). */
  authoredPropPoses(burgId=18) {
    const store=this.editor.terrainView.worldStore;
    const field=store.generator.ensureSettlementField();
    const entry=field.entries.find(item=>Number(item.settlement.id)===Number(burgId));
    if(!entry)throw new Error(`Burg ${burgId} is absent from the loaded world.`);
    const {plan}=field.ensurePlan(entry);
    return resolveAuthoredPropPoses({settlement:entry.settlement,plan,tileSize:store.tileSize??this.editor.config.map.tileSize});
  }
  /** The first burgs, in the field's order, whose plans hold a wharf and a farmyard: the capture's default towns. */
  authoredPropBurgs({limit=400}={}) {
    const field=this.editor.terrainView.worldStore.generator.ensureSettlementField();
    const found={};
    for(const entry of field.entries.slice(0,limit)) {
      if(found.port&&found.farm)break;
      const {plan}=field.ensurePlan(entry);
      const id=Number(entry.settlement.id);
      if(!found.port&&plan.props?.some(p=>p.kind==='wharf'))found.port=id;
      if(!found.farm&&plan.props?.some(p=>p.kind==='haystack')&&plan.buildings.some(b=>b.kind==='tavern'))found.farm=id;
    }
    return found;
  }
  async measureFrameTelemetry({frames=20}={}) {
    const info=this.editor.terrainView?.renderer?.info;
    const callsBefore=info?.render?.calls??null;
    const trianglesBefore=info?.render?.triangles??null;
    const deltas=[];
    const gpuWindow = new GpuVisualSampleWindow(this.gpuProfiler);
    let last=performance.now();
    for(let i=0;i<frames&&!this.disposed;i+=1) {
      await frame();
      const now=performance.now();
      deltas.push(now-last);
      gpuWindow.observe();
      last=now;
    }
    const sorted=[...deltas].sort((a,b)=>a-b);
    const pct=(p)=>sorted.length?Number(sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))].toFixed(2)):null;
    const avgFrameMs=deltas.length?deltas.reduce((s,v)=>s+v,0)/deltas.length:null;
    const maxFrameMs=sorted.length?Number(sorted.at(-1).toFixed(2)):null;
    const hitchCount=deltas.filter(dt=>dt>33.33).length;
    const stats=this.renderStats();
    const callsPerFrame=deltas.length&&Number.isFinite(callsBefore)&&Number.isFinite(stats?.calls)
      ?Math.max(0,Math.round((stats.calls-callsBefore)/deltas.length)):null;
    const trianglesPerFrame=deltas.length&&Number.isFinite(trianglesBefore)&&Number.isFinite(stats?.triangles)
      ?Math.max(0,Math.round((stats.triangles-trianglesBefore)/deltas.length)):null;
    const resources=trackedWorldResources(this.editor);
    const compileStats=this.editor.assetStartupTelemetry?.getSnapshot?.()??null;
    const cam=this.editor.viewModeController?.camera;
    const origin=this.editor.terrainView?.floatingOrigin;
    const canonical=cam&&origin?origin.toCanonical(cam.position.x,cam.position.z):{x:null,z:null};
    return {
      frames:deltas.length,
      avgFrameMs:avgFrameMs!==null?Number(avgFrameMs.toFixed(2)):null,
      p50FrameMs:pct(0.5),
      p95FrameMs:pct(0.95),
      p99FrameMs:pct(0.99),
      maxFrameMs,
      hitchCount,
      fps:avgFrameMs&&avgFrameMs>0?Number((1000/avgFrameMs).toFixed(1)):null,
      ...gpuWindow.summary(),
      shaderCompileMs:Number.isFinite(compileStats?.shaderCompileMs)?Number(compileStats.shaderCompileMs.toFixed(1)):null,
      worldSeed:this.editor.terrainView?.worldStore?.generator?.seed??this.editor.config?.world?.seed??null,
      configHash:getSettlementVisualQualityHash(),
      architectureGrammarHash:getArchitectureGrammarHash(this.editor.terrainView?.worldStore?.generator?.settlementArchitectureGrammar),
      resolvedCamera:{
        x:canonical.x,
        y:cam?.position?.y??null,
        z:canonical.z,
        yaw:this.editor.playerController?.yaw??null,
        pitch:this.editor.playerController?.pitch??null,
        fov:cam?.fov??null,
        mode:this.editor.viewModeController?.mode??'player',
      },
      lightingState:{
        hour:this.editor.dayNightCycle?.hour??null,
        weatherMode:this.editor.weatherSettings?.weatherMode??'off',
        weatherIntensity:this.editor.weatherSettings?.weatherIntensity??0,
      },
      qualityProfile:{
        postPreset:this.editor.terrainView?.postProcessing?.settings?.preset??null,
        renderPath:this.editor.terrainView?.activeRenderPath??'unknown',
        contactOcclusion:this.editor.terrainView?.godRays?.getSettings?.().contactOcclusionEnabled??false,
      },
      render:stats?{...stats,calls:callsPerFrame??stats.calls,triangles:trianglesPerFrame??stats.triangles}:null,
      memory:{
        geometryBytes:resources.geometryBytes,
        textureBytes:resources.textureBytes,
        instanceBytes:resources.instanceBytes,
        totalTrackedBytes:resources.total,
        rendererTotalBytes:resources.rendererAccounting?.totalBytes??null,
        geometries:resources.counts?.geometries??null,
        textures:resources.counts?.textures??null,
      },
    };
  }
  async measureTraversal({durationSeconds=6,minRequiredDistance=12}={}) {
    const start=performance.now();
    const deltas=[];
    const gpuWindow = new GpuVisualSampleWindow(this.gpuProfiler);
    let last=start;
    const origin=this.editor.terrainView.floatingOrigin;
    const posOf=()=>{
      const s=this.editor.playerController.state;
      const c=origin.toCanonical(s.x,s.z);
      return {x:Number(c.x.toFixed(2)),y:Number(s.y.toFixed(2)),z:Number(c.z.toFixed(2))};
    };
    const startPosition=posOf();
    const compileBefore=this.editor.assetStartupTelemetry?.getSnapshot?.()?.shaderCompileMs??0;
    this.editor.playerController.setHarnessActive(true);
    this.editor.playerController.setHarnessKeys(['KeyW']);
    try {
      while(performance.now()-start<durationSeconds*1000&&!this.disposed) {
        await frame();
        const now=performance.now();
        deltas.push(now-last);
        gpuWindow.observe();
        last=now;
      }
    } finally {
      this.editor.playerController.setHarnessKeys([]);
    }
    const endPosition=posOf();
    const distanceTravelled=Number(Math.hypot(endPosition.x-startPosition.x,endPosition.z-startPosition.z).toFixed(2));
    const compileAfter=this.editor.assetStartupTelemetry?.getSnapshot?.()?.shaderCompileMs??0;
    const sorted=[...deltas].sort((a,b)=>a-b);
    const pct=(p)=>sorted.length?Number(sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))].toFixed(2)):null;
    const avgFrameMs=deltas.length?deltas.reduce((s,v)=>s+v,0)/deltas.length:null;
    const resources=trackedWorldResources(this.editor);
    return {
      durationSeconds,
      frames:deltas.length,
      startPosition,
      endPosition,
      distanceTravelled,
      minRequiredDistance,
      blocked:distanceTravelled<minRequiredDistance,
      avgFrameMs:avgFrameMs!==null?Number(avgFrameMs.toFixed(2)):null,
      p50FrameMs:pct(0.5),
      p95FrameMs:pct(0.95),
      p99FrameMs:pct(0.99),
      maxFrameMs:sorted.length?Number(sorted.at(-1).toFixed(2)):null,
      hitchCount:deltas.filter(dt=>dt>33.33).length,
      longFrameCount:deltas.filter(dt=>dt>50).length,
      shaderCompileDeltaMs:Number(Math.max(0,compileAfter-compileBefore).toFixed(2)),
      fps:avgFrameMs&&avgFrameMs>0?Number((1000/avgFrameMs).toFixed(1)):null,
      ...gpuWindow.summary(),
      memoryTotalTrackedBytes:resources.total,
    };
  }
  async syntheticIdentity() {
    const {visualSyntheticIdentity}=await import('./WorldVisualSynthetic.js');return visualSyntheticIdentity(this.editor);
  }
  async syntheticResidency() {
    const {visualSyntheticResidency}=await import('./WorldVisualSynthetic.js');return visualSyntheticResidency(this.editor);
  }
  async cut(pose) {
    this.layers.restore();
    this.preparedMotion=null;this.motion?.stop(new Error('Visual motion interrupted by a camera cut.'));
    this.editor.playerController.setHarnessActive(true);
    const result=await this.editor.cameraCutCoordinator.cut(pose);
    if(pose.fov) {this.editor.viewModeController.camera.fov=pose.fov;this.editor.viewModeController.camera.updateProjectionMatrix();}
    if(result.cancelled) throw new Error('Visual camera cut superseded.');
    return this.diagnostics();
  }
  readiness() {
    const e=this.editor, terrain=e.terrainView.getStreamingStatus(), scenery=e.stylizedSurface.getPreparationStatus();
    // A fly camera has no collision consumer and the disabled player never updates its owner, so
    // (as CameraCutCoordinator) only a player pose waits on collision; a world load left it unset.
    const collisionRequired=e.viewModeController?.mode!==PLAYER_MODE_FLY;
    const collision=!collisionRequired || e.playerController.getStatus().collision.ready;
    const construction=!(PerfCounters.get('constructionQueueDepth')>0);
    const reflections=e.stylizedSurface.reflections?.getPreparationStatus?.(e.viewModeController.camera,e.stylizedSurface)??{ready:true,required:false};
    const residency = e.terrainView.interiorResidency, frame = residency?.state;
    return {ready:(!frame || Boolean(frame.patch && residency.handoff.settled)) && terrain.loading===0 && terrain.pendingCommits===0 && scenery.ready && collision && construction && reflections.ready,
      terrain,scenery,collision,collisionRequired,construction,reflections};
  }
  setCaptureUi(hidden) {
    if(this.editor.hudVisibility) return this.editor.hudVisibility.setCapture(hidden);
    // VQ-03 capture roots; VQ-11 supplies the public controller and input policy.
    for(const root of document.querySelectorAll('[data-capture-ui]')) root.style.visibility=hidden?'hidden':'';
    return true;
  }
  diagnostics() {
    const e=this.editor, camera=e.viewModeController.camera, origin=e.terrainView.floatingOrigin;
    const canonical=origin.toCanonical(camera.position.x,camera.position.z);
    const cell=e.terrainView.worldStore.tileSize;
    const placements={};
    for(const name of ['tree','rock','bush']) {
      const view=e.stylizedSurface[`${name}View`];
      const values=name==='tree'?[...(view?.manifestStore?.cache.values()??[])].flatMap(entry=>entry.placements??[]):view?.placements??[];
      placements[name]=values.map(p=>p.stableId??`${p.x}:${p.z}`).sort();
    }
    return {canonical,origin:origin.getState(),camera:camera.position.toArray(),yaw:e.playerController.yaw,pitch:e.playerController.pitch,
      assetIntegrity:treeImpostorIntegrity(e.stylizedSurface.treeView),
      actualBiomeId:e.terrainView.worldStore.getTile(Math.floor(canonical.x/cell),Math.floor(-canonical.z/cell)),
      readiness:this.readiness(),interiorConstruction:this.interiorConstructionStatus(),interiorStreaming:this.interiorStreamingStatus(),placements,preparationDetail:worldVisualPreparation(e),preparationJobs:Object.fromEntries([
        ...['grass','flower','tree','rock','bush','detail'].map(name=>[name,e.stylizedSurface[`${name}BuildQueue`]]),
        ['treeManifest',e.stylizedSurface.treeView?.manifestStore?.queue],['rockManifest',e.stylizedSurface.rockView?.manifestStore?.queue],
      ].map(([name,queue])=>[name,queue?.getDiagnostics({includeJobs:true})??null])),resources:trackedWorldResources(e),counters:PerfCounters.snapshot(),
      sky:e.skyLooks?.current,wind:e.worldWind?.getState?.()??(e.worldWind?{
        time:e.worldWind.time,directionDegrees:e.worldWind.directionDegrees,intensity:e.worldWind.intensity,
        centerCanonical:{...e.worldWind.centerCanonical},params:{...e.worldWind.params}}:null),weather:{...e.weatherSettings},
      renderPath:e.terrainView.activeRenderPath??'unknown',finishApplications:e.terrainView.finishApplications??0,
      contactOcclusion:e.terrainView.godRays?.getSettings?.().contactOcclusionEnabled??false,
      buildingWetness:e.surfaceWetness?.buildingValues.toArray()??null,
      environment:{loaded:!!e.terrainView.scene.environment,intensity:e.terrainView.scene.environmentIntensity},
      waterReflections:e.stylizedSurface.reflections?.getDiagnostics?.()??null,
      backend:e.terrainView.rendererBackendStatus?.mode,clock:{hour:e.dayNightCycle?.hour,paused:e.dayNightCycle?.paused}};
  }
  // The load stays boosted until everything reports ready, then ends: readiness itself covers the draw
  // queue. Ready must hold 60 frames and a second, which spans the 500 ms variant rescan at any frame rate.
  // A settle in which nothing at all changes for `stallMs` is stuck, and fails without waiting out the timeout.
  async settle({minimumMs=0,timeoutMs=120000,stallMs=60000}={}) {
    const start=performance.now(),progress=new SettleProgress({stallMs});let readyFrames=0,readySince=0,last,stalled=false;
    const draws=this.editor.drawPreparation;
    const firstReadyMs={}, counterStart=Object.fromEntries(SETTLE_TIMING_COUNTERS.map(name=>[name,PerfCounters.get(name)]));
    const timing=elapsed=>({waitedMs:elapsed,loadingBoost:this.editor.drawPreparation?.loading??null,
      ...Object.fromEntries(SETTLE_TIMING_COUNTERS.map(name=>[name,PerfCounters.get(name)-counterStart[name]]))});
    while(performance.now()-start<timeoutMs && !this.disposed) {
      await frame(); last=this.readiness();
      const elapsed=performance.now()-start;
      const dependencies={terrain:last.terrain.loading===0 && last.terrain.pendingCommits===0,
        farTerrain:last.scenery.farTerrain?.ready??true, scenery:last.scenery.ready,
        collision:last.collision, construction:last.construction, reflection:last.reflections.ready};
      for(const [name,ready] of Object.entries(dependencies)) {
        if(ready && firstReadyMs[name]===undefined) firstReadyMs[name]=elapsed;
      }
      // Reflections are captured after a drawn frame, so once only they are missing every frame is drawn.
      this.settling=Object.entries(dependencies).some(([name,ready])=>!ready && name!=='reflection');
      if(last.ready) draws?.endLoading?.(); else draws?.holdLoading?.();
      readyFrames=elapsed>=minimumMs && last.ready?readyFrames+1:0;
      if(readyFrames===1) readySince=elapsed;
      if(readyFrames>=60 && elapsed-readySince>=1000) return {waitedMs:elapsed,readyFrames,firstReadyMs,timing:timing(elapsed),...last};
      stalled=!last.ready && progress.update(elapsed,()=>settleProgressDigest(last,PerfCounters.get('streamedDrawsPrepared')));
      if(stalled) break;
    }
    this.settling=false;
    const why=stalled?` (no progress for ${Math.round(stallMs/1000)} s; waiting on ${settleBlockers(last).join(', ')||'an unnamed gate'})`:'';
    throw new Error(`Visual scenery did not settle${why}: ${JSON.stringify({ ...last, firstReadyMs, timing: timing(performance.now()-start) })}`);
  }
  /** Derived-cache totals so far, or null where the cache is off. */
  cacheStats() {
    const stats=globalThis.window?.__derivedCache?.getStats();
    if(!stats?.enabled) return null;
    const {requests,memoryHits,persistentHits,misses,writes,hitRate}=stats.metrics.totals;
    return {requests,memoryHits,persistentHits,misses,writes,hitRate};
  }
  setLighting(options) { return setReviewLighting(this.editor, options); }
  setWaterTime(seconds = null) { setWaterTimeOverride(seconds); }
  findBiomeSurfacePose(tileId, options) {
    const store=this.editor.terrainView.worldStore;
    return findBiomeSurfacePose(store.generator,store.tileSize??this.editor.config.map.tileSize,tileId,options);
  }
  /** A saved biome pose still inside its biome (the look harness's pose cache). */
  biomeSurfacePoseHolds(tileId, pose) {
    const store=this.editor.terrainView.worldStore;
    return biomeSurfacePoseHolds(store.generator,store.tileSize??this.editor.config.map.tileSize,tileId,pose);
  }
  stageSurfaceDemo(options) { return stageSurfaceDemo(this.editor, options); }
  findCanopyPose(options) { return findCanopyPose(this.editor, options); }
  habitatAt(x, z) { return habitatAt(this.editor, x, z); }
  holdStagedGrass() { holdStagedGrass(); }
  liveDryHeading(awayFrom, fallback) { return liveDryHeading(this.editor, awayFrom, fallback); }
  /** The player's own body (and its shadow) out of a capture, or back. */
  setAvatarVisible(visible) {
    const view=this.editor.characterView;if(!view)return false;
    view.captureHidden=!visible;view.setVisible(visible);return true;
  }
  /** Where and when this view is: enough to come back to it with `goTo`. */
  stamp() { return worldVisualStamp(this.editor,this.world); }
  stampLines() { return formatWorldVisualStamp(this.stamp(),this.source); }
  /** Back to a stamped view: its world, clock and weather, then the camera. */
  async goTo({world='procedural',mode='player',x,z,heightAboveGround=1.7,yaw=0,pitch=0,fov,hour=12,day,weather='off',weatherIntensity=1}) {
    if(world!==this.world) {
      if(world==='ilondar')await this.loadWorld(world);
      else if(world==='synthetic')await this.loadSynthetic();
      else if(world==='wsc')await this.loadWscFixture();
      else throw new Error(`Reload the page to return to the ${world} world.`);
    }
    await this.setLighting({hour,day,weather,weatherIntensity});
    await this.cut({mode,x,z,heightAboveGround:mode==='fly'?heightAboveGround:1.7,yaw,pitch,fov});
    await this.settle({minimumMs:6000});
    await this.settleLighting();
    return this.stamp();
  }
  look({yaw,pitch}) { this.editor.playerController.setPose({yaw,pitch}); return this.diagnostics(); }
  neighborhood() { return worldVisualNeighborhood(this.editor); }
  vegetation(options) { return worldVisualVegetation(this.editor, options); }
  setLayers(values) { return this.layers.set(values); }
  async prepareMotion({startPose,cameraMode='first-person',sequenceId='walk-sprint-turn-v1'}) {
    if(sequenceId!=='walk-sprint-turn-v1'||!['first-person','third-person'].includes(cameraMode)) throw new Error('Invalid visual motion sequence.');
    await this.cut(startPose);await this.settle();
    const e=this.editor,view=e.viewModeController;
    const wantThird=cameraMode==='third-person';
    if(view.isThirdPerson!==wantThird&&!view.toggleCameraView())throw new Error('Requested motion camera is unavailable.');
    view.thirdPersonCamera?.reset();
    const readiness=await this.settle({minimumMs:0});
    this.preparedMotion={startPose,cameraMode,sequenceId};
    return {readiness,diagnostics:this.diagnostics()};
  }
  async runMotion(options) {
    const {prepared=false,startPose:requestedPose,cameraMode:requestedMode='first-person',sequenceId:requestedSequence='walk-sprint-turn-v1'}=options;
    const request={startPose:requestedPose,cameraMode:requestedMode,sequenceId:requestedSequence};
    if(!prepared)await this.prepareMotion(request);
    const {startPose,cameraMode,sequenceId}=this.preparedMotion??{};
    if(!startPose||JSON.stringify(request)!==JSON.stringify({startPose,cameraMode,sequenceId}))throw new Error('Motion recording needs the same fully prepared request.');
    const e=this.editor,view=e.viewModeController,canonical=e.terrainView.floatingOrigin.toCanonical(e.playerController.state.x,e.playerController.state.z);
    if(!this.readiness().ready||view.isThirdPerson!==(cameraMode==='third-person')||Math.hypot(canonical.x-startPose.x,canonical.z-startPose.z)>.01)throw new Error('Motion preparation became stale.');
    this.preparedMotion=null;
    e.playerController.speedMode.pinSpeeds(QA_MOVEMENT_SPEEDS);
    const motion=new WorldVisualMotion(e,{startPose,cameraMode,readiness:()=>this.readiness()});
    this.motion=motion;
    try{return await motion.finished;}finally{if(this.motion===motion)this.motion=null;e.playerController.setHarnessKeys([]);e.playerController.speedMode.pinSpeeds(null);}
  }
  setVegetationLabTime(seconds = null) {
    if(this.disposed)throw new Error('Visual QA is disposed.');
    setVegetationVisualTime(seconds);
    setWaterTimeOverride(seconds);
    return vegetationVisualTimeOverride();
  }
  /**
   * Hold the vegetation and water clocks at `seconds` the same way every run: forget the motion so
   * far (ambient drift and fades, spindrift, breaker foam, coastal swash), replay the last
   * `replaySeconds` on a fixed 1/60 s step, then hold. A plain freeze kept whatever those had when
   * it fell, so coast foam and drifting mist differed between runs of one commit (2026-12-19).
   */
  async replayVisualTime(seconds,{replaySeconds=4,step=1/60}={}) {
    if(this.disposed)throw new Error('Visual QA is disposed.');
    if(!Number.isFinite(seconds)||!(replaySeconds>=0)||!(step>0))throw new Error('Invalid visual replay.');
    const e=this.editor,start=Math.max(0,seconds-replaySeconds);
    e.worldAmbience?.system?.restartVisualHistory?.(start);
    e.stylizedSurface?.oceanFft?.restartVisualHistory?.();
    e.terrainView?.coastalSwash?.restartVisualHistory?.();
    const frames=Math.round((seconds-start)/step);
    for(let index=0;index<=frames&&!this.disposed;index+=1) {
      const t=Math.min(seconds,start+index*step);
      setVegetationVisualTime(t);setWaterTimeOverride(t);
      await frame();
    }
    return this.setVegetationLabTime(seconds);
  }
  vegetationLabTime() {return vegetationVisualTimeOverride();}
  setVegetationLabParameters(values = null) {
    if(this.disposed)throw new Error('Visual QA is disposed.');
    setFoliageVisualOverride(values);
    return foliageVisualState();
  }
  vegetationLabParameters() {return foliageVisualState();}
  /** Effective vegetation response arm, digest, live consumers and uniforms (plan V00). */
  vegetationResponse() {return vegetationResponseState();}
  setVegetationResponseParameters(values = null) {
    if(this.disposed)throw new Error('Visual QA is disposed.');
    setVegetationResponseOverride(values);
    return vegetationResponseState();
  }
  refreshVegetationLabShadows() {return refreshVegetationLabShadows(this.editor);}
  vegetationLabRenderState() {return vegetationLabRenderState(this.editor);}
  setVegetationGraphMode(mode = 'baseline') {
    validateVegetationGraphMode(mode);
    if (mode !== 'baseline' && this.visualDiagnostics.getMode() !== 'D00') {
      throw new Error('Structural vegetation experiments require normal rendering.');
    }
    this.vegetationGraph ??= new VegetationGraphExperiment();
    const state = this.vegetationGraph.setMode(this.editor.terrainView.scene, mode);
    if (mode !== 'baseline' && !state.affectedMaterials) {
      this.vegetationGraph.restore();
      throw new Error('No resident foliage materials support this graph experiment.');
    }
    return state;
  }
  syncVegetationGraph() {
    this.vegetationGraph?.sync(this.editor.terrainView.scene);
  }
  applyVegetationLabVariant(values, graphMode = 'baseline') {
    if(this.disposed)throw new Error('Visual QA is disposed.');
    validateVegetationGraphMode(graphMode);
    this.setVegetationLabParameters(values);
    const graph = this.setVegetationGraphMode(graphMode);
    return {graph, resetCount:resetVegetationLabHistory(this.editor), frameSerial:this.visualFrameSerial??0};
  }
  vegetationLabCaptureState() {
    const d = this.diagnostics(), camera = this.editor.viewModeController.camera;
    return {
      ready: d.readiness.ready, assetsReady: d.assetIntegrity.ready, clock: d.clock,
      position: [d.canonical.x, camera.position.y, d.canonical.z],
      quaternion: camera.quaternion.toArray(), fov: camera.fov, biome: d.actualBiomeId,
      placements: d.placements, backend: d.backend, sky: d.sky, weather: d.weather,
      wind: d.wind, resources: d.resources, render: this.renderStats(),
      parameters: this.vegetationLabParameters(), animationSeconds: this.vegetationLabTime(),
      renderState: this.vegetationLabRenderState(),
      graph: this.vegetationGraph?.state() ?? {mode:'baseline',generation:0,affectedMaterials:0},
    };
  }
  captureVegetationLabFrame(values, {frames, timeoutMs, graphMode = 'baseline'}) {
    if (this.disposed) throw new Error('Visual QA is disposed.');
    this.vegetationFrameCapture ??= new VegetationFrameCapture();
    if (this.vegetationFrameCapture.pending) throw new Error('Frame capture already pending.');
    const applied = this.applyVegetationLabVariant(values, graphMode);
    return this.vegetationFrameCapture.arm({
      serial: applied.frameSerial, frames, timeoutMs,
      read: () => {
        const renderer = this.editor.terrainView.renderer;
        return { canvas: renderer.domElement, queue: renderer.backend?.device?.queue,
          state: this.vegetationLabCaptureState() };
      },
    }).then(capture => ({ ...capture, applied }));
  }
  async waitVegetationLabFrames({frames=8,timeoutMs=30000}={}) {
    if(!Number.isInteger(frames)||frames<1||frames>120||!Number.isFinite(timeoutMs)||timeoutMs<=0)throw new Error('Invalid visual frame budget.');
    const start=performance.now(),initial=this.visualFrameSerial??0;
    while(!this.disposed&&(this.visualFrameSerial??0)-initial<frames) {
      if(performance.now()-start>timeoutMs)throw new Error('Visual frame fence timed out.');
      await frame();
    }
    if(this.disposed)throw new Error('Visual QA disposed during frame fence.');
    const queue=this.editor.terrainView.renderer.backend?.device?.queue;
    if(!queue?.onSubmittedWorkDone)throw new Error('Hardware GPU queue fence unavailable.');
    let timer;
    try {
      await Promise.race([queue.onSubmittedWorkDone(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Visual GPU fence timed out.')),timeoutMs);})]);
    } finally {clearTimeout(timer);}
    return {frames:(this.visualFrameSerial??0)-initial,wallMs:performance.now()-start};
  }
  beforeMovement(timestamp) {this.motion?.beforeMovement(timestamp);this.partitionFlight?.beforeMovement();}
  afterFrame(timestamp,wetnessDeltaSeconds) {
    this.visualFrameSerial=(this.visualFrameSerial??0)+1;
    this.weatherSimulationSeconds+=Math.max(0,wetnessDeltaSeconds);
    this.motion?.afterFrame(timestamp);
    this.partitionFlight?.afterFrame(timestamp);
    this.vegetationFrameCapture?.afterFrame(this.visualFrameSerial, timestamp);
  }
  /**
   * Ground weather at the steady state of the shot's own weather: wetness for its rain, snow and
   * sand lying for its storm, the GPU fields redrawn — the `?stormSnap=1` look, for a frame or two.
   * Called before each look shot, so a shot no longer inherits the rain of the shots before it (a
   * snow view carried wetness 0.86 from two rain views and drew a mist band a fresh page did not,
   * 2026-12-19), nor depends on how long its scenery took to stream. A cover held for QA stays held.
   */
  async resetWeatherState() {
    const e=this.editor;
    if(!e.requestWeatherSnap)return null;
    e.requestWeatherSnap(2);
    e.wetnessField?.settle?.();e.snowField?.settle?.();
    await frame();await frame();await frame();
    return {wetness:e.surfaceWetness?.value??null,snowCover:e.snowCover?.value??null,sandCover:e.sandCover?.value??null};
  }
  async warmWeather(seconds=20) {
    const start=this.weatherSimulationSeconds,wall=performance.now();
    while(this.weatherSimulationSeconds-start<seconds&&!this.disposed) {
      if(performance.now()-wall>120000)throw new Error('Weather simulation did not advance.');
      await frame();
    }
    return {simulationSeconds:this.weatherSimulationSeconds-start,wetness:this.editor.surfaceWetness.value,wallMs:performance.now()-wall};
  }
  async settleLighting({timeoutMs=120000}={}) {
    const start=performance.now(),settle={anchor:null,frames:0,drift:Infinity};let stableFrames=0,maximumChange=Infinity;
    while(performance.now()-start<timeoutMs&&!this.disposed) {
      await frame();const current=staticLightingComponents(this.editor);stableFrames=stepLightingSettle(settle,current);maximumChange=settle.drift;
      // The offshore FFT spectrum is part of the look: finish its weather transition too.
      if(stableFrames>=60){this.editor.stylizedSurface?.oceanFft?.settleWeather();this.editor.snowField?.settle();this.editor.wetnessField?.settle();await frame();return {stableFrames,maximumChange,components:current,wallMs:performance.now()-start};}
    }
    throw new Error('Static sky, lights and fog failed to converge.');
  }

  dispose() {this.partitionFlight?.stop(new Error('Visual flight disposed.'));this.vegetationFixture?.dispose();this.vegetationFixture=null;this.vegetationGraph?.restore();this.vegetationFrameCapture?.cancel();setVegetationVisualTime(null);setFoliageVisualOverride(null);this.visualDiagnostics?.dispose();this.layers.restore();setWaterTimeOverride(null);this.motion?.stop(new Error('Visual motion disposed.'));this.disposed=true;this.editor.playerController.setHarnessKeys([]);this.setCaptureUi(false);this.stampOverlay?.dispose();}
}
