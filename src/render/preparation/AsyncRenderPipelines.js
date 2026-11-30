/**
 * Pinned Three adapter (r187). A normal render creates missing pipelines with
 * createRenderPipeline, which the GPU process compiles one at a time while the
 * main thread waits to send it more work. compileAsync compiles in parallel but
 * prepares different pipelines from a nested gameplay pass. This keeps the real
 * render and only switches how its pipelines are created. Three skips a draw
 * until its pipeline is ready, so `accepts` must not include anything visible.
 *
 * Returns promises that settle, never reject, when those pipelines finish.
 */
export function collectRenderPipelines(renderer, accepts, render) {
  const pending = [];
  const backend = renderer.backend;
  if (!backend?.isWebGPUBackend) {
    render();
    return pending;
  }
  const own = Object.hasOwn(backend, 'createRenderPipeline');
  const original = backend.createRenderPipeline;
  backend.createRenderPipeline = function (renderObject, promises = null) {
    return original.call(this, renderObject, promises ?? (accepts(renderObject) ? pending : null));
  };
  try { render(); }
  finally {
    if (own) backend.createRenderPipeline = original;
    else delete backend.createRenderPipeline;
  }
  return pending;
}
