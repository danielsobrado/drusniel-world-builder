import { BedSet } from './ambient_beds.js';
import { SampleBank } from './sample_bank.js';
import { FOOTSTEP_GROUNDS } from './footstep_surface.js';

/** Generated loops (ElevenLabs SFX v3, see public/audio/footstep-loops/README.md). */
export const FOOTSTEP_LOOP_ROOT = 'audio/footstep-loops/';
export const FOOTSTEP_GAITS = Object.freeze(['walk', 'run']);
const LOOP_VOLUME = 0.55;
/** Gait changes and biome borders crossfade over about this long. */
const FADE_SECONDS = 0.35;
/** Below this the player is standing; the loops fall silent. */
const IDLE_SPEED = 0.6;
/** Speed is measured between frames, then eased so a hitch does not stutter the mix. */
const SPEED_EASE_SECONDS = 0.15;

const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Walk and run weights, 0..1 each, for a speed against the player's walk and run speeds. */
export function gaitWeights(speed, walkSpeed, runSpeed) {
  const moving = clamp01((speed - IDLE_SPEED) / Math.max(0.1, walkSpeed * 0.5 - IDLE_SPEED));
  const run = clamp01((speed - walkSpeed) / Math.max(0.1, runSpeed - walkSpeed));
  return { walk: moving * (1 - run), run: moving * run };
}

/** Bed name for one ground and gait, e.g. `sand.run`. */
const bedName = (ground, gait) => `${ground}.${gait}`;

/**
 * The player's looping footsteps: one walk and one run loop per ground,
 * mixed by speed and faded across grounds. A loop is fetched the first time
 * its ground is walked on, never at startup.
 */
export class FootstepLoops {
  /**
   * @param {object} options
   * @param {import('./audio_bus.js').AudioBus} options.audioBus
   * @param {number} options.walkSpeed m/s
   * @param {number} options.runSpeed m/s
   * @param {string} [options.baseUrl]
   */
  constructor({ audioBus, walkSpeed, runSpeed, baseUrl = '/' }) {
    this.audioBus = audioBus;
    this.walkSpeed = walkSpeed;
    this.runSpeed = runSpeed;
    const paths = {};
    const volumes = {};
    for (const ground of Object.keys(FOOTSTEP_GROUNDS)) {
      for (const gait of FOOTSTEP_GAITS) {
        paths[bedName(ground, gait)] = `${ground}-${gait}.mp3`;
        volumes[bedName(ground, gait)] = LOOP_VOLUME;
      }
    }
    this.bank = new SampleBank({
      getContext: () => audioBus.synthManager.ctx,
      getDestination: () => audioBus.synthManager.master,
      baseUrl,
      root: FOOTSTEP_LOOP_ROOT,
    });
    this.beds = new BedSet(this.bank, paths, volumes, FADE_SECONDS);
    this.ground = null;
    this.weights = {};
    this.speed = 0;
    this.last = null;
  }

  /** The ground the last footfall landed on (a key of FOOTSTEP_GROUNDS). */
  setGround(ground) {
    this.ground = ground;
  }

  /** Whether this ground's loops are sounding, so its one-shot steps would double them. */
  covers(ground) {
    return FOOTSTEP_GAITS.some((gait) => this.beds.has(bedName(ground, gait)));
  }

  /**
   * @param {number} seconds clock
   * @param {{ x: number, z: number, grounded: boolean } | null} body canonical metres; null when nobody walks
   */
  update(seconds, body) {
    const dt = this.last === null ? 0 : Math.min(0.25, Math.max(0, seconds - this.last.seconds));
    let speed = 0;
    if (body?.grounded && this.last?.body && dt > 0) {
      // Capped, so a teleport reads as a run for a moment rather than a blast.
      speed = Math.min(this.runSpeed * 1.5, Math.hypot(body.x - this.last.x, body.z - this.last.z) / dt);
    }
    this.speed += (speed - this.speed) * (1 - Math.exp(-dt / SPEED_EASE_SECONDS));
    this.last = { seconds, body: Boolean(body), x: body?.x ?? 0, z: body?.z ?? 0 };
    const destination = this.audioBus.synthManager.master;
    if (!destination || !this.audioBus.synthManager.isEnabled()) return;
    const gait = gaitWeights(this.speed, this.walkSpeed, this.runSpeed);
    for (const name of Object.keys(this.beds.paths)) this.weights[name] = 0;
    if (this.ground) {
      this.weights[bedName(this.ground, 'walk')] = gait.walk;
      this.weights[bedName(this.ground, 'run')] = gait.run;
    }
    this.beds.update(this.weights, destination, dt);
  }

  dispose() {
    this.beds.dispose();
  }
}
