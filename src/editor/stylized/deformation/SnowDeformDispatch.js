import { submitSynchronousCompute } from '../../../render/preparation/SynchronousComputeSubmission.js';

export class SnowDeformDispatch {
  constructor({ forward, reverse = null, copy = null }) {
    if (!forward || Boolean(reverse) === Boolean(copy)) {
      throw new Error('Snow deformation requires a forward kernel and exactly one reverse or copy kernel');
    }
    this.forward = forward;
    this.reverse = reverse;
    this.copy = copy;
    this.front = 0;
  }

  get units() {
    return this.reverse ? 1 : 2;
  }

  step(renderer, alternate = null, alternateCopy = null) {
    if (alternateCopy && (!this.copy || !alternate)) {
      throw new Error('Sparse copy requires matching forward and copy kernels');
    }
    submitSynchronousCompute(renderer, alternate ?? (this.front === 0 ? this.forward : this.reverse));
    if (this.copy) submitSynchronousCompute(renderer, alternateCopy ?? this.copy);
    else this.front = 1 - this.front;
    return this.front;
  }
}
