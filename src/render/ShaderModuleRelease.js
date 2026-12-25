const IDLE_MS = 10_000;

/**
 * Lets go of compiled shader modules that no pipeline is being made from.
 *
 * three keeps the `GPUShaderModule` of every program for as long as a material uses it, and the browser's graphics
 * process keeps the parsed shader for as long as the module is held: about 1.8 MB each, 2.2 GB for the 1,200 of a
 * large town. A pipeline needs its modules only while it is created. So a module is held until nothing has asked for
 * it for `idleMs`, and is made again from its source when a later pipeline shares the program.
 */
export function installShaderModuleRelease(renderer, { idleMs = IDLE_MS, now = () => performance.now(),
  schedule = setTimeout, cancel = clearTimeout } = {}) {
  const backend = renderer.backend;
  if (!backend?.isWebGPUBackend || typeof backend.createProgram !== 'function') return { stats: null, dispose() {} };
  const own = Object.hasOwn(backend, 'createProgram'), original = backend.createProgram;
  const held = new Map();
  const stats = { created: 0, remade: 0, released: 0, get held() { return held.size; } };
  let timer = null;

  function sweep() {
    timer = null;
    const before = now() - idleMs;
    for (const [stage, used] of held) {
      if (used > before) continue;
      stage.release();
      held.delete(stage);
      stats.released++;
    }
    if (held.size) timer = schedule(sweep, idleMs);
  }

  /** What three reads as a program's stage. It copies the fields with `Object.assign`, so `module` is an own getter. */
  function stageOf(program) {
    let module = null, made = false;
    const key = { release() { module = null; } };
    return {
      get module() {
        if (!module) {
          module = backend.device.createShaderModule({
            label: program.stage + (program.name ? `_${program.name}` : ''), code: program.code,
          });
          if (made) stats.remade++;
          else stats.created++;
          made = true;
        }
        held.set(key, now());
        timer ??= schedule(sweep, idleMs);
        return module;
      },
      entryPoint: 'main',
    };
  }

  const releasing = function (program) { this.get(program).module = stageOf(program); };
  backend.createProgram = releasing;
  return {
    stats,
    dispose() {
      if (timer !== null) cancel(timer);
      timer = null;
      if (backend.createProgram !== releasing) return;
      if (own) backend.createProgram = original;
      else delete backend.createProgram;
    },
  };
}
