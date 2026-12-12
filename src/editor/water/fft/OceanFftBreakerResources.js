import * as THREE from 'three/webgpu';
import { exp, int, mix, oneMinus, screenCoordinate, smoothstep, texture, uniform, vec4 } from 'three/tsl';
import { oceanBreakerStep } from './OceanBreakerConfig.js';
import { mipChainTexels } from './OceanFftGpuLayout.js';

export const OCEAN_BREAKER_FIELDS = Object.freeze(['displacement', 'gradientDiagonal', 'gradientCross']);

function makeTarget(topology, name) {
  const target = new THREE.RenderTarget(topology.size, topology.size, {
    depth: topology.cascades, type: THREE.HalfFloatType, format: THREE.RGFormat,
    colorSpace: THREE.NoColorSpace, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, stencilBuffer: false,
  });
  target.texture.name = `ocean-fft-${name}`;
  return target;
}

/** One optional set of fields per runtime; no per-chunk resources or CPU readback. */
export class OceanFftBreakerResources {
  constructor(topology, settings) {
    this.settings = settings;
    this.fields = Object.fromEntries(OCEAN_BREAKER_FIELDS.map(name => [name, makeTarget(topology, name)]));
    this.history = [makeTarget(topology, 'foam-a'), makeTarget(topology, 'foam-b')];
    this.bytes = mipChainTexels(topology.size) * topology.cascades * 4 * (OCEAN_BREAKER_FIELDS.length + this.history.length);
    this.index = 0;
    this.previousTime = NaN;
    this.dt = uniform(0);
    this.allocated = [false, false];
    this.warmed = false;
    this.drift = uniform(new THREE.Vector2());
    const diagonal = texture(this.fields.gradientDiagonal.texture);
    const cross = texture(this.fields.gradientCross.texture);
    const makePasses = (source = null) => {
      const history = source ? texture(source.texture) : null;
      return topology.tileSizes.map((tile, layer) => {
        const uv = screenCoordinate.xy.div(topology.size);
        const sample = (field, point) => field.sample(point).depth(int(layer)).level(0);
        const d = sample(diagonal, uv).xy.mul(settings.chop);
        const c = sample(cross, uv).x.mul(settings.chop);
        const jacobian = d.x.add(1).mul(d.y.add(1)).sub(c.mul(c));
        const density = oneMinus(smoothstep(settings.fullJacobian, settings.onsetJacobian, jacobian));
        let foam = density;
        if (history) {
          const previous = sample(history, uv.sub(this.drift.mul(this.dt.div(tile)))).x;
          const rate = density.mul(settings.injectionPerSecond);
          const total = rate.add(1 / settings.lifetimeSeconds);
          const equilibrium = rate.div(total);
          foam = mix(equilibrium, previous, exp(total.mul(this.dt).negate()));
        }
        foam = foam.clamp(0, 1);
        const material = new THREE.NodeMaterial();
        material.name = `ocean-foam-step-${layer}`;
        material.fragmentNode = vec4(foam, density, 0, 1);
        return new THREE.QuadMesh(material);
      });
    };
    this.seedPasses = makePasses();
    this.passes = this.history.map(source => makePasses(source));
  }

  update(renderer, timeSeconds, wind) {
    const { reset, dt } = oceanBreakerStep(this.previousTime, timeSeconds, this.settings.maxHistoryGapSeconds);
    this.dt.value = dt;
    const speed = wind.windSpeed * this.settings.windDriftFraction;
    this.drift.value.set(Math.cos(wind.windDirection) * speed, Math.sin(wind.windDirection) * speed);
    this.render(renderer, reset ? this.seedPasses : this.passes[this.index]);
    if (!this.warmed) {
      // Both ping-pong pipelines are compiled in the first validated dispatch.
      // dt=0 leaves the seeded history intact, and every source is initialized.
      this.render(renderer, this.passes[this.index]);
      this.render(renderer, this.passes[this.index]);
      this.warmed = true;
    }
    this.previousTime = timeSeconds;
  }

  render(renderer, passes) {
    const next = 1 - this.index;
    const target = this.history[next];
    for (let layer = 0; layer < passes.length; layer++) {
      target.texture.generateMipmaps = !this.allocated[next] || layer === passes.length - 1;
      renderer.setRenderTarget(target, layer);
      passes[layer].render(renderer);
    }
    this.allocated[next] = true;
    this.index = next;
  }

  invalidate() { this.previousTime = NaN; }

  get textures() {
    return Object.freeze({
      ...Object.fromEntries(OCEAN_BREAKER_FIELDS.map(name => [name, this.fields[name].texture])),
      foam: this.history[this.index].texture,
    });
  }

  dispose() {
    for (const target of [...Object.values(this.fields), ...this.history]) target.dispose();
    for (const passes of [this.seedPasses, ...this.passes]) for (const quad of passes) quad.material.dispose();
  }
}
