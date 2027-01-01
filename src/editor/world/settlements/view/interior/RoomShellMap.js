import { DataArrayTexture, HalfFloatType, LinearFilter, Vector3, Vector4 } from 'three/webgpu';
import { abs, cameraPosition, dot, max, mix, modelWorldMatrix, normalLocal, positionLocal, positionWorld, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { openingNight } from './OpeningLight.js';
import { SHELL_CHANNELS, SHELL_LAYERS, shellExtent, shellLayout } from './RoomShellLayout.js';

/** The active room's shell light (RoomShellBake) on the GPU, read in the room's own frame. */
export class RoomShellMap {
  constructor(field, weight, { bake, relief, daylight, sheen }) {
    Object.assign(this, { field, weight, bake, relief, sheen, balance: daylight });
    const { side } = bake;
    this.texture = new DataArrayTexture(new Uint16Array(side * side * SHELL_LAYERS * SHELL_CHANNELS), side, side, SHELL_LAYERS);
    this.texture.type = HalfFloatType;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    /** Texels to the second column, to the walls and to the side walls, and texels a metre. */
    this.layout = uniform(new Vector4(1, 1, 1, 1));
    this.extent = uniform(new Vector3(1, 1, 1));
    this.ready = uniform(0);
    this.hearth = uniform(new Vector4());
  }

  clear() {
    this.ready.value = this.hearth.value.w = 0;
  }

  install({ shell }, data, height, hearthAt) {
    this.clear();
    if (!data) return;
    const { side } = this.bake, extent = shellExtent(shell, height), layout = shellLayout(extent, this.bake);
    const layer = side * layout.used * SHELL_CHANNELS;
    if (data.length !== layer * SHELL_LAYERS) throw new Error('Invalid room shell map');
    for (let i = 0; i < SHELL_LAYERS; i++) this.texture.image.data.set(data.subarray(i * layer, (i + 1) * layer), i * side * side * SHELL_CHANNELS);
    this.texture.needsUpdate = true;
    this.layout.value.set(layout.column, layout.rows, layout.rows + layout.rise, 1 / layout.size);
    this.extent.value.fromArray(extent);
    if (hearthAt) this.hearth.value.set(...hearthAt, 1);
    this.ready.value = 1;
  }

  /** Between the room's frame and the world's. The frame mirrors z, so the turn is its own inverse. */
  turn(v) {
    const { frame } = this.field;
    return vec3(dot(v.xz, frame.xy), v.y, dot(v.xz, vec2(frame.y, frame.x.negate())));
  }

  local(world) {
    const { frame, origin } = this.field;
    return this.turn(world.sub(origin)).sub(vec3(frame.z, 0, frame.w));
  }

  /** 1 in this room, 0 in every other that shares its materials. For the vertex stage. */
  inside() {
    const { bake: { wallReach }, extent, ready, weight } = this;
    const p = this.local(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz);
    const within = step(-wallReach, p).mul(step(p, extent.add(wallReach)));
    return within.x.mul(within.y).mul(within.z).mul(ready).mul(weight);
  }

  /** Gains on the light of the openings and on the even light a room has without them, `share` of the way to this room's. Moonlight keeps its own. */
  daylight(share) {
    const { openings, ambient } = this.balance;
    share = openingNight.oneMinus().mul(share);
    return { openings: mix(1, openings, share), ambient: mix(1, ambient, share) };
  }

  /** 1 on the floor, ceiling and walls of this room, by the rule the bake left their shade out with (onShell). */
  coverage() {
    const { bake: { facing, floorReach, wallReach }, extent } = this;
    const p = this.local(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz), n = this.turn(normalLocal);
    const gap = n.lessThan(0).select(extent.sub(p), p);
    const on = step(facing, abs(n)).mul(step(gap, vec3(wallReach, floorReach, wallReach))).mul(step(-floorReach, gap));
    return max(on.x, max(on.y, on.z)).mul(this.inside());
  }

  /**
   * `{ mask, fire, sky, open, lean, right, weight }`: `mask` for the vertex stage, fire and openings as the vertices would hold them,
   * how open the spot is, and the world direction the fire's light leans in, shorter the more sources share it.
   */
  sample() {
    const { bake: { side }, layout, extent } = this;
    const p = this.local(positionWorld), n = this.turn(normalLocal), a = abs(n);
    const level = a.y.greaterThan(max(a.x, a.z)), across = a.x.greaterThan(a.z), far = n.x.add(n.y).add(n.z).lessThan(0);
    const at = level.select(p.xz, across.select(p.zy, p.xy)), size = level.select(extent.xz, across.select(extent.zy, extent.xy));
    const corner = vec2(far.select(layout.x, 0), level.select(0, across.select(layout.z, layout.y)));
    const uv = corner.add(at.clamp(0, size).mul(layout.w).clamp(0.5, size.mul(layout.w).sub(0.5))).div(side);
    const read = layer => texture(this.texture, uv).depth(layer).level(0);
    const fire = read(0), sky = read(1), lean = read(2);
    const { emitters } = this.field;
    return { mask: this.coverage(), right: this.field.frame.xy, weight: this.weight.mul(this.ready), fire: fire.rgb.mul(mix(emitters.y, emitters.x, fire.a)), sky: sky.rgb, open: sky.a,
      lean: this.turn(lean.xyz).div(max(lean.w, 1e-4)) };
  }

  /** Toward the hearth from anywhere else in the room, as the map's `lean`. */
  hearthLean() {
    const { frame } = this.field;
    const toward = this.turn(this.hearth.xyz.sub(vec3(frame.z, 0, frame.w)).sub(this.local(positionWorld)));
    return toward.normalize().mul(this.hearth.w).mul(this.weight);
  }

  dispose() {
    this.texture.dispose();
  }
}

/**
 * How much more or less of a light that leans along `lean` a surface turned by its relief takes
 * than its flat face does. `lean` is a unit vector, or shorter for light from several sides.
 */
export function reliefGain(normal, face, lean, { strength, wrap, range: [low, high] }) {
  const turned = face.add(normal.sub(face).mul(strength)).normalize();
  const spread = lean.length().oneMinus().max(0).add(wrap);
  return max(dot(turned, lean), 0).add(spread).div(max(dot(face, lean), 0).add(spread)).clamp(low, high);
}

/**
 * The sheen of a fire on worn boards and dressed stone: its light `arriving` at the surface from
 * `lean`, off a GGX lobe as broad as the roughness and the flames make it.
 */
export function fireSheen({ normal, roughness, gain }, lean, arriving, { strength, spread }) {
  const light = lean.div(lean.length().max(1e-4)), view = cameraPosition.sub(positionWorld).normalize();
  const sum = light.add(view), half = sum.div(sum.length().max(1e-4));
  const alpha = roughness.mul(roughness).add(spread).clamp(0.09, 1), square = alpha.mul(alpha);
  const peak = dot(normal, half).clamp(0, 1).pow(2).mul(square.sub(1)).add(1);
  const facing = dot(normal, light).clamp(0, 1), seen = dot(normal, view).clamp(0.05, 1);
  const masking = x => x.mul(alpha.oneMinus()).add(alpha);
  const fresnel = dot(view, half).clamp(0, 1).oneMinus().pow(5).mul(0.96).add(0.04);
  const lobe = square.div(peak.mul(peak)).div(masking(facing).add(masking(seen)).mul(2)).mul(smoothstep(0, 0.1, facing));
  return arriving.mul(lobe.mul(fresnel).mul(lean.length().min(1)).mul(gain).mul(strength));
}
