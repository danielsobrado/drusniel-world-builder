/**
 * Lightweight WebGPU shader and pipeline complexity profiler (P0).
 * Wraps a GPUDevice's createShaderModule and create*Pipeline[Async] methods when
 * enabled (?shaderProfile=1 or ?profile=1) to measure WGSL size, structural
 * complexity, duplicate shader/pipeline hashes, and compilation timings.
 */

export function fnv1a32(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function analyzeWgslSource(code) {
  if (typeof code !== 'string' || code.length === 0) {
    return { bytes: 0, fnCount: 0, textureSampleCount: 0, varCount: 0, sourceHash: '00000000' };
  }
  const fnMatches = code.match(/\bfn\s+[A-Za-z_]\w*\s*\(/g);
  const sampleMatches = code.match(/\btexture(?:Sample\w*|Load|Gather\w*)\s*\(/g);
  const varMatches = code.match(/\b(?:var|let)\b/g);
  return {
    bytes: code.length,
    fnCount: fnMatches ? fnMatches.length : 0,
    textureSampleCount: sampleMatches ? sampleMatches.length : 0,
    varCount: varMatches ? varMatches.length : 0,
    sourceHash: fnv1a32(code),
  };
}

function hashRenderPipelineDescriptor(descriptor, moduleHashes) {
  const vertexHash = moduleHashes.get(descriptor?.vertex?.module) ?? 'none';
  const vertexEntry = descriptor?.vertex?.entryPoint ?? '';
  const fragmentHash = descriptor?.fragment ? (moduleHashes.get(descriptor.fragment.module) ?? 'none') : 'none';
  const fragmentEntry = descriptor?.fragment?.entryPoint ?? '';
  const targets = (descriptor?.fragment?.targets ?? [])
    .map((target) => (target ? `${target.format ?? ''}:${target.writeMask ?? 15}:${Boolean(target.blend)}` : 'null'))
    .join(',');
  const depth = descriptor?.depthStencil
    ? `${descriptor.depthStencil.format ?? ''}:${Boolean(descriptor.depthStencil.depthWriteEnabled)}:${descriptor.depthStencil.depthCompare ?? ''}`
    : 'none';
  const primitive = descriptor?.primitive
    ? `${descriptor.primitive.topology ?? 'triangle-list'}:${descriptor.primitive.cullMode ?? 'none'}`
    : 'default';
  const multisample = descriptor?.multisample?.count ?? 1;
  return fnv1a32(`render|${vertexHash}:${vertexEntry}|${fragmentHash}:${fragmentEntry}|${targets}|${depth}|${primitive}|${multisample}`);
}

function hashComputePipelineDescriptor(descriptor, moduleHashes) {
  const computeHash = moduleHashes.get(descriptor?.compute?.module) ?? 'none';
  const computeEntry = descriptor?.compute?.entryPoint ?? '';
  return fnv1a32(`compute|${computeHash}:${computeEntry}`);
}

export function createShaderComplexityProfiler({ now = () => performance.now(), retainSources = true } = {}) {
  const modules = [];
  const pipelines = [];
  const moduleHashes = new WeakMap();
  const moduleMeta = new WeakMap();
  const sourcesByHash = new Map();
  let attachedDevice = null;
  let originals = null;

  function recordModule(descriptor, result, createMs) {
    const code = typeof descriptor?.code === 'string' ? descriptor.code : '';
    const metrics = analyzeWgslSource(code);
    const entry = {
      index: modules.length,
      label: descriptor?.label || '',
      ...metrics,
      createMs: Number(createMs.toFixed(3)),
      createdAtMs: Number(now().toFixed(1)),
    };
    modules.push(entry);
    if (result && typeof result === 'object') {
      moduleHashes.set(result, metrics.sourceHash);
      moduleMeta.set(result, entry);
    }
    if (retainSources && !sourcesByHash.has(metrics.sourceHash)) {
      sourcesByHash.set(metrics.sourceHash, code);
    }
    return entry;
  }

  function recordPipeline(kind, descriptor, submitMs, promise = null) {
    const isCompute = kind.startsWith('compute');
    const descriptorHash = isCompute
      ? hashComputePipelineDescriptor(descriptor, moduleHashes)
      : hashRenderPipelineDescriptor(descriptor, moduleHashes);
    const vertexMeta = !isCompute && descriptor?.vertex?.module ? moduleMeta.get(descriptor.vertex.module) : null;
    const fragmentMeta = !isCompute && descriptor?.fragment?.module ? moduleMeta.get(descriptor.fragment.module) : null;
    const computeMeta = isCompute && descriptor?.compute?.module ? moduleMeta.get(descriptor.compute.module) : null;
    const entry = {
      index: pipelines.length,
      kind,
      label: descriptor?.label || '',
      descriptorHash,
      vertexBytes: vertexMeta?.bytes ?? 0,
      fragmentBytes: fragmentMeta?.bytes ?? 0,
      computeBytes: computeMeta?.bytes ?? 0,
      vertexHash: vertexMeta?.sourceHash ?? null,
      fragmentHash: fragmentMeta?.sourceHash ?? null,
      computeHash: computeMeta?.sourceHash ?? null,
      submitMs: Number(submitMs.toFixed(3)),
      completeMs: promise ? null : Number(submitMs.toFixed(3)),
      createdAtMs: Number(now().toFixed(1)),
    };
    pipelines.push(entry);
    if (promise && typeof promise.then === 'function') {
      const start = now() - submitMs;
      promise.then(
        () => { entry.completeMs = Number((now() - start).toFixed(3)); },
        () => { entry.completeMs = Number((now() - start).toFixed(3)); },
      );
    }
    return entry;
  }

  function attach(device) {
    if (!device || attachedDevice === device) return false;
    detach();
    attachedDevice = device;
    originals = {
      createShaderModule: device.createShaderModule?.bind(device),
      createRenderPipeline: device.createRenderPipeline?.bind(device),
      createRenderPipelineAsync: device.createRenderPipelineAsync?.bind(device),
      createComputePipeline: device.createComputePipeline?.bind(device),
      createComputePipelineAsync: device.createComputePipelineAsync?.bind(device),
    };
    if (originals.createShaderModule) {
      device.createShaderModule = (descriptor) => {
        const start = now();
        const result = originals.createShaderModule(descriptor);
        recordModule(descriptor, result, now() - start);
        return result;
      };
    }
    if (originals.createRenderPipeline) {
      device.createRenderPipeline = (descriptor) => {
        const start = now();
        const result = originals.createRenderPipeline(descriptor);
        recordPipeline('render-sync', descriptor, now() - start);
        return result;
      };
    }
    if (originals.createRenderPipelineAsync) {
      device.createRenderPipelineAsync = (descriptor) => {
        const start = now();
        const promise = originals.createRenderPipelineAsync(descriptor);
        recordPipeline('render-async', descriptor, now() - start, promise);
        return promise;
      };
    }
    if (originals.createComputePipeline) {
      device.createComputePipeline = (descriptor) => {
        const start = now();
        const result = originals.createComputePipeline(descriptor);
        recordPipeline('compute-sync', descriptor, now() - start);
        return result;
      };
    }
    if (originals.createComputePipelineAsync) {
      device.createComputePipelineAsync = (descriptor) => {
        const start = now();
        const promise = originals.createComputePipelineAsync(descriptor);
        recordPipeline('compute-async', descriptor, now() - start, promise);
        return promise;
      };
    }
    return true;
  }

  function detach() {
    if (!attachedDevice || !originals) return;
    for (const [key, fn] of Object.entries(originals)) {
      if (fn) delete attachedDevice[key];
    }
    attachedDevice = null;
    originals = null;
  }

  function getReport({ topN = 15 } = {}) {
    const uniqueShaderHashes = new Set();
    let duplicateShaderCount = 0;
    let totalWgslBytes = 0;
    let totalModuleCreateMs = 0;
    for (const mod of modules) {
      totalWgslBytes += mod.bytes;
      totalModuleCreateMs += mod.createMs;
      if (uniqueShaderHashes.has(mod.sourceHash)) duplicateShaderCount += 1;
      else uniqueShaderHashes.add(mod.sourceHash);
    }

    const pipelineHashCounts = new Map();
    const byKind = { 'render-sync': 0, 'render-async': 0, 'compute-sync': 0, 'compute-async': 0 };
    let totalPipelineSubmitMs = 0;
    let maxAsyncCompleteMs = 0;
    for (const pipe of pipelines) {
      byKind[pipe.kind] = (byKind[pipe.kind] ?? 0) + 1;
      totalPipelineSubmitMs += pipe.submitMs;
      if (pipe.kind.endsWith('-async') && typeof pipe.completeMs === 'number' && pipe.completeMs > maxAsyncCompleteMs) {
        maxAsyncCompleteMs = pipe.completeMs;
      }
      pipelineHashCounts.set(pipe.descriptorHash, (pipelineHashCounts.get(pipe.descriptorHash) ?? 0) + 1);
    }
    let duplicatePipelineCount = 0;
    const duplicatePipelineGroups = [];
    for (const [hash, count] of pipelineHashCounts.entries()) {
      if (count > 1) {
        duplicatePipelineCount += count - 1;
        duplicatePipelineGroups.push({ descriptorHash: hash, count });
      }
    }
    duplicatePipelineGroups.sort((a, b) => b.count - a.count);

    const largestShaders = [...modules]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, topN);

    const slowestPipelines = [...pipelines]
      .sort((a, b) => (b.completeMs ?? b.submitMs) - (a.completeMs ?? a.submitMs))
      .slice(0, topN);

    return {
      shaderModules: modules.length,
      uniqueShaderModules: uniqueShaderHashes.size,
      duplicateShaderModules: duplicateShaderCount,
      totalWgslBytes,
      totalModuleCreateMs: Number(totalModuleCreateMs.toFixed(2)),
      pipelines: pipelines.length,
      uniquePipelines: pipelineHashCounts.size,
      duplicatePipelines: duplicatePipelineCount,
      pipelinesByKind: byKind,
      totalPipelineSubmitMs: Number(totalPipelineSubmitMs.toFixed(2)),
      maxAsyncCompleteMs: Number(maxAsyncCompleteMs.toFixed(2)),
      largestShaders,
      slowestPipelines,
      duplicatePipelineGroups: duplicatePipelineGroups.slice(0, topN),
    };
  }

  function getSource(hash) {
    return sourcesByHash.get(hash) ?? null;
  }

  return {
    attach,
    detach,
    getReport,
    getSource,
    modules,
    pipelines,
  };
}
