import { IndoorAdaptation } from '../world/settlements/view/interior/IndoorAdaptation.js';

const unit = x => Math.min(1, Math.max(0, x));

export function validateOptics(profile) {
  if (!profile) return;
  const { approach, weatherSeconds, scatter, lampFill, skyFill } = profile;
  if (!(Number.isFinite(profile.emitterRadius) && profile.emitterRadius > 0 && profile.emitterRadius <= 1)
    || ![approach, weatherSeconds].every(v => Number.isFinite(v) && v > 0)
    || ![scatter, lampFill, skyFill].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
    throw new Error('Invalid location optics');
  }
  new IndoorAdaptation(profile);
}

export function exteriorExits(exits, links, resolve) {
  return exits.filter(exit => {
    const link = links?.[exit.id];
    return !link || Boolean(resolve(link.site).lighting.sky);
  });
}

// Distance measured from the interaction cylinder. Stacked galleries do not share an exit.
export function enclosureAt(point, portals, approach) {
  let distance = approach;
  for (const exit of portals) {
    const height = Math.abs(point.y - exit.y);
    if (height >= approach + 3) continue;
    const radial = Math.hypot(point.x - exit.x, point.z - exit.z);
    distance = Math.min(distance, Math.hypot(Math.max(0, radial - exit.radius),
      Math.max(0, height - 3)));
  }
  const t = unit(distance / approach);
  return t * t * (3 - 2 * t);
}

export class IndoorOptics {
  portals = [];
  outdoors = 0;
  scatter = 0;
  scale = 1;

  constructor(profile, lighting) {
    this.profile = profile;
    this.eye = new IndoorAdaptation(profile);
    this.hasLamp = lighting.carried.intensity > 0;
    this.fill = (1 - profile.lampFill * unit(lighting.carried.intensity))
      * (lighting.sky ? 1 - profile.skyFill : 1);
  }

  enter(portals, previous) {
    this.portals = portals;
    this.eye.reset();
    this.eye.current = previous?.eye.current ?? 0;
    this.scale = this.eye.scale = 2 ** this.eye.current;
    this.time = undefined;
  }

  update(now, position, open) {
    const p = this.profile;
    const dt = Math.max(0, Math.min(p.maxStepMs, now - (this.time ?? now)));
    const target = Number(open);
    if (this.time === undefined) this.outdoors = target;
    else this.outdoors += (target - this.outdoors) * -Math.expm1(-dt / (1000 * p.weatherSeconds));
    this.time = now;
    const cover = (1 - this.outdoors) * enclosureAt(position, this.portals, p.approach);
    this.eye.update(now, cover * this.fill);
    this.scale = this.eye.scale;
    this.scatter = this.hasLamp ? cover * p.scatter : 0;
  }
}
