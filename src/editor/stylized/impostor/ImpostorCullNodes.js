import { Fn, If, atomicAdd, dot, instanceIndex, localId, uint, workgroupArray, workgroupBarrier, workgroupId } from 'three/tsl';
import { IMPOSTOR_WORKGROUP_SIZE } from './ImpostorCompactionPlan.js';

function visibility(sourceIndex, { countUniform, transformRead, parameterRead, planeRead, originUniform }) {
  const visible = uint(0).toVar();
  If(sourceIndex.lessThan(countUniform), () => {
    const transform = transformRead.element(sourceIndex);
    const parameters = parameterRead.element(sourceIndex);
    const renderPosition = transform.xyz.sub(originUniform).toVar();
    visible.assign(1);
    for (let i = 0; i < 6; i++) {
      const plane = planeRead.element(i);
      If(dot(plane.xyz, renderPosition).add(plane.w).lessThan(parameters.w.negate()), () => {
        visible.assign(0);
      });
    }
  });
  return visible;
}

export function createImpostorCullNodes(inputs, capacity, plan) {
  const { drawStorage, visibleWrite } = inputs;
  const counter = drawStorage.element(0).get('instanceCount');
  if (!plan) return Fn(() => {
    const index = uint(instanceIndex).toVar();
    If(visibility(index, inputs).greaterThan(0), () => {
      const outputIndex = atomicAdd(counter, uint(1));
      visibleWrite.element(outputIndex).assign(index);
    });
  })().compute(capacity, [IMPOSTOR_WORKGROUP_SIZE]);

  const { width } = plan;
  const scan = [workgroupArray('uint', width), workgroupArray('uint', width)];
  const base = workgroupArray('uint', 1);
  return Fn(() => {
    const lane = localId.x;
    const index = workgroupId.x.mul(width).add(lane).toVar();
    const visible = visibility(index, inputs);
    scan[0].element(lane).assign(visible);
    workgroupBarrier();
    let from = 0;
    for (let stride = 1; stride < width; stride *= 2) {
      // Capture per-iteration arrays: TSL evaluates If() callbacks after the loop finishes.
      const src = scan[from];
      const dst = scan[1 - from];
      const sum = src.element(lane).toVar();
      If(lane.greaterThanEqual(stride), () => {
        sum.addAssign(src.element(lane.sub(stride)));
      });
      dst.element(lane).assign(sum);
      workgroupBarrier();
      from = 1 - from;
    }
    const finalScan = scan[from];
    const total = finalScan.element(uint(width - 1));
    If(lane.equal(0), () => {
      base.element(uint(0)).assign(0);
      If(total.greaterThan(0), () => {
        base.element(uint(0)).assign(atomicAdd(counter, total));
      });
    });
    workgroupBarrier();
    If(visible.greaterThan(0), () => {
      const outputIndex = base.element(uint(0)).add(finalScan.element(lane)).sub(1);
      visibleWrite.element(outputIndex).assign(index);
    });
  })().computeKernel([width]);
}
