import { Fn, If, attribute, cameraPosition, dot, float, frontFacing, max, min, mix, normalWorldGeometry, positionWorld, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';
import { town } from '../../config/VisualFinish.js';
import { roomAtlas } from './RoomAtlas.js';

export function paneRoom(base, lit, dusk) {
  const frame = attribute('paneFrame', 'vec4');
  return Fn(() => {
    const result = base.toVar();
    const ray = positionWorld.sub(cameraPosition);
    const weight = smoothstep(...town.windowFade, ray.length()).oneMinus();
    If(frontFacing.and(frame.z.greaterThan(0.99)).and(weight.greaterThan(0)), () => {
      const n = normalWorldGeometry;
      const d = ray.div(ray.length().max(0.00001));
      const xy = vec2(dot(d, vec3(n.z, 0, n.x.negate())), d.y.mul(frame.w));
      const z = max(dot(d, n).negate(), 0.06);
      const edge = step(vec2(0), xy).sub(0.5).sub(frame.xy).abs().div(xy.abs().max(0.00001));
      const back = float(town.roomDepth).div(z);
      const t = min(back, min(edge.x, edge.y));
      const hit = frame.xy.add(xy.mul(t)).add(0.5);
      const depth = t.div(back);
      const side = edge.x.lessThan(edge.y);
      const rear = back.lessThanEqual(min(edge.x, edge.y));
      const face = rear.select(0, side.select(1, xy.y.lessThan(0).select(2, 3)));
      const coords = rear.select(hit, side.select(vec2(depth, hit.y), vec2(hit.x, depth)));
      const atlasUv = coords.clamp(0.025, 0.975).add(vec2(face, frame.z.round().sub(1))).mul(0.25);
      const scene = texture(roomAtlas(), atlasUv).level(0).rgb;
      const gain = dusk.oneMinus().mul(town.day).add(lit.mul(town.night));
      result.assign(mix(base, base.mul(0.42).add(scene.mul(gain)), weight));
    });
    return result;
  })();
}
