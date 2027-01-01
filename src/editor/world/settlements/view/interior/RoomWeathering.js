import { Fn, If, dot, float, mix, normalLocal, positionWorld, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';

function deposits({ field, settings, counts, condition, output, ready }, detail) {
  const { origin, frame, extent, enabled } = field;
  const half = 0.5 / settings.side;
  return Fn(() => {
    const result = vec4(0).toVar();
    const grain = detail.toVar();
    const local = positionWorld.sub(origin);
    const p = vec2(dot(local.xz, frame.xy), dot(local.xz, vec2(frame.y, frame.x.negate())));
    const uv = p.sub(frame.zw).div(extent.xz);
    const h = local.y;
    const inside = uv.greaterThanEqual(vec2(0)).all().and(uv.lessThanEqual(vec2(1)).all())
      .and(h.greaterThanEqual(-0.02)).and(h.lessThanEqual(extent.y.add(0.01)));
    If(ready.mul(enabled).greaterThan(0).and(inside), () => {
      const at = uv.clamp(half, 1 - half);
      const sample = offset => texture(output, vec2(at.x.add(offset).mul(0.5), at.y)).level(0).toVar();
      const support = sample(0), air = sample(1);
      const horizontal = normalLocal.y.max(0);
      const vertical = normalLocal.y.abs().oneMinus().max(0);
      const floor = smoothstep(0.015, 0.065, h.abs()).oneMinus();
      const y = support.w.div(support.z.max(0.0001));
      const joint = smoothstep(0, settings.contactRadius, h.sub(y).abs()).oneMinus().mul(support.z);
      const contact = support.y.mul(floor).max(joint);
      const seed = counts.w.mul(0.013);
      const tide = p.x.mul(2.7).add(seed).sin().mul(p.y.mul(3.8).sub(seed).sin());
      const variation = tide.mul(0.15).add(grain.mul(0.35)).add(1);
      const traffic = support.x.mul(horizontal).mul(floor).mul(contact.oneMinus()).mul(condition.z);
      const shelter = air.z.mul(0.38).add(air.w.mul(0.62));
      const ground = smoothstep(0, settings.dampHeight, h.max(0).div(variation.max(0.25))).oneMinus();
      const damp = ground.mul(air.z).mul(condition.x).mul(air.w.mul(0.4).add(0.6));
      const source = air.y.div(air.x.max(0.0001));
      const smoke = smoothstep(0, 0.55, h.sub(source)).mul(air.x)
        .mul(vertical.max(normalLocal.y.negate()).max(0));
      const dirt = contact.add(shelter.mul(ground)).mul(traffic.oneMinus())
        .mul(condition.y.mul(0.7).add(0.3));
      const soot = smoke.mul(condition.w.mul(-0.5).add(1));
      result.assign(vec4(traffic, dirt, damp, soot).mul(variation).clamp(0, 1).mul(enabled));
    });
    return result;
  })();
}

export function weatherSurface(surface, key, wear) {
  const { settings } = wear;
  const masks = deposits(wear, surface.reliefNoise ?? float(0));
  const polish = masks.x.mul(settings.polish);
  const grime = masks.y.mul(settings.grime);
  const moisture = masks.z.mul(settings.damp * (key === 'wood' ? 0.35 : 1));
  const soot = masks.w.mul(settings.soot);
  const dark = vec3(1).sub(vec3(0.74, 0.85, 1).mul(grime))
    .mul(vec3(1).sub(vec3(1, 0.85, 0.78).mul(moisture)))
    .mul(vec3(1).sub(vec3(0.92, 0.96, 1).mul(soot)));
  const tint = dark.mul(polish.mul(0.65).add(1)).mul(surface.tint ?? 1);
  const roughness = surface.roughness.add(grime.add(soot).mul(0.24))
    .sub(polish).sub(moisture.mul(0.5)).clamp(0.08, 1);
  const normal = surface.normal
    ? mix(surface.normal, normalLocal.normalize(), polish.add(moisture).min(1)).normalize()
    : undefined;
  return { ...surface, tint, normal, roughness };
}
