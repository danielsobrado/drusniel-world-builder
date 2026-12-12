import * as THREE from 'three/webgpu';
import { CoastalImpactSpray } from '../../src/editor/stylized/CoastalImpactSpray.js';
import { resolveOceanSpray } from '../../src/editor/water/OceanSprayConfig.js';

const RESOLUTION = 256;

/** Exercise the actual instanced particle shader and pool, including rebasing. */
export async function offshoreSprayCase({ renderer }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0);
  const camera = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
  const origin = { x: -4_226_432, z: 278_528 };
  const canonical = { ...origin };
  const floatingOrigin = {
    getState: () => origin,
    toRender: (x, z) => ({ x: x - origin.x, z: z - origin.z }),
  };
  const moveCamera = () => {
    const { x, z } = floatingOrigin.toRender(canonical.x, canonical.z);
    camera.position.set(x, 1, z + 8);
    camera.lookAt(x, 1, z);
    camera.updateMatrixWorld();
  };
  const settings = resolveOceanSpray({ enabled: true, highMaxDroplets: 4, highMaxMist: 1 });
  const pool = new CoastalImpactSpray({ scene, floatingOrigin, settings, qualityTier: 'high', offshore: true });
  const target = new THREE.RenderTarget(RESOLUTION, RESOLUTION);
  const previous = renderer.getRenderTarget();
  const record = (x, mist, life) => ({
    x: canonical.x + x, y: 1, z: canonical.z, birth: 10,
    vx: 0.5, vy: 0.8, vz: 0, life, mist,
    size: mist ? 0.65 : 0.25, opacity: 0.8, gravity: mist ? 0.04 : 1,
  });
  const draw = async () => {
    moveCamera();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, RESOLUTION, RESOLUTION);
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 8) count++;
    }
    return count;
  };
  try {
    pool.beginFrame(10);
    const accepted = [
      pool.appendParticle(record(-1, false, 0.5)),
      pool.appendParticle(record(0, true, 2)),
      pool.appendParticle(record(1, true, 2)),
      pool.appendParticle(record(1, false, 0.5)),
      pool.appendParticle(record(2, false, 0.5)),
      pool.appendParticle(record(3, false, 0.5)),
    ];
    pool.update(10.2);
    const fullCount = pool.geometry.instanceCount;
    const visiblePixels = await draw();
    origin.x += 32;
    origin.z -= 16;
    pool.update(10.2);
    const rebasedPixels = await draw();
    const rebaseError = Math.abs(rebasedPixels - visiblePixels);
    pool.update(10.6);
    const remaining = pool.geometry.instanceCount;
    const survivingMist = pool.records[0]?.mist === true;
    pool.update(12.1);
    const expired = pool.geometry.instanceCount === 0 && !pool.mesh.visible;
    pool.reset();
    pool.beginFrame(1);
    const reused = pool.appendParticle({ ...record(0, false, 0.5), birth: 1 });
    pool.update(1.2);
    return {
      accepted, fullCount, visiblePixels, rebasedPixels, rebaseError, remaining, survivingMist, expired, reused,
      pass: accepted.join(',') === 'true,true,false,true,true,false'
        && fullCount === 4 && visiblePixels > 20 && rebaseError <= 4
        && remaining === 1 && survivingMist && expired && reused,
    };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
    pool.dispose();
  }
}
