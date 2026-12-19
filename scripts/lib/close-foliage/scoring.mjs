export function seamScore(a, b, width, limits) {
  const count = a.luma.length;
  if (!width || count % width || [a,b].some(frame => ['luma','mask','albedo','shadow'].some(k => frame[k]?.length !== count))) {
    throw new Error('Unmatched foliage buffers');
  }
  const sample = [[], []];
  let pixels = 0;
  const inside = i => a.mask[i] && b.mask[i];
  for (let i = width*2; i < count-2*width; ++i) {
    if (i%width < 2 || i%width >= width-2 || !inside(i)) continue;
    if (![1,2,width,width*2].every(d => inside(i-d) && inside(i+d))) continue;
    pixels++;
    for (const j of [i+1, i+width]) {
      if ([a,b].some(frame => Math.abs(frame.albedo[i]-frame.albedo[j]) > 0.04 ||
        Math.abs(frame.shadow[i]-frame.shadow[j]) > 0.05 ||
        (frame.depth && Math.abs(frame.depth[i]-frame.depth[j]) > 0.01*Math.min(frame.depth[i],frame.depth[j])) ||
        (frame.id && frame.id[i] !== frame.id[j]))) continue;
      for (const [k, frame] of [a,b].entries()) {
        const x = frame.luma[i], y = frame.luma[j];
        const diff = Math.abs(x-y) / Math.max(0.05,(x+y)/2);
        if (!Number.isFinite(diff)) throw new Error('Invalid luminance');
        sample[k].push(diff);
      }
    }
  }
  const pairs = sample[0].length;
  if (pixels < limits.minimumPixels || pairs < limits.minimumPairs) throw new Error('Insufficient common leaf coverage');
  const [control, candidate] = sample.map(list => list.sort((x,y) => x-y)[Math.floor(0.95*(pairs-1))]);
  return { pixels, pairs, control, candidate, reduction: control ? 1-candidate/control : null };
}

export function checkSnapshot(a, b) {
  for (const side of [a,b]) {
    if (!side?.frozen || !/^[a-f0-9]{40}$/.test(side.sourceSha) || !side.sha256 || !side.files
      || side.impostorSignatureOverride || side.configOverrides || side.vegetationReleaseIds) throw new Error('Invalid frozen revision');
  }
  if (a.harnessSha !== b.harnessSha || a.candidateCacheEnvironment !== b.candidateCacheEnvironment) {
    throw new Error('Incompatible frozen harnesses');
  }
  for (const key of new Set([...Object.keys(a.files), ...Object.keys(b.files)])) {
    if ((key.endsWith('.glb') || key.startsWith('scripts/fixtures/')) && a.files[key] !== b.files[key]) {
      throw new Error('Input drift ' + key);
    }
  }
}

export function repeatNoise(frames) {
  if (frames.length < 2 || !frames[0].length) throw new Error('Missing repeats');
  let noise = 0;
  for (const [i,a] of frames.entries()) for (const b of frames.slice(i+1)) {
    if (a.length !== b.length) throw new Error('Repeat size changed');
    let sum = 0;
    for (let j = 0; j < a.length; j++) sum += Math.abs(a[j]-b[j]);
    noise = Math.max(noise, sum/a.length);
  }
  return noise;
}
