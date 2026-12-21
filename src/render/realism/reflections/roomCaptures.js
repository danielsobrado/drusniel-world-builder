// P7 capture library and live-capture lifecycle (07-relief-reflections, "Reusable
// library"): archetype choice, admission by projected reflective area with hold and
// release timers, one face per spare frame, atomic publication, invalidation by
// structure or emitter layout only, residency caps, GPU loss and eviction.

export const CUBE_FACES = 6;
export const RAW_CUBE_BYTES = (side = 128) => CUBE_FACES * side * side * 8;
const REFERENCE_PIXELS = 2560 * 1440;
const ADMIT_PIXELS = 4096;
const ADMIT_HOLD_S = 0.5;
const RELEASE_HOLD_S = 2;

/** Archetype role for a room: underground, timber (> 50 % timber area), else stone. */
export function archetypeRole(room) {
  if (room.subterranean) return 'underground';
  if ((room.timberAreaFraction ?? 0) > 0.5) return 'timber';
  return 'stone';
}

/** The canonical room for a role: first complete, asset-valid room by stable key. */
export function canonicalRoom(rooms, role) {
  return rooms.filter(r => r.role === role && r.complete && r.assetValid)
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))[0] ?? null;
}

/**
 * Choose a room's reflection source: its own complete live capture, else its archetype
 * map, else the existing approximation (null).
 */
export function reflectionSource(room, { live, archetypes }) {
  if (live?.roomId === room.id && live.complete) return { kind: 'live', map: live };
  for (const role of [room.role, archetypeRole(room)]) {
    const archetype = role ? archetypes.get(role) : null;
    if (archetype) return { kind: 'archetype', map: archetype };
  }
  return null;
}

export class LiveRoomCapture {
  /**
   * @param {{ tier: 'desktop'|'reduced', viewportPixels: number }} options
   */
  constructor({ tier, viewportPixels }) {
    this.tier = tier;
    this.threshold = ADMIT_PIXELS * viewportPixels / REFERENCE_PIXELS;
    this.candidate = null;
    this.admitted = null;
    this.staging = null;
    this.occupied = null;
    this.belowSince = null;
    this.revision = 0;
  }

  /** Resident raw cubes (desktop: at most one staging and one occupied). */
  get residentCubes() {
    return (this.staging ? 1 : 0) + (this.occupied ? 1 : 0);
  }

  /** Feed the occupied visible room and its projected reflective area each frame. */
  observe(roomId, reflectivePixels, nowS) {
    if (this.tier !== 'desktop') return;
    if (this.admitted && this.admitted.roomId !== roomId) this.release();
    if (this.admitted) {
      if (reflectivePixels < this.threshold / 2) {
        this.belowSince ??= nowS;
        if (nowS - this.belowSince >= RELEASE_HOLD_S) this.release();
      } else {
        this.belowSince = null;
      }
      return;
    }
    if (reflectivePixels < this.threshold) {
      this.candidate = null;
      return;
    }
    if (this.candidate?.roomId !== roomId) this.candidate = { roomId, since: nowS };
    if (nowS - this.candidate.since >= ADMIT_HOLD_S) {
      this.admitted = { roomId, revision: ++this.revision };
      this.staging = { roomId, revision: this.admitted.revision, faces: new Array(CUBE_FACES).fill(null) };
      this.candidate = null;
    }
  }

  /** On a spare frame capture one face of the staging cube; returns the face index or -1. */
  captureNextFace(render) {
    if (!this.staging) return -1;
    const face = this.staging.faces.indexOf(null);
    if (face < 0) return -1;
    this.staging.faces[face] = render(this.staging.roomId, face, this.staging.revision);
    return face;
  }

  /**
   * Publish the staging set atomically once all six faces (and the prefilter) are done.
   * A face from an older revision makes the set stale: it is discarded, never published.
   */
  publish(prefilter) {
    if (!this.staging || this.staging.faces.some(face => face === null)) return false;
    if (this.staging.faces.some(face => face.revision !== this.staging.revision) || this.staging.revision !== this.admitted?.revision) {
      this.staging.faces.fill(null);
      return false;
    }
    const filtered = prefilter(this.staging.faces);
    if (!filtered) return false; // no bounded prefilter: keep the archetype
    this.occupied = { roomId: this.staging.roomId, revision: this.staging.revision, map: filtered, complete: true };
    this.staging = null;
    return true;
  }

  /** Structural edits or a changed emitter layout invalidate; clocks, flicker and camera do not. */
  invalidate(roomId, reason) {
    if (!['structure', 'emitters'].includes(reason)) return false;
    if (this.admitted?.roomId !== roomId) return false;
    this.admitted.revision = ++this.revision;
    this.staging = { roomId, revision: this.admitted.revision, faces: new Array(CUBE_FACES).fill(null) };
    return true;
  }

  release() {
    this.occupied?.map?.dispose?.();
    this.admitted = null;
    this.staging = null;
    this.occupied = null;
    this.belowSince = null;
    this.candidate = null;
  }

  /** Device loss drops everything; the archetype or existing response takes over. */
  deviceLost() {
    this.release();
  }

  /** The live set for a room, only when complete. */
  liveFor(roomId) {
    return this.occupied?.roomId === roomId ? this.occupied : null;
  }
}
