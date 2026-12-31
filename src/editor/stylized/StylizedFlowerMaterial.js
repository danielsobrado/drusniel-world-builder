import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  cos,
  float,
  max,
  min,
  mix,
  normalGeometry,
  oneMinus,
  positionLocal,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  stylizedDirtMask,
  stylizedNaturalTrailMask,
  stylizedPathWearMask,
  wrapNoiseOrigin,
} from './StylizedNoiseNodes.js';
import { createSurfaceClassNodes } from './SurfaceMaskNodes.js';
import { vegetationResponseEnabled, vegetationResponseSettings } from './forest/vegetationResponse.js';
import { sampleWorldWindCanonical, windExposure, windWaveCoordinates } from '../weather/wind/worldWindState.js';
import { createMeadowGroundShading } from './meadow/MeadowGroundShading.js';
import { applyCloudShadow } from './CloudShadow.js';
import { applyJungleMist } from './ambient/jungleMistOutput.js';
import { applySkywardNormal, cutoutFringe, foliageCutoutEdgeEnabled, foliageFringeLight, foliageSkyFill } from './forest/foliageLight.js';
import { foliageMaterialClass } from './forest/FoliageNodeMaterial.js';
import { createFlowerPalette } from './FlowerPalette.js';
import { sampleGroundContactAt } from './groundContact/GroundContactState.js';
import { surfaceMaskTextureUv } from '../world/SurfaceMaskTexture.js';

const GUST_MAX = 3.5;
const SECONDARY_SHARE = 0.35;

export function flowerWindPadding({ flowers, wind }) {
  if (!vegetationResponseEnabled('V06')) return 1;
  const exposure = vegetationResponseSettings().wind.max;
  const swing = (1 + SECONDARY_SHARE + Math.abs(wind.turbulence)) * Math.abs(flowers.windStrength);
  return flowers.maxSize ** 2 * (GUST_MAX * (swing * exposure + Math.abs(flowers.windLean))
    + exposure * Math.abs(flowers.bendAmplitude));
}

function colorNode(value) {
  const color = new THREE.Color(value);
  return vec3(color.r, color.g, color.b);
}

export function createStylizedFlowerMaterial({
  textures,
  surfaceMaskTexture,
  tileTexture = null,
  chunkCenter,
  chunkWorldSize,
  time,
  config,
}) {
  const base = attribute('instanceBase', 'vec3');
  const parameters = attribute('instanceParams', 'vec4');
  // Four species columns side by side; parameters.w is the species.
  const flowerUv = vec2(uv().x.add(parameters.w).mul(0.25), uv().y);
  const localUv = vec2(
    base.x.div(chunkWorldSize).add(0.5),
    float(0.5).sub(base.z.div(chunkWorldSize)),
  );
  const worldXZ = base.xz.add(wrapNoiseOrigin(chunkCenter));
  const surface = texture(surfaceMaskTexture, surfaceMaskTextureUv(localUv, surfaceMaskTexture));
  const tile = tileTexture ? texture(tileTexture, localUv) : null;
  const ground = tile ? createMeadowGroundShading(config, tile, worldXZ) : null;
  const petals = tile ? createFlowerPalette(config, tile) : null;
  // Stems stand clear of the sward, so they take its mid-blade green, not the root.
  const stem = ground ? mix(ground.root, ground.tip, 0.55) : colorNode(config.flowers.colorStem);
  const surfaceClass = createSurfaceClassNodes(surface);
  const naturalTrailConfig = config.path?.naturalTrail;
  const naturalTrail = naturalTrailConfig?.enabled
    ? stylizedNaturalTrailMask(worldXZ, {
      scale: float(naturalTrailConfig.scale),
      level: float(naturalTrailConfig.level),
      width: float(naturalTrailConfig.width),
      softness: float(naturalTrailConfig.softness),
      warp: float(naturalTrailConfig.warp),
    }).mul(surfaceClass.grass)
    : float(0);
  const pathWear = stylizedPathWearMask(max(surface.r, naturalTrail), worldXZ, {
    vergeWidth: float(config.path?.vergeWidth ?? 0.45),
    vergeCut: float(config.path?.vergeCut ?? 0.72),
    edgeScale: float(config.path?.edgeScale ?? 0.42),
    edgeWarp: float(config.path?.edgeWarp ?? 0.18),
  });
  const dirt = max(pathWear.wear, stylizedDirtMask(worldXZ, {
    scale: float(config.dirt.scale),
    coverage: float(config.dirt.coverage),
    softness: float(config.dirt.softness),
    warp: float(config.dirt.warp),
  }));
  const alive = oneMinus(step(config.flowers.dirtMax, dirt)).mul(surfaceClass.landGrass);

  const angle = parameters.x;
  const size = parameters.y;
  const rotationX = cos(angle).mul(positionLocal.x).sub(sin(angle).mul(positionLocal.z));
  const rotationZ = sin(angle).mul(positionLocal.x).add(cos(angle).mul(positionLocal.z));
  const localHeight = positionLocal.y.mul(size);
  const heightMask = localHeight.mul(localHeight);
  // The same world wind field the grass bends to, so a gust front crosses
  // flowers and blades together. `worldXZ` is canonical, like the grass's.
  // Noise repeats, but shelter and travelling wind are anchored to the unwrapped root.
  const rootXZ = vegetationResponseEnabled('V06') ? base.xz.add(chunkCenter) : worldXZ;
  const groundContact = sampleGroundContactAt(rootXZ, { canonical: true });
  const worldWind = sampleWorldWindCanonical(rootXZ);
  const windDirection = worldWind.direction;
  const gustScale = worldWind.envelope.clamp(0.35, GUST_MAX);
  // Wave phase against the prevailing wind, not the local field: on a planet-scale
  // map the latter scatters neighbouring patches onto unrelated phases
  // (windWaveCoordinates).
  const exposure = windExposure(rootXZ, windDirection, { family: 'flower', field: worldWind, canonical: true, context: groundContact });
  const windWave = windWaveCoordinates(rootXZ);
  const primary = sin(windWave.along.mul(config.wind.frequency)
    .add(time.mul(config.wind.speed)));
  const secondary = sin(windWave.along.mul(config.wind.frequency * 2.6)
    .add(time.mul(config.wind.speed * 1.8))
    .add(1.3)).mul(SECONDARY_SHARE);
  const turbulence = sin(windWave.across.mul(config.wind.frequency * 1.9)
    .add(time.mul(config.wind.speed * 0.7))
    .add(2.6)).mul(config.wind.turbulence);
  const swing = primary.add(secondary).add(turbulence).mul(config.flowers.windStrength).mul(heightMask);
  const wind = windDirection.mul(
    (exposure ? swing.mul(exposure) : swing)
      .add(float(config.flowers.windLean).mul(heightMask))
      .mul(gustScale),
  );
  const flex = sin(localHeight.mul(config.flowers.bendFrequency)
    .add(time.mul(config.wind.speed * 0.4))
    .add(worldXZ.x.mul(0.7)))
    .mul(config.flowers.bendAmplitude)
    .mul(heightMask);
  const bend = exposure ? flex.mul(exposure) : flex;
  const slopeSink = groundContact.inside.mul(float(0.02).add(groundContact.normal.y.oneMinus().mul(0.04)));
  const finalPosition = vec3(
    base.x.add(rotationX.mul(size)).add(wind.x).add(bend),
    base.y.add(localHeight).sub(slopeSink),
    base.z.add(rotationZ.mul(size)).add(wind.y),
  ).mul(vec3(1, alive, 1));

  const mask = texture(textures.mask, flowerUv).r;
  const zones = texture(textures.zones, flowerUv).rgb;
  const shade = texture(textures.shade, flowerUv).r;
  const isRed = max(0, zones.r.sub(max(zones.g, zones.b)));
  const isGreen = max(0, zones.g.sub(max(zones.r, zones.b)));
  const isBlue = max(0, zones.b.sub(max(zones.r, zones.g)));
  const isWhite = min(zones.r, min(zones.g, zones.b));
  const total = isRed.add(isGreen).add(isBlue).add(isWhite);
  const petalColors = petals?.colors ?? [colorNode(config.flowers.colorR), colorNode(config.flowers.colorG), colorNode(config.flowers.colorB)];
  const weighted = petalColors[0].mul(isRed)
    .add(petalColors[1].mul(isGreen))
    .add(petalColors[2].mul(isBlue))
    .add(stem.mul(isWhite));
  const petal = step(0.01, total);
  const palette = mix(stem, weighted.div(max(total, 0.001)), petal);
  const flowerGroundAo = float(1)
    .sub(groundContact.contact.mul(0.32))
    .sub(groundContact.canopy.mul(0.16))
    .clamp(0.48, 1)
    .toVarying('flowerGroundAo');
  const stemBaseAo = mix(float(0.62), float(1), smoothstep(0, 0.28, uv().y));
  const flowerColor = palette.mul(mix(float(0.3), float(1.1), shade))
    .mul(config.flowers.brightness).mul(stemBaseAo).mul(flowerGroundAo);

  const material = new (foliageMaterialClass(THREE.MeshLambertNodeMaterial))({ side: THREE.DoubleSide });
  material.positionNode = finalPosition;
  const nx = cos(angle).mul(normalGeometry.x).sub(sin(angle).mul(normalGeometry.z));
  const nz = sin(angle).mul(normalGeometry.x).add(cos(angle).mul(normalGeometry.z));
  const slope = wind.add(vec2(bend, 0)).mul(2).div(localHeight.max(.05));
  // A stem is a thin cylinder: however the wind bends its card, part of it faces the sky.
  const bladeNormal = vec3(nx, normalGeometry.y.sub(nx.mul(slope.x).add(nz.mul(slope.y))).max(0.35), nz).normalize();
  const normal = mix(groundContact.normal, bladeNormal, smoothstep(0, 0.35, uv().y)).normalize();
  material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz.toVarying('flowerBentNormal').normalize();
  applySkywardNormal(material);
  // Petals are thin: low sun wraps round and through them, so flat heads stay
  // white instead of taking only the blue sky term.
  material.foliageTransmissionNode = mix(float(.18), float(.45), petal);
  material.foliageWrapDiffuseNode = petal.mul(0.6);
  material.opacityNode = mask.mul(alive);
  material.alphaTest = 0.5;
  material.colorNode = flowerColor;
  material.emissiveNode = foliageSkyFill(flowerColor, .1).mul(mix(float(0.45), float(1), stemBaseAo));
  if (foliageCutoutEdgeEnabled()) {
    const fringe = cutoutFringe(mask, material.alphaTest).mul(isWhite).mul(0.35);
    material.colorNode = flowerColor.mul(fringe.oneMinus());
    material.emissiveNode = material.emissiveNode.add(foliageFringeLight(fringe));
  }
  material.transparent = false;
  applyCloudShadow(material, config.sky);
  applyJungleMist(material, config.ambientEffects);
  if (ground) material.addEventListener('dispose', () => ground.dispose());
  if (petals) material.addEventListener('dispose', () => petals.dispose());
  // On-demand QA accounting includes node-only lookup textures explicitly.
  material.resourceTextures = [ground?.map, petals?.map].filter(Boolean);
  return material;
}
