/** Owns temporary compile proxies and protects their shared materials until settlement. */
export function createVfxPrecompiler({ meshes, createScene, createProxy, warn = console.warn }) {
  let pending = null;
  let closed = false;

  const isCurrent = (renderer, backend, device) => !closed && !renderer._isDeviceLost
    && (!backend || renderer.backend === backend)
    && (!device || renderer.backend?.device === device);

  async function run(renderer, camera, backend, device) {
    const proxies = [];
    let compileScene;
    try {
      if (!isCurrent(renderer, backend, device)) return false;
      compileScene = createScene();
      for (const mesh of meshes) {
        const proxy = createProxy(mesh);
        proxies.push(proxy);
        compileScene.add(proxy);
      }
      await renderer.compileAsync(compileScene, camera);
      return isCurrent(renderer, backend, device);
    } catch (error) {
      warn('[vfx] Particle pipeline precompile failed; first cast may hitch.', error);
      return false;
    } finally {
      for (const proxy of proxies) {
        for (const cleanup of [
          () => compileScene.remove(proxy),
          () => proxy.dispatchEvent({ type: 'dispose' }),
          () => proxy.geometry.dispose(),
        ]) {
          try { cleanup(); }
          catch (error) { warn('[vfx] Compile proxy cleanup failed.', error); }
        }
      }
    }
  }

  function compile(renderer, camera) {
    if (closed || typeof renderer?.compileAsync !== 'function') return Promise.resolve(false);
    const backend = renderer.backend;
    const device = backend?.device;
    if (pending) {
      return pending.renderer === renderer && pending.camera === camera
        && pending.backend === backend && pending.device === device
        ? pending.promise : Promise.resolve(false);
    }
    const job = { renderer, camera, backend, device, promise: null };
    job.promise = Promise.resolve().then(() => run(renderer, camera, backend, device));
    pending = job;
    const finish = () => { if (pending === job) pending = null; };
    job.promise.then(finish, finish);
    return job.promise;
  }

  function close(retire) {
    if (closed) return;
    closed = true;
    if (!pending) {
      retire();
      return;
    }
    const finish = () => {
      try { retire(); }
      catch (error) { warn('[vfx] Deferred resource disposal failed.', error); }
    };
    pending.promise.then(finish, finish);
  }

  return { compile, close };
}
