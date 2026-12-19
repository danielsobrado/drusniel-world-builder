/**
 * Expands the manifest into an ordered capture plan. Every comparison first checks BASE
 * (no override) against candidate `off`, then `off` against each arm. Pure; no I/O.
 */
const shotName = (pose, weather, hour) => `${pose}-${weather}-${hour}`;

function shotsFor(job) {
  if (job.fixture) return job.hours.flatMap(hour => (job.scenes ?? [null]).map(scene =>
    ({ fixture: job.fixture, hour, scene, weather: job.weather })));
  const shots = [];
  for (const pose of job.poses) for (const hour of job.hours) {
    const weather = job.weatherByPose?.[pose] ?? job.weather;
    shots.push({ pose, hour, weather, name: shotName(pose, weather, hour) });
    if (job.pairedClear && weather !== 'off') shots.push({ pose, hour, weather: 'off', name: shotName(pose, 'off', hour) });
  }
  if (job.suite !== 'motion') return shots;
  return shots.flatMap(shot => job.clips.flatMap(clip => {
    const forward = { ...shot, clip, reverse: false };
    return clip === 'lodTransition' ? [forward, { ...forward, reverse: true }] : [forward];
  }));
}

/** @returns {{key: string, job: string, comparison: string, server: 'base'|'url', arm: string|null, shot: object, output: string}[]} */
export function planVisualCaptures(manifest, suite, arms) {
  const captures = [];
  const keys = new Set();
  const add = capture => {
    if (keys.has(capture.key)) throw new Error(`Duplicate capture job ${capture.key}.`);
    keys.add(capture.key);
    captures.push(capture);
  };
  const comparisons = [['control', 'base', null, 'url', 'off'], ...arms.map(arm => [arm, 'url', 'off', 'url', arm])];
  for (const job of manifest.jobs.filter(item => item.suite === suite)) {
    for (const shot of shotsFor(job)) {
      const label = shot.clip ? [shot.name, shot.clip, shot.reverse ? 'reverse' : 'forward'].join('-')
        : shot.name ?? ['fixture', shot.fixture, shot.scene, shot.hour].filter(value => value != null).join('-');
      for (const [comparison, ...sides] of comparisons) {
        for (let side = 0; side < 2; side++) {
          const [server, arm] = sides.slice(side * 2, side * 2 + 2);
          const armName = arm ?? 'base';
          const key = `${job.id}/${label}/${armName}@${server}`;
          if (keys.has(key)) continue; // `off` on the candidate is shared by every comparison
          add({ key, job: job.id, comparison, server, arm, shot, output: `${suite}/${job.id}/${label}/${armName}-${server}` });
        }
      }
    }
  }
  if (captures.length === 0) throw new Error(`The manifest has no ${suite} jobs.`);
  return captures;
}

/** Perf stages: `p0` and `all` compare candidate off/arm; `release` compares BASE and the release server, no overrides. */
export function planPerfRuns(manifest, { stage = null, release = null, extended = false } = {}) {
  const job = manifest.jobs.find(item => item.suite === 'perf');
  if (!job) throw new Error('The manifest has no perf job.');
  const stages = stage ? [stage] : job.stages.filter(name => name !== 'release' || release);
  const count = extended ? manifest.thresholds.performance.extendedBlocks : manifest.thresholds.performance.blocks;
  const runs = [];
  const files = new Set();
  for (const name of stages) {
    for (const route of job.routes) for (let block = 1; block <= count; block++) {
      for (const slot of job.pattern) {
        const control = slot.startsWith('A');
        const server = name === 'release' ? (control ? 'base' : 'release') : 'url';
        const arm = name === 'release' ? null : control ? 'off' : name;
        const file = `${name}-${route.pose}-${String(block).padStart(2, '0')}-${slot}.json`;
        if (files.has(file)) throw new Error(`Duplicate perf output ${file}.`);
        files.add(file);
        runs.push({ stage: name, route, block, slot, server, arm, file });
      }
    }
  }
  return runs;
}
