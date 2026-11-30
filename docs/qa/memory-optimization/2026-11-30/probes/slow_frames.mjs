// node slow_frames.mjs <dir>: each run's slowest frames, the work in each, and where in the route it happened.
import { readFileSync, readdirSync } from 'node:fs';
const dir = process.argv[2];
for (const arm of ['base', 'growable']) {
  console.log('#####', arm);
  for (const f of readdirSync(dir).filter(f => f.endsWith(`-${arm}.json`)).sort()) {
    const r = JSON.parse(readFileSync(`${dir}/${f}`)), t0 = r.samples[0].timestamp;
    const top = r.samples.slice(1).sort((a, b) => b.dtMs - a.dtMs).slice(0, 5);
    console.log(f, 'frames', r.samples.length);
    for (const s of top) {
      const phases = Object.entries(s.phases).filter(([, v]) => v >= 2).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${(+v).toFixed(1)}`).join(' ');
      const c = s.countersDelta ?? {};
      const scatter = Object.entries(c).filter(([k]) => /bush|Detail|Debris|tropical|shore|aquatic|PoolGrowth|Pipeline|Shader|compile/i.test(k) && !/Instances$/.test(k)).map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(1) : v}`).slice(0, 7).join(' ');
      const snap = s.originSnap ? ' SNAP' : '';
      console.log(`   t=${((s.timestamp - t0) / 1000).toFixed(2)}s ${s.dtMs.toFixed(1)}ms | ${phases || '(no phase >= 2 ms)'}${snap} | ${scatter}`);
    }
  }
}
