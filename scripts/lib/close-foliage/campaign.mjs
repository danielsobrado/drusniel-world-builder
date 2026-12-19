import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { adapterProblem } from '../vegetation-response/machines.mjs';
import { perfArgs } from '../vegetation-response/perf.mjs';
import { perfMetrics, scoreRoute } from '../vegetation-response/score.mjs';
import { scoreClip } from '../vegetation-response/motionClips.mjs';

async function child(args, file, report) {
  const env = { ...process.env };
  if (report.machine.browserChannel) env.QA_BROWSER_CHANNEL = report.machine.browserChannel;
  const result = spawnSync(process.execPath,args,{ env, stdio: 'inherit' });
  report.commands.push({ args, code: result.status });
  if (result.status !== 0) throw new Error('Failed ' + args[0]);
  const data = JSON.parse(await readFile(file, 'utf8'));
  const problem = adapterProblem(report.machine,data.adapter);
  if (problem) throw new Error(problem);
  return data;
}

export async function collectClips({ cfg, options, sides, manifest, report, save }) {
  for (const [id, motion] of Object.entries(cfg.motion)) {
    if (options.case && id !== options.case) continue;
    const clips = {};
    for (const [side, url] of Object.entries(sides)) {
      const out = path.join(options.out,id + '-' + side);
      const data = await child(['scripts/run-vegetation-motion-clips.mjs','--url',url,'--poses',motion.poses.join(','),
        '--clips',motion.clips.join(','),'--frames',String(manifest.capture.settle.recordFrames),'--out',out],
      path.join(out,'report.json'),report);
      if (!data.passed || data.clips.length !== motion.poses.length * motion.clips.length) throw new Error('Missing motion samples');
      clips[side] = data.clips;
    }
    for (const control of clips.A) {
      const candidate = clips.B.find(row => row.pose === control.pose && row.clip === control.clip);
      const score = scoreClip({ control, candidate, noise: 0 });
      report.motion.push({ id, control, candidate, score });
      if (['INVALID','FAILED'].includes(score.verdict) || (control.pose === 'canopy-sky' && control.clip === 'pan' && score.verdict !== 'PASS')) {
        report.errors.push(control.pose + '/' + control.clip + ' ' + score.verdict);
      }
    }
    await save();
  }
}

export async function collectTimings({ options, sides, manifest, report, save, job }) {
  const limits = manifest.thresholds.performance;
  for (const route of job.routes) {
    if (options.case && options.case !== route.pose) continue;
    const samples = [];
    for (let block = 1; block <= limits.extendedBlocks; block++) {
      for (const slot of job.pattern) {
        const side = slot[0], entry = { stage: 'release', slot, route, block };
        const file = path.join(options.out,[route.pose,block,slot].join('-')+'.json');
        const args = perfArgs(job,entry,sides[side],file);
        const target = new URL(args[args.indexOf('--url')+1]);
        for (const [k,v] of new URL(sides[side]).searchParams) target.searchParams.set(k,v);
        args[args.indexOf('--url')+1] = target.href;
        const data = await child(args,file,report);
        if (data.scenario?.id !== (route.qa ?? job.qa)
          || (route.burg && data.scenario.settlementFixture?.burgId !== route.burg)) throw new Error('Wrong scenario');
        if (side === 'B' && !data.closeFoliage?.controls) throw new Error('Missing candidate controls');
        samples.push({ ...entry, metrics: perfMetrics(data) });
      }
      if (options.suite === 'isolate') {
        report.timing.push({ route, samples, status: 'LOCATOR_ONLY' });
        break;
      }
      if (![limits.blocks,limits.extendedBlocks].includes(block)) continue;
      const result = scoreRoute(samples,limits);
      report.timing.push(result);
      if (result.status === 'EXTEND') continue;
      if (result.status !== 'PASS') report.errors.push(route.pose + ' ' + result.status);
      break;
    }
    await save();
  }
}
