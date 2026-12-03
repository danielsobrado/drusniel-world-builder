import { sampleRange } from '../math/vfxRandom.js';
import { createSpawnParams } from '../particles/ParticleSimulator.js';
import { placeOnShape } from './EmitterShapes.js';

/**
 * Runs effect timelines. A recipe is a function `(fx, ctx)` that schedules
 * work on `fx` — bursts, rate emitters, lights, decals, shake, sound, and
 * per-frame callbacks — relative to its own start. Timing is what sells an
 * effect, so recipes are code that reads like a cue sheet:
 *
 *   fx.at(0, () => fx.burst('flash', 1, { kind: 'point', center }));
 *   fx.during(0.02, 1.2, (t) => ...);
 */
export function createEffectDirector(services) {
  const { simulator, types } = services;
  const params = createSpawnParams();
  const effects = new Set();
  let clock = 0;

  const createFx = (effect) => {
    // Kept sorted, so events scheduled from inside other events still fire in order.
    const schedule = (time, run) => {
      const { events } = effect;
      let index = events.length;
      while (index > 0 && events[index - 1].time > time) index -= 1;
      events.splice(index, 0, { time, run });
      effect.until = Math.max(effect.until, time);
    };
    const shiftPoint = (point) => (
      point && (effect.shiftX || effect.shiftZ)
        ? { ...point, x: point.x - effect.shiftX, z: point.z - effect.shiftZ }
        : point
    );
    const shiftSpec = (spec) => {
      if (!spec) return spec;
      const next = { ...spec };
      if (next.position && (effect.shiftX || effect.shiftZ)) {
        next.position = shiftPoint(next.position);
      }
      if (typeof next.x === 'number' && typeof next.z === 'number' && (effect.shiftX || effect.shiftZ)) {
        next.x -= effect.shiftX;
        next.z -= effect.shiftZ;
      }
      if (typeof next.follow === 'function') {
        const origFollow = next.follow;
        next.follow = () => shiftPoint(origFollow());
      }
      return next;
    };
    const fx = {
      /** Seconds since the effect started. */
      get time() {
        return clock - effect.start;
      },
      random: simulator.random,
      at(time, run) {
        schedule(time, run);
        return fx;
      },
      /** `run(t, dt, elapsed)` every frame in [start, end); t is 0..1 over the window. */
      during(start, end, run) {
        effect.ticks.push({ start, end, run });
        effect.until = Math.max(effect.until, end);
        return fx;
      },
      /** Repeats `run(i)` every `interval` seconds from `start` while before `end`. */
      every(start, end, interval, run) {
        let index = 0;
        for (let time = start; time < end; time += interval) {
          const current = index;
          schedule(time, () => run(current));
          index += 1;
        }
        return fx;
      },
      /**
       * Emits `count` particles of `typeId` on `shape`. `overrides` are
       * per-spawn multipliers: sizeScale, lifeScale, heatScale, emissiveScale,
       * opacityScale, tint [r,g,b], axis {x,y,z}, axisLength, anchor {x,y,z}.
       * Function-valued overrides are called with (index, params).
       */
      burst(typeId, count, shape, overrides = {}) {
        const typeIndex = types.indexOf(typeId);
        const total = Math.max(0, Math.round(sampleRange(count, simulator.random)));
        for (let index = 0; index < total; index += 1) {
          placeOnShape(shape, params, simulator.random, index, total);
          const { vx, vy, vz } = params;
          params.reset();
          params.vx = vx; params.vy = vy; params.vz = vz;
          applyOverrides(params, overrides, index, simulator.random, effect);
          params.x -= effect.shiftX;
          params.z -= effect.shiftZ;
          simulator.emit(typeIndex, params);
        }
        return fx;
      },
      /**
       * Continuous emission over [start, end). `rate` (per second) and
       * `shapeAt` may be functions of the window's normalised time.
       */
      stream(typeId, start, end, rate, shapeAt, overrides = {}) {
        let accumulator = 0;
        fx.during(start, end, (t, dt) => {
          accumulator += (typeof rate === 'function' ? rate(t) : rate) * dt;
          const whole = Math.floor(accumulator);
          if (whole <= 0) return;
          accumulator -= whole;
          const shape = typeof shapeAt === 'function' ? shapeAt(t) : shapeAt;
          fx.burst(typeId, whole, shape, overrides);
        });
        return fx;
      },
      light(spec) {
        return services.lights.acquire(shiftSpec(spec));
      },
      decal(spec) {
        return services.decals.spawn(shiftSpec(spec));
      },
      /** A floating mass of water (WaterBlobLayer); null where nothing draws one. */
      waterBlob(spec) {
        return services.blobs?.spawn(shiftSpec(spec)) ?? null;
      },
      shake(amount, origin, radius) {
        services.shake.add(amount, shiftPoint(origin), services.getListener(), radius);
      },
      /**
       * Presses the grass down over [start, end): `discAt(t)` returns
       * { x, z, radius, strength, inner } for the window's normalised time.
       * A growing radius makes a blast wave; a steady one keeps a scorch,
       * puddle or rune visible in a meadow.
       */
      press(start, end, discAt, interval = 0) {
        if (!services.pressGround) return fx;
        fx.during(start, end, throttled(interval, (t) => {
          const disc = discAt(t);
          if (disc && disc.radius > 0 && disc.strength > 0) {
            services.pressGround(disc.x - effect.shiftX, disc.z - effect.shiftZ, disc.radius, disc.strength, disc.inner ?? 0.6);
          }
        }));
        return fx;
      },
      /**
       * Marks the grass over [start, end): `discAt(t)` returns
       * { x, z, radius, strength, inner } and `mark` names what the spell left —
       * 'scorch', 'singe', 'wither', 'frost', 'acid', 'moon', 'bloom', 'sickly'.
       * Stamped every `interval` seconds (every frame at 0); the meadow fades
       * it on its own once the window ends.
       */
      mark(start, end, mark, discAt, interval = 0) {
        if (!services.markGround) return fx;
        fx.during(start, end, throttled(interval, (t) => {
          const disc = discAt(t);
          if (disc && disc.radius > 0 && disc.strength > 0) {
            services.markGround(disc.x - effect.shiftX, disc.z - effect.shiftZ, disc.radius, mark, disc.strength, disc.inner ?? 0.5);
          }
        }));
        return fx;
      },
      sound(name, origin, options) {
        services.sound?.play(name, shiftPoint(origin), options);
      },
      /** Starts another recipe at `time`, e.g. impacts spawned by a projectile. */
      spawn(recipeId, context, time = fx.time) {
        schedule(time, () => {
          if (!context || !(effect.shiftX || effect.shiftZ)) {
            services.play(recipeId, context);
            return;
          }
          const shifted = { ...context };
          if (shifted.origin) shifted.origin = shiftPoint(shifted.origin);
          if (shifted.target) shifted.target = shiftPoint(shifted.target);
          services.play(recipeId, shifted);
        });
        return fx;
      },
      groundHeight(x, z) {
        return services.groundHeight(x - effect.shiftX, z - effect.shiftZ);
      },
      /** The camera's position this frame (the audio listener), for view-dependent placement. */
      get camera() {
        return services.getListener();
      },
      /** Effects can extend their own life (lingering clouds, walls). */
      keepAliveUntil(time) {
        effect.until = Math.max(effect.until, time);
      },
    };
    return fx;
  };

  const play = (recipe, context) => {
    const effect = { start: clock, events: [], ticks: [], until: 0, origin: context, shiftX: 0, shiftZ: 0 };
    const fx = createFx(effect);
    recipe(fx, context);
    effects.add(effect);
    return effect;
  };

  const update = (dt) => {
    clock += dt;
    for (const effect of effects) {
      const elapsed = clock - effect.start;
      while (effect.events.length > 0 && effect.events[0].time <= elapsed) {
        effect.events.shift().run();
      }
      for (const tick of effect.ticks) {
        if (elapsed < tick.start || elapsed >= tick.end + dt) continue;
        const local = Math.min(elapsed, tick.end) - tick.start;
        tick.run(local / Math.max(1e-6, tick.end - tick.start), dt, local);
      }
      if (elapsed > effect.until + dt && effect.events.length === 0) effects.delete(effect);
    }
  };

  const shiftOrigin = (shiftX, shiftZ) => {
    for (const effect of effects) {
      effect.shiftX += shiftX;
      effect.shiftZ += shiftZ;
    }
  };

  return {
    play,
    update,
    shiftOrigin,
    get activeCount() {
      return effects.size;
    },
    clear() {
      effects.clear();
    },
  };
}

/** A `during` callback run on its first frame and then at most every `interval` seconds. */
function throttled(interval, run) {
  if (!(interval > 0)) return run;
  let since = Infinity;
  return (t, dt, elapsed) => {
    since += dt;
    if (since < interval) return;
    since = 0;
    run(t, dt, elapsed);
  };
}

function applyOverrides(params, overrides, index, random, effect = null) {
  for (const key in overrides) {
    let value = overrides[key];
    if (typeof value === 'function') value = value(index, params, random);
    if (value === undefined || value === null) continue;
    switch (key) {
      case 'tint':
        params.tintR = value[0]; params.tintG = value[1]; params.tintB = value[2];
        break;
      case 'axis':
        params.axisX = value.x; params.axisY = value.y; params.axisZ = value.z;
        break;
      case 'anchor':
        params.anchorX = value.x - (effect?.shiftX ?? 0);
        params.anchorY = value.y;
        params.anchorZ = value.z - (effect?.shiftZ ?? 0);
        break;
      case 'velocityScale':
        params.vx *= value; params.vy *= value; params.vz *= value;
        break;
      case 'addVelocity':
        params.vx += value.x; params.vy += value.y; params.vz += value.z;
        break;
      default:
        params[key] = Array.isArray(value) ? sampleRange(value, random) : value;
    }
  }
}
