export function resolveStreamingQaConfig(raw, fixtures, overrides = {}) {
  const config = { ...raw, ...overrides };
  for (const name of ['runs', 'cycles', 'bootTimeoutMs', 'phaseTimeoutMs', 'sampleMs']) {
    if (!Number.isSafeInteger(config[name]) || config[name] <= 0) throw new Error(`Invalid QA setting: ${name}`);
  }
  for (const name of ['width', 'height']) {
    if (!Number.isSafeInteger(config.viewport?.[name]) || config.viewport[name] <= 0) throw new Error(`Invalid viewport: ${name}`);
  }
  const { durationMs, turnMs, reverseAtMs } = config.motion ?? {};
  if (![durationMs, turnMs, reverseAtMs].every(Number.isFinite) || !(turnMs > 0 && turnMs < reverseAtMs
      && reverseAtMs < durationMs && durationMs + 1000 < config.phaseTimeoutMs)) throw new Error('Invalid motion timeline.');
  if (!Number.isFinite(config.minimumMotionMetres) || config.minimumMotionMetres <= 0) throw new Error('Invalid minimum motion.');
  if (config.rendererPressureMiB !== null && (!Number.isFinite(config.rendererPressureMiB)
      || config.rendererPressureMiB < 128 || config.rendererPressureMiB > 32768)) throw new Error('Invalid renderer pressure threshold.');
  if (!Array.isArray(config.worlds) || !config.worlds.length) throw new Error('No QA routes.');
  const poses = new Map(fixtures.poses.map(pose => [pose.id, pose]));
  const worlds = config.worlds.map(({ name, poses: ids }) => {
    if (!['procedural', 'astalor'].includes(name) || !Array.isArray(ids) || ids.length < 2) throw new Error('Invalid QA world.');
    return { name, poses: ids.map(id => {
      const pose = poses.get(id);
      if (!pose || pose.world !== name || pose.mode !== 'player'
          || ![pose.x, pose.z, pose.yaw, pose.pitch].every(Number.isFinite)) throw new Error(`Invalid QA pose: ${id}`);
      return { id, x: pose.x, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, mode: 'player', heightAboveGround: 1.7 };
    }) };
  });
  if (worlds[0].name !== 'procedural' || new Set(worlds.map(world => world.name)).size !== worlds.length) {
    throw new Error('Procedural world must be first; each world may appear once.');
  }
  return { ...config, worlds };
}

export function compareStreamingRuns(runs) {
  const comparisons = [];
  for (const off of runs.filter(run => run.partition === false)) {
    const on = runs.find(run => run.run === off.run && run.partition === true);
    if (!on || off.failure || on.failure || off.checkFailures.length || on.checkFailures.length) continue;
    for (const phase of off.phases) {
      const match = on.phases.find(item => item.id === phase.id);
      if (!match || phase.result.failure || match.result.failure) continue;
      const delta = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
      comparisons.push({ run: off.run, id: phase.id,
        elapsedDeltaMs: delta(phase.result.elapsedMs, match.result.elapsedMs),
        p95DeltaMs: delta(phase.result.frame.p95Ms, match.result.frame.p95Ms),
        p99DeltaMs: delta(phase.result.frame.p99Ms, match.result.frame.p99Ms),
        gpuP95DeltaMs: delta(phase.result.gpuFrameMs, match.result.gpuFrameMs),
        distanceDeltaMetres: delta(phase.result.outcome?.distance, match.result.outcome?.distance),
        rendererBytesDelta: delta(phase.result.after.state.rendererBytes, match.result.after.state.rendererBytes),
      });
    }
  }
  return comparisons;
}
