const queues = new WeakMap();

function assertRenderer(renderer, backend, device) {
  if (renderer.backend !== backend || backend.device !== device || renderer._isDeviceLost) {
    throw new Error('Compute renderer changed during compilation.');
  }
}

async function compile(renderer, backend, device, nodes) {
  assertRenderer(renderer, backend, device);
  await renderer.compileComputeAsync(nodes);
  assertRenderer(renderer, backend, device);
  // r187 can resolve compilation promises even when a backend pipeline reports an error.
  for (const node of nodes) {
    const pipeline = renderer._pipelines.get(node)?.pipeline;
    const gpu = pipeline ? backend.get(pipeline) : null;
    if (!gpu?.pipeline || gpu.error) throw new Error(`Compute pipeline not ready: ${node.name ?? 'unnamed'}.`);
  }
}

/** Serializes compile-only requests and coalesces overlapping nodes for one renderer/device. */
export async function compileComputePipelines(renderer, nodes) {
  const backend = renderer.backend;
  const device = backend?.device;
  if (!backend?.isWebGPUBackend || !device || typeof renderer.compileComputeAsync !== 'function'
      || typeof renderer._pipelines?.get !== 'function' || typeof backend.get !== 'function') {
    throw new Error('Async compute compilation is not supported by this renderer.');
  }
  assertRenderer(renderer, backend, device);
  const unique = [...new Set(nodes)];
  if (!unique.length) return;
  let queue = queues.get(renderer);
  if (!queue) queues.set(renderer, queue = { tail: null, pending: new Map() });
  const dependencies = new Set();
  const missing = [];
  for (const node of unique) {
    const job = queue.pending.get(node);
    if (job?.backend === backend && job.device === device) dependencies.add(job.promise);
    else missing.push(node);
  }
  if (missing.length) {
    const run = () => compile(renderer, backend, device, missing);
    const promise = queue.tail ? queue.tail.then(run, run) : run();
    const job = { backend, device, promise };
    for (const node of missing) queue.pending.set(node, job);
    queue.tail = promise;
    const finish = () => {
      for (const node of missing) if (queue.pending.get(node) === job) queue.pending.delete(node);
      if (queue.tail === promise) queue.tail = null;
    };
    promise.then(finish, finish);
    dependencies.add(promise);
  }
  // All requested jobs must settle before the caller can retire their resources.
  const results = await Promise.allSettled(dependencies);
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
  assertRenderer(renderer, backend, device);
}
