// P11 resource tickets (10-performance, opening section): one current ticket per slot,
// advancing missing → requested → building → cpuReady → gpuPreparing → ready →
// published → retired. Stale tickets are refused at every check; cancellation releases
// owned resources exactly once; device loss keeps validated CPU products and bumps the
// generation; a published set never mixes epochs.

export const TICKET_STATES = Object.freeze(['missing', 'requested', 'building', 'cpuReady', 'gpuPreparing', 'ready', 'published', 'retired']);
const ORDER = new Map(TICKET_STATES.map((s, i) => [s, i]));

export class RealismTicketStore {
  constructor({ worldEpoch = 0, deviceGeneration = 0 } = {}) {
    this.worldEpoch = worldEpoch;
    this.deviceGeneration = deviceGeneration;
    this.buildGeneration = 0;
    this.current = new Map();
    this.published = new Map();
    this.released = 0;
  }

  /** A new ticket supersedes (and cancels) the slot's previous one; duplicates coalesce. */
  request(slotKey, contentDigest) {
    const existing = this.current.get(slotKey);
    if (existing && existing.contentDigest === contentDigest && existing.worldEpoch === this.worldEpoch
      && existing.deviceGeneration === this.deviceGeneration && existing.state !== 'retired') return existing;
    if (existing) this.cancel(existing);
    const controller = new AbortController();
    const ticket = {
      slotKey, contentDigest, worldEpoch: this.worldEpoch, deviceGeneration: this.deviceGeneration,
      buildGeneration: ++this.buildGeneration, state: 'requested', signal: controller.signal, controller,
      cpu: null, gpu: null, releasedOnce: false,
    };
    this.current.set(slotKey, ticket);
    return ticket;
  }

  /** Whether the ticket may still act: checked before starting, after each await, before upload and at publication. */
  isCurrent(ticket) {
    return this.current.get(ticket.slotKey) === ticket && !ticket.signal.aborted
      && ticket.worldEpoch === this.worldEpoch && ticket.deviceGeneration === this.deviceGeneration;
  }

  /** Move forward one or more states; refused for stale tickets and backward moves. */
  advance(ticket, state, payload = {}) {
    if (!this.isCurrent(ticket)) return false;
    if (!(ORDER.get(state) > ORDER.get(ticket.state))) return false;
    if ('cpu' in payload) ticket.cpu = payload.cpu;
    if ('gpu' in payload) ticket.gpu = payload.gpu;
    ticket.state = state;
    if (state === 'published') {
      const previous = this.published.get(ticket.slotKey);
      this.published.set(ticket.slotKey, ticket);
      if (previous && previous !== ticket) this.retire(previous);
    }
    return true;
  }

  /** Abort and release transient and owned resources exactly once. */
  cancel(ticket) {
    ticket.controller.abort();
    if (this.published.get(ticket.slotKey) === ticket) return;
    this.release(ticket);
    if (this.current.get(ticket.slotKey) === ticket) this.current.delete(ticket.slotKey);
  }

  retire(ticket) {
    ticket.state = 'retired';
    this.release(ticket);
  }

  release(ticket) {
    if (ticket.releasedOnce) return;
    ticket.releasedOnce = true;
    ticket.gpu?.dispose?.();
    ticket.gpu = null;
    ticket.cpu = null;
    this.released += 1;
  }

  /** Device loss: pending GPU results are discarded, validated CPU products kept for re-preparation. */
  deviceLost() {
    this.deviceGeneration += 1;
    const keep = [];
    for (const ticket of this.current.values()) {
      if (ticket.state === 'published') continue;
      ticket.gpu?.dispose?.();
      ticket.gpu = null;
      if (ORDER.get(ticket.state) >= ORDER.get('cpuReady') && ticket.cpu) keep.push({ slotKey: ticket.slotKey, contentDigest: ticket.contentDigest, cpu: ticket.cpu });
      ticket.controller.abort();
    }
    return keep;
  }

  /** A new world epoch (teleport, world switch) invalidates every in-flight ticket. */
  newEpoch() {
    this.worldEpoch += 1;
    for (const ticket of [...this.current.values()]) if (ticket.state !== 'published') this.cancel(ticket);
  }

  /** The published set for a group of slots, only when all come from one epoch. */
  publishedSet(slotKeys) {
    const tickets = slotKeys.map(k => this.published.get(k));
    if (tickets.some(t => !t)) return null;
    const epochs = new Set(tickets.map(t => t.worldEpoch));
    return epochs.size === 1 ? tickets : null;
  }
}
