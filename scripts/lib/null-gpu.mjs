/**
 * A WebGPU device that accepts every call and draws nothing, for a page opened by Playwright.
 *
 * The game then runs its whole frame on the processor: streaming, culling, material refreshes and draw calls are the
 * real ones, so that draws can be counted on a machine without a graphics card. Nothing is ever rendered, readbacks
 * give zeros, and the browser's own cost of passing commands to the card is missing from every time.
 *
 * Runs inside the page, before its scripts: it may use nothing from this module.
 */
export function installNullGpu() {
  const LIMITS = { maxTextureDimension1D: 16384, maxTextureDimension2D: 16384, maxTextureDimension3D: 2048,
    maxTextureArrayLayers: 2048, maxBindGroups: 4, maxBindGroupsPlusVertexBuffers: 24, maxBindingsPerBindGroup: 1000,
    maxDynamicUniformBuffersPerPipelineLayout: 10, maxDynamicStorageBuffersPerPipelineLayout: 8,
    maxSampledTexturesPerShaderStage: 48, maxSamplersPerShaderStage: 16, maxStorageBuffersPerShaderStage: 16,
    maxStorageTexturesPerShaderStage: 8, maxUniformBuffersPerShaderStage: 12, maxUniformBufferBindingSize: 65536,
    maxStorageBufferBindingSize: 2147483644, minUniformBufferOffsetAlignment: 256, minStorageBufferOffsetAlignment: 256,
    maxVertexBuffers: 8, maxBufferSize: 4294967296, maxVertexAttributes: 30, maxVertexBufferArrayStride: 2048,
    maxInterStageShaderVariables: 28, maxColorAttachments: 8, maxColorAttachmentBytesPerSample: 128,
    maxComputeWorkgroupStorageSize: 32768, maxComputeInvocationsPerWorkgroup: 1024, maxComputeWorkgroupSizeX: 1024,
    maxComputeWorkgroupSizeY: 1024, maxComputeWorkgroupSizeZ: 64, maxComputeWorkgroupsPerDimension: 65535 };
  const FEATURES = ['core-features-and-limits', 'depth-clip-control', 'depth32float-stencil8', 'texture-compression-bc',
    'indirect-first-instance', 'shader-f16', 'rg11b10ufloat-renderable', 'bgra8unorm-storage', 'float32-filterable',
    'float32-blendable', 'clip-distances', 'dual-source-blending', 'subgroups'];
  const nothing = () => {};
  const resolved = () => Promise.resolve();
  const withMethods = (names, rest = {}) => Object.assign(Object.fromEntries(names.map(name => [name, nothing])), rest);

  const buffer = ({ size, usage = 0, label = '', mappedAtCreation = false }) => {
    const ranges = new Map();
    const it = { size, usage, label, mapState: mappedAtCreation ? 'mapped' : 'unmapped', destroy: nothing,
      mapAsync: async () => { it.mapState = 'mapped'; },
      getMappedRange(offset = 0, length = size - offset) {
        const key = `${offset}:${length}`;
        if (!ranges.has(key)) ranges.set(key, new ArrayBuffer(length));
        return ranges.get(key);
      },
      unmap() { ranges.clear(); it.mapState = 'unmapped'; } };
    return it;
  };
  const texture = (descriptor) => {
    const size = Array.isArray(descriptor.size) ? descriptor.size
      : [descriptor.size.width, descriptor.size.height, descriptor.size.depthOrArrayLayers];
    return { label: descriptor.label ?? '', width: size[0], height: size[1] ?? 1, depthOrArrayLayers: size[2] ?? 1,
      mipLevelCount: descriptor.mipLevelCount ?? 1, sampleCount: descriptor.sampleCount ?? 1,
      dimension: descriptor.dimension ?? '2d', format: descriptor.format, usage: descriptor.usage,
      createView: () => ({ label: '' }), destroy: nothing };
  };
  const PASS = ['setPipeline', 'setBindGroup', 'setVertexBuffer', 'setIndexBuffer', 'draw', 'drawIndexed', 'drawIndirect',
    'drawIndexedIndirect', 'setViewport', 'setScissorRect', 'setBlendConstant', 'setStencilReference', 'beginOcclusionQuery',
    'endOcclusionQuery', 'executeBundles', 'dispatchWorkgroups', 'dispatchWorkgroupsIndirect', 'end',
    'pushDebugGroup', 'popDebugGroup', 'insertDebugMarker'];
  const pass = () => withMethods(PASS);
  const pipeline = () => ({ label: '', getBindGroupLayout: () => ({ label: '' }) });
  const device = new EventTarget();
  Object.assign(device, {
    label: '', features: new Set(FEATURES), limits: LIMITS, lost: new Promise(nothing), destroy: nothing,
    adapterInfo: { vendor: 'none', architecture: 'null-device', description: 'Null device, draws nothing' },
    queue: { label: '', submit: nothing, writeBuffer: nothing, writeTexture: nothing, copyExternalImageToTexture: nothing,
      onSubmittedWorkDone: resolved },
    createBuffer: buffer, createTexture: texture, createSampler: () => ({ label: '' }),
    createBindGroupLayout: () => ({ label: '' }), createPipelineLayout: () => ({ label: '' }),
    createBindGroup: () => ({ label: '' }),
    createShaderModule: () => ({ label: '', getCompilationInfo: async () => ({ messages: [] }) }),
    createRenderPipeline: pipeline, createComputePipeline: pipeline,
    createRenderPipelineAsync: async () => pipeline(), createComputePipelineAsync: async () => pipeline(),
    createQuerySet: ({ type, count }) => ({ label: '', type, count, destroy: nothing }),
    createRenderBundleEncoder: () => withMethods(PASS, { finish: () => ({ label: '' }) }),
    createCommandEncoder: () => withMethods(['copyBufferToBuffer', 'copyBufferToTexture', 'copyTextureToBuffer',
      'copyTextureToTexture', 'clearBuffer', 'resolveQuerySet', 'pushDebugGroup', 'popDebugGroup', 'insertDebugMarker'],
    { beginRenderPass: pass, beginComputePass: pass, finish: () => ({ label: '' }) }),
    pushErrorScope: nothing, popErrorScope: async () => null,
  });
  const adapter = { features: device.features, limits: LIMITS, info: device.adapterInfo, isFallbackAdapter: false,
    requestDevice: async () => device };
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: {
    requestAdapter: async () => adapter, getPreferredCanvasFormat: () => 'bgra8unorm',
    wgslLanguageFeatures: new Set(),
  } });
  const flags = (names) => Object.fromEntries(names.map((name, bit) => [name, 1 << bit]));
  globalThis.GPUBufferUsage ??= flags(['MAP_READ', 'MAP_WRITE', 'COPY_SRC', 'COPY_DST', 'INDEX', 'VERTEX', 'UNIFORM',
    'STORAGE', 'INDIRECT', 'QUERY_RESOLVE']);
  globalThis.GPUTextureUsage ??= flags(['COPY_SRC', 'COPY_DST', 'TEXTURE_BINDING', 'STORAGE_BINDING', 'RENDER_ATTACHMENT']);
  globalThis.GPUShaderStage ??= flags(['VERTEX', 'FRAGMENT', 'COMPUTE']);
  globalThis.GPUMapMode ??= flags(['READ', 'WRITE']);
  globalThis.GPUColorWrite ??= { ...flags(['RED', 'GREEN', 'BLUE', 'ALPHA']), ALL: 15 };

  const contexts = new WeakMap();
  for (const Canvas of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas].filter(Boolean)) {
    const native = Canvas.prototype.getContext;
    Canvas.prototype.getContext = function (type, ...rest) {
      if (type !== 'webgpu') return contexts.has(this) ? null : native.call(this, type, ...rest);
      if (!contexts.has(this)) contexts.set(this, { canvas: this, configure: nothing, unconfigure: nothing,
        getConfiguration: () => null,
        getCurrentTexture: () => texture({ size: [this.width, this.height], format: 'bgra8unorm', usage: 16 }) });
      return contexts.get(this);
    };
  }
}
