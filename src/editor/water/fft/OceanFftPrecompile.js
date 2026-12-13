import { compileComputePipelines } from '../../../render/preparation/AsyncComputePipelines.js';

export function oceanFftComputeNodes(kernels) {
  const geometry = Object.entries(kernels.geometry ?? {})
    .filter(([name]) => !kernels.packedFields || name !== 'geometryHeight')
    .flatMap(([, transform]) => transform);
  return [...new Set([kernels.sharedEvolution, ...kernels.transform,
    ...Object.values(kernels.supplemental ?? {}).flat(), ...geometry].filter(Boolean))];
}

export function precompileOceanFft(renderer, kernels) {
  return compileComputePipelines(renderer, oceanFftComputeNodes(kernels));
}
