/** r187 resolves compilation promises even when a backend pipeline reports an error. */
export async function compileComputePipelines(renderer, nodes) {
  const backend = renderer.backend;
  if (!backend?.isWebGPUBackend || typeof renderer.compileComputeAsync !== 'function'
      || typeof renderer._pipelines?.get !== 'function' || typeof backend.get !== 'function') {
    throw new Error('Async compute compilation is not supported by this renderer.');
  }
  if (!nodes.length) return;
  await renderer.compileComputeAsync(nodes);
  if (renderer.backend !== backend || renderer._isDeviceLost) throw new Error('Compute renderer changed during compilation.');
  for (const node of nodes) {
    const pipeline = renderer._pipelines.get(node)?.pipeline;
    const gpu = pipeline ? backend.get(pipeline) : null;
    if (!gpu?.pipeline || gpu.error) throw new Error(`Compute pipeline not ready: ${node.name ?? 'unnamed'}.`);
  }
}
