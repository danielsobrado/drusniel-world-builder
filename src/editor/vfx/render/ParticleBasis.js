import { abs, cos, cross, float, Fn, If, mat3, mix, normalize, sin, step, vec3 } from 'three/tsl';

/** Keep all orientations in the same sorted instanced draw. */
export function particleBasis({ lighting, center, size, rotation, axisData: c, orient, conditional = false }) {
  if (!conditional) {
    const cosR = cos(rotation);
    const sinR = sin(rotation);
  
    // Camera-facing, rotated.
    const camX = vec3(lighting.cameraRight).mul(cosR).add(vec3(lighting.cameraUp).mul(sinR));
    const camY = vec3(lighting.cameraUp).mul(cosR).sub(vec3(lighting.cameraRight).mul(sinR));
    // Axial: long side on the axis, broad side turned toward the camera.
    const axis = normalize(c.xyz);
    const toCamera = normalize(vec3(lighting.cameraPosition).sub(center));
    const axisSide = normalize(cross(axis, toCamera).add(vec3(lighting.cameraRight).mul(1e-4)));
    // Planar: lies in the plane whose normal is the axis (ground rings, decals in air).
    const reference = mix(vec3(0, 0, 1), vec3(1, 0, 0), step(0.99, abs(axis.z)));
    const planeT = normalize(cross(reference, axis));
    const planeB = cross(axis, planeT);
    const planeX = planeT.mul(cosR).add(planeB.mul(sinR));
    const planeY = planeB.mul(cosR).sub(planeT.mul(sinR));
  
    const wCamera = float(1).sub(step(0.5, orient));
    const wAxis = step(0.5, orient).sub(step(1.5, orient));
    const wPlane = step(1.5, orient);
    const basisX = camX.mul(wCamera).add(axisSide.mul(wAxis)).add(planeX.mul(wPlane));
    const basisY = camY.mul(wCamera).add(axis.mul(wAxis)).add(planeY.mul(wPlane));
    const extentY = mix(size, c.w, wAxis);
  
    return { basisX, basisY, extentY };
  }
  const basis = Fn(() => {
    const x = vec3(0).toVar();
    const y = vec3(0).toVar();
    const extent = float(size).toVar();
    If(orient.lessThan(0.5), () => {
      const cr = cos(rotation).toVar();
      const sr = sin(rotation).toVar();
      x.assign(vec3(lighting.cameraRight).mul(cr).add(vec3(lighting.cameraUp).mul(sr)));
      y.assign(vec3(lighting.cameraUp).mul(cr).sub(vec3(lighting.cameraRight).mul(sr)));
    }).ElseIf(orient.lessThan(1.5), () => {
      const axis = normalize(c.xyz).toVar();
      const toCamera = normalize(vec3(lighting.cameraPosition).sub(center));
      x.assign(normalize(cross(axis, toCamera).add(vec3(lighting.cameraRight).mul(1e-4))));
      y.assign(axis);
      extent.assign(c.w);
    }).Else(() => {
      const axis = normalize(c.xyz).toVar();
      const reference = mix(vec3(0, 0, 1), vec3(1, 0, 0), step(0.99, abs(axis.z)));
      const t = normalize(cross(reference, axis)).toVar();
      const b = cross(axis, t).toVar();
      const cr = cos(rotation).toVar();
      const sr = sin(rotation).toVar();
      x.assign(t.mul(cr).add(b.mul(sr)));
      y.assign(b.mul(cr).sub(t.mul(sr)));
    });
    return mat3(x, y, vec3(extent, 0, 0));
  })().toVar();
  return { basisX: basis.element(0), basisY: basis.element(1), extentY: basis.element(2).x };
}
