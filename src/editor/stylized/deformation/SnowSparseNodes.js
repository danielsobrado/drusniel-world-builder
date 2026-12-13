import { int, localId, uniformArray, workgroupId } from 'three/tsl';
import { collectSnowDirtyBins, snowSparsePlan } from './SnowSparsePlan.js';

export function createSnowSparseState(size, limits) {
  const plan = snowSparsePlan(size, limits);
  if (!plan) return null;
  const dirty = new Uint32Array(plan.bins);
  const ids = uniformArray(Array(plan.bins).fill(0), 'uint');
  return {
    plan,
    prepare(packed, conditions) {
      const count = collectSnowDirtyBins(plan, packed, dirty, conditions);
      for (let i = 0; i < count; i++) ids.array[i] = dirty[i];
      return count * plan.groupsPerBin;
    },
    coordinates() {
      const group = int(workgroupId.x).toVar();
      const bin = int(ids.element(group.div(plan.groupsPerBin))).toVar();
      const local = group.mod(plan.groupsPerBin).mul(plan.lanes).add(int(localId.x)).toVar();
      return {
        ix: bin.mod(plan.axis).mul(plan.width).add(local.mod(plan.width)),
        iz: bin.div(plan.axis).mul(plan.width).add(local.div(plan.width)),
      };
    },
  };
}
