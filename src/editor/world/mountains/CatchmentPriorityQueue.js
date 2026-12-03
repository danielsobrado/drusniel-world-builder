/** Bounded index heap, ordered by filled elevation and canonical grid index. */
export class CatchmentPriorityQueue {
  constructor(priorities) {
    this.priorities = priorities;
    this.indices = new Int32Array(priorities.length);
    this.size = 0;
  }

  before(a, b) {
    const delta = this.priorities[a] - this.priorities[b];
    return delta < 0 || (delta === 0 && a < b);
  }

  push(index) {
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.before(index, this.indices[parent])) break;
      this.indices[i] = this.indices[parent];
      i = parent;
    }
    this.indices[i] = index;
  }

  pop() {
    const result = this.indices[0];
    const last = this.indices[--this.size];
    if (this.size === 0) return result;
    let i = 0;
    while (i * 2 + 1 < this.size) {
      let child = i * 2 + 1;
      if (child + 1 < this.size && this.before(this.indices[child + 1], this.indices[child])) child += 1;
      if (!this.before(this.indices[child], last)) break;
      this.indices[i] = this.indices[child];
      i = child;
    }
    this.indices[i] = last;
    return result;
  }
}
