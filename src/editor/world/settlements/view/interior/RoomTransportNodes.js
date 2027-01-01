import { Fn, If, cameraPosition, dot, float, int, instanceIndex, ivec2, mix, normalLocal, normalWorld, positionWorld,
  texture, textureLoad, textureStore, vec2, vec3, vec4 } from 'three/tsl';
import { finiteLobe } from '../../../../materials/FiniteLight.js';
import { lampColumn } from '../../../../materials/IndoorScattering.js';
import { flamePulse } from '../../../../inventory/FlamePulse.js';
import { openingFill, roomFireGain } from './OpeningLight.js';
import { PLANK_FLOOR } from './PlankFloor.js';
import { AXES, DIRECTIONS } from './RoomTransportBake.js';

// Keep fragments on the shell despite render-space rounding after a rebase.
const SHELL_TOLERANCE = 0.005;

function incident(delta, normal, settings) {
  const d2 = dot(delta, delta).toVar();
  const soft = d2.add(settings.softness ** 2);
  const fade = d2.div(settings.range ** 2).oneMinus().max(0);
  return dot(normal, delta).max(0).mul(fade.mul(fade)).div(soft.mul(soft.sqrt()));
}

/** Adjacent half-float fields keep the room's existing bounce off its static receivers. */
export function gatherRoom({ settings, input, output, source, emitters, visibility }) {
  const [nx, ny, nz] = settings.grid;
  return Fn(() => {
    const row = int(instanceIndex);
    const x = row.mod(int(nx)), y = row.div(int(nx));
    const read = col => textureLoad(input, ivec2(col, row)).toVar();
    const total = read(0), hearth = read(1);
    const fire = total.rgb.sub(hearth.rgb).max(0).mul(emitters.y).add(hearth.rgb.mul(emitters.x));
    textureStore(output, ivec2(x, y), vec4(fire, total.a));
    const sum = vec3(0).toVar();
    const moment = vec3(0).toVar();
    const luma = vec3(0.2126, 0.7152, 0.0722);
    If(source.w.greaterThan(0), () => {
      for (let i = 0; i < DIRECTIONS; i++) {
        const col = 2 + i * 3;
        const hit = read(col).xyz;
        const delta = source.xyz.sub(hit);
        const energy = incident(delta, read(col + 1).xyz, settings);
        If(energy.greaterThan(0), () => {
          const reflected = read(col + 2).rgb.mul(energy).mul(visibility.visibility(source.xyz, hit)).toVar();
          sum.addAssign(reflected);
          moment.addAssign(vec3(...AXES[i]).mul(dot(reflected, luma)));
        });
      }
    });
    const gain = hearth.a.mul(settings.indirect / DIRECTIONS);
    const bounce = sum.mul(gain);
    // Filter energy and its first directional moment together before normalization.
    textureStore(output, ivec2(x.add(int(2 * nx)), y), vec4(moment.mul(gain), dot(bounce, luma)));
    textureStore(output, ivec2(x.add(int(nx)), y), vec4(bounce, hearth.a));
  })().compute(nx * ny * nz, [64]).setName('room-light-gather');
}

function lookup({ settings, output, visibility, frame, extent, source }, point, uvw, actor) {
  const [nx, ny, nz] = settings.grid;
  const size = vec3(nx, ny, nz);
  const p = uvw.mul(size).sub(0.5).clamp(vec3(0), size.sub(1)).toVar();
  const moving = vec4(0).toVar();
  const moment = vec4(0).toVar();
  const ambient = actor ? vec4(0).toVar() : null;
  If(visibility.walls.equal(0), () => {
    const z = p.z.floor();
    const slice = (layer, offset) => texture(output, vec2(p.x.add(offset), p.y.add(layer.mul(ny)))
      .add(0.5).div(vec2(nx * 3, ny * nz))).level(0);
    const sample = offset => mix(slice(z, offset), slice(z.add(1).min(nz - 1), offset), p.z.sub(z));
    moving.assign(sample(nx));
    If(source.w.greaterThan(0), () => { moment.assign(sample(2 * nx)); });
    if (actor) ambient.assign(sample(0));
  }).Else(() => {
    const base = p.floor(), frac = p.sub(base);
    for (let i = 0; i < 8; i++) {
      const corner = vec3(i & 1, (i >> 1) & 1, (i >> 2) & 1);
      const cell = base.add(corner).min(size.sub(1));
      const centre = cell.add(0.5).div(size).mul(extent).add(vec3(frame.z, 0, frame.w));
      const w = mix(frac.oneMinus(), frac, corner);
      const clear = visibility.clearPath(point, centre);
      const weight = clear.select(w.x.mul(w.y).mul(w.z), 0).toVar();
      const row = cell.y.add(cell.z.mul(ny));
      moving.addAssign(textureLoad(output, ivec2(cell.x.add(nx), row)).mul(weight));
      If(source.w.greaterThan(0), () => {
        moment.addAssign(textureLoad(output, ivec2(cell.x.add(2 * nx), row)).mul(weight));
      });
      if (actor) ambient.addAssign(textureLoad(output, ivec2(cell.x, row)).mul(weight));
    }
  });
  return { moving, ambient, moment };
}

// GGX with a finite emitter footprint and Schlick visibility.
function torchSpecular(delta, view, normal, roughness, f0, settings) {
  const distance = delta.length().max(0.0001);
  const light = delta.div(distance);
  const { half, gain } = finiteLobe(light, view, normal, roughness, float(settings.emitterRadius).div(distance));
  const fresnel = mix(f0, vec3(1), dot(light, half).clamp(0, 1).oneMinus().pow(5));
  return fresnel.mul(gain).mul(settings.specularGain);
}

export function sampleRoom(field, actor, surface = null, base = null) {
  const { settings, frame, origin, extent, source, enabled } = field;
  const rotate = v => vec3(dot(v.xz, frame.xy), v.y, dot(v.xz, vec2(frame.y, frame.x.negate())));
  return Fn(() => {
    const result = vec3(0).toVar();
    // Resolve all texture derivatives before branching on the room boundary.
    const face = rotate(actor ? normalWorld : normalLocal).normalize().toVar();
    const normal = surface?.normal ? rotate(surface.normal).toVar() : face;
    const albedo = base ? base.toVar() : vec3(1);
    const roughness = surface?.roughness?.toVar();
    const f0 = surface?.f0?.toVar() ?? vec3(0.04);
    const active = actor ? enabled : enabled.mul(source.w);
    If(active.greaterThan(0), () => {
      const point = rotate(positionWorld.sub(origin)).toVar();
      // Boards lie a little sunk or tilted: light them as the floor they belong to, or they fall out of the room.
      if (!actor) point.y.assign(point.y.lessThan(-PLANK_FLOOR.void).select(point.y, point.y.max(0)));
      const local = point.sub(vec3(frame.z, 0, frame.w));
      const uvw = local.div(extent).toVar();
      const margin = actor ? 0 : SHELL_TOLERANCE;
      If(local.greaterThanEqual(vec3(-margin)).all().and(local.lessThanEqual(extent.add(margin)).all()), () => {
        const receiver = actor ? point : point.add(face.mul(SHELL_TOLERANCE));
        const { moving, ambient, moment } = lookup(field, receiver, uvw, actor);
        const weight = moving.a.max(0.5);
        let fade = 1;
        if (actor) {
          const edge = uvw.min(uvw.oneMinus()).mul(extent).div(settings.edge);
          fade = edge.x.min(edge.z).clamp(0, 1);
          result.assign(ambient.rgb.mul(roomFireGain).add(openingFill.mul(ambient.a)).div(weight).mul(fade));
        }
        If(source.w.greaterThan(0), () => {
          const delta = source.xyz.sub(point);
          const pulse = mix(1, flamePulse(settings.flame), field.equipped);
          const colour = vec3(...settings.colour).mul(source.w).mul(pulse).mul(fade);
          if (!actor && settings.scatter) {
            const ray = rotate(positionWorld.sub(cameraPosition));
            const column = lampColumn(ray, delta.add(ray), settings.range);
            const eye = point.sub(ray);
            const clear = field.visibility.clearPath(source.xyz, eye);
            result.addAssign(colour.mul(column).mul(settings.scatter).mul(clear.select(1, 0)));
          }
          const bounceTint = surface?.metal ? albedo.add(f0.mul(surface.metal).mul(roughness)) : albedo;
          const alignment = dot(normal, moment.xyz).div(moment.w.max(0.0001)).clamp(-1, 1);
          const directional = alignment.mul(settings.directionalBounce).add(1);
          result.addAssign(moving.rgb.div(weight).mul(directional).mul(bounceTint).mul(colour));
          If(dot(face, delta).greaterThan(0).and(dot(delta, delta).lessThan(settings.range ** 2)), () => {
            const direct = incident(delta, normal, settings);
            const visible = field.visibility.visibility(source.xyz, point);
            const view = rotate(cameraPosition.sub(positionWorld)).normalize();
            const response = roughness
              ? albedo.add(torchSpecular(delta, view, normal, roughness, f0, settings))
              : albedo;
            result.addAssign(response.mul(direct).mul(visible).mul(colour));
          });
        });
      });
    });
    return result.mul(enabled);
  })();
}
