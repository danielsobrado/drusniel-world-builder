import { AdditiveBlending, BackSide, BoxGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { Fn, Loop, cameraPosition, float, mix, modelWorldMatrixInverse, positionLocal,
  sin, smoothstep, time, vec2, vec3, vec4 } from 'three/tsl';
import settings from '../../../config/held-light.yaml?compiled';

const { volume } = settings;
if (!Number.isInteger(volume.samples) || volume.samples < 2 || volume.samples > 32
  || !(volume.pulse >= 0 && volume.pulse < 1) || !(volume.sway >= 0 && volume.sway <= 0.3)
  || ![volume.extinction, volume.frequency].every(n => Number.isFinite(n) && n > 0)
  || ![volume.core, volume.edge].every(rgb => Array.isArray(rgb) && rgb.length === 3
    && rgb.every(n => Number.isFinite(n) && n >= 0))) {
  throw new Error('Invalid held flame profile');
}

export function flamePulse() {
  const t = time.mul(volume.frequency);
  return sin(t).mul(0.5).add(sin(t.mul(1.73)).mul(0.32)).add(sin(t.mul(0.47)).mul(0.18))
    .mul(volume.pulse).add(1);
}

// March from the far face to the eye in a unit box. The hot core and tip share one volume.
function radiance() {
  return Fn(() => {
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const ray = eye.sub(positionLocal).normalize().toVar();
    const travel = float(0.5).sub(positionLocal.mul(ray.sign())).div(ray.abs().max(0.00001));
    const step = travel.x.min(travel.y).min(travel.z).max(0).div(volume.samples).toVar();
    const p = positionLocal.add(ray.mul(step.mul(0.5))).toVar();
    const total = vec3(0).toVar();
    const clock = time.mul(volume.frequency).toVar();
    const pulse = flamePulse().toVar();
    Loop(volume.samples, () => {
      const h = p.y.add(0.5).div(pulse).toVar();
      const phase = h.mul(10).sub(clock);
      const curl = vec2(sin(phase), sin(phase.mul(1.37).add(1))).mul(h.mul(volume.sway));
      const q = p.xz.sub(curl);
      const wisp = sin(phase.mul(1.8).add(q.x.mul(19))).mul(sin(q.y.mul(23).sub(clock)));
      const radius = h.oneMinus().max(0).mul(0.33).add(0.015);
      const r = q.length().div(radius).add(wisp.mul(0.18));
      const cap = smoothstep(0.68, 0.96, h.add(wisp.mul(0.08))).oneMinus();
      const density = smoothstep(0.28, 1, r).oneMinus().mul(cap).mul(smoothstep(0, 0.07, h));
      const heat = smoothstep(0.12, 0.88, r.mul(0.6).add(h.mul(0.95))).oneMinus();
      const colour = mix(vec3(...volume.edge), vec3(...volume.core), heat);
      const opacity = density.mul(step).mul(-volume.extinction).exp().oneMinus();
      total.assign(mix(total, colour, opacity));
      p.addAssign(ray.mul(step));
    });
    return total.mul(pulse);
  })();
}

export function torchFlame() {
  const material = new MeshBasicNodeMaterial({ side: BackSide, transparent: true,
    blending: AdditiveBlending, depthWrite: false, fog: false });
  material.colorNode = radiance();
  const mesh = new Mesh(new BoxGeometry(), material);
  const width = settings.radius * 5;
  mesh.scale.set(width, settings.flame * 1.65, width);
  mesh.position.y = settings.flame * 0.78;
  mesh.name = 'held-flame-volume';
  return mesh;
}
