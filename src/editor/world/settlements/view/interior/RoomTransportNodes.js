import { Fn, If, dot, int, instanceIndex, ivec2, mix, normalLocal, normalWorld, positionWorld,
  texture, textureLoad, textureStore, vec2, vec3, vec4 } from 'three/tsl';
import { openingFill, roomFireGain } from './OpeningLight.js';
import { DIRECTIONS } from './RoomTransportBake.js';

// Keep fragments on the shell despite render-space rounding after a rebase.
const SHELL_TOLERANCE = 0.005;

function incident(delta, normal, settings) {
  const d2 = dot(delta, delta).toVar();
  const soft = d2.add(settings.softness ** 2);
  const fade = d2.div(settings.range ** 2).oneMinus().max(0);
  return dot(normal, delta).max(0).mul(fade.mul(fade)).div(soft.mul(soft.sqrt()));
}

/** Adjacent half-float fields keep the room's existing bounce off its static receivers. */
export function gatherRoom({ settings, input, output, source, emitters }) {
  const [nx, ny, nz] = settings.grid;
  return Fn(() => {
    const row = int(instanceIndex);
    const x = row.mod(int(nx)), y = row.div(int(nx));
    const read = col => textureLoad(input, ivec2(col, row)).toVar();
    const total = read(0), hearth = read(1);
    const fire = total.rgb.sub(hearth.rgb).max(0).mul(emitters.y).add(hearth.rgb.mul(emitters.x));
    textureStore(output, ivec2(x, y), vec4(fire, total.a));
    const sum = vec3(0).toVar();
    If(source.w.greaterThan(0), () => {
      for (let i = 0; i < DIRECTIONS; i++) {
        const col = 2 + i * 3;
        const delta = source.xyz.sub(read(col).xyz);
        sum.addAssign(read(col + 2).rgb.mul(incident(delta, read(col + 1).xyz, settings)));
      }
    });
    const bounce = sum.mul(settings.indirect / DIRECTIONS).mul(hearth.a);
    textureStore(output, ivec2(x.add(int(nx)), y), vec4(bounce, hearth.a));
  })().compute(nx * ny * nz, [64]).setName('room-light-gather');
}

function lookup({ settings, output }, uvw, moving) {
  const [nx, ny, nz] = settings.grid;
  const size = vec3(nx, ny, nz);
  const p = uvw.mul(size).sub(0.5).clamp(vec3(0), size.sub(1)).toVar();
  const z = p.z.floor();
  const slice = layer => texture(output, vec2(p.x.add(moving ? nx : 0), p.y.add(layer.mul(ny)))
    .add(0.5).div(vec2(nx * 2, ny * nz))).level(0);
  return mix(slice(z), slice(z.add(1).min(nz - 1)), p.z.sub(z)).toVar();
}

export function sampleRoom(field, actor) {
  const { settings, frame, origin, extent, source, enabled } = field;
  const rotate = v => vec3(dot(v.xz, frame.xy), v.y, dot(v.xz, vec2(frame.y, frame.x.negate())));
  return Fn(() => {
    const result = vec3(0).toVar();
    const normal = actor ? rotate(normalWorld).toVar() : rotate(normalLocal);
    const active = actor ? enabled : enabled.mul(source.w);
    If(active.greaterThan(0), () => {
      const point = rotate(positionWorld.sub(origin)).toVar();
      const local = point.sub(vec3(frame.z, 0, frame.w));
      const uvw = local.div(extent).toVar();
      const margin = actor ? 0 : SHELL_TOLERANCE;
      If(local.greaterThanEqual(vec3(-margin)).all().and(local.lessThanEqual(extent.add(margin)).all()), () => {
        const moving = lookup(field, uvw, true);
        const weight = moving.a.max(0.5);
        let fade = 1;
        if (actor) {
          const ambient = lookup(field, uvw, false);
          const edge = uvw.min(uvw.oneMinus()).mul(extent).div(settings.edge);
          fade = edge.x.min(edge.z).clamp(0, 1);
          result.assign(ambient.rgb.mul(roomFireGain).add(openingFill.mul(ambient.a)).div(weight).mul(fade));
        }
        const direct = incident(source.xyz.sub(point), normal, settings);
        result.addAssign(moving.rgb.div(weight).add(direct).mul(vec3(...settings.colour)).mul(source.w).mul(fade));
      });
    });
    return result.mul(enabled);
  })();
}
