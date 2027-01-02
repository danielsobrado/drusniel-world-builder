import { crown as crownSettings, finish } from '../../../config/VisualFinish.js';
import { atlasNormalShare, distanceNormalsEnabled } from '../forest/distanceNormals.js';
import { environmentSurface } from '../../environment/EnvironmentLookNodes.js';
import { frameUniform } from '../../../render/FrameUniforms.js';
import { applyJungleMist } from '../ambient/jungleMistOutput.js';
import { balanceCrownLight, crownAtlasNormal } from '../forest/crownLighting.js';
import {
  canopyPainterlyHarmony, crownSkyLight, crownLocalGroundBounce, foliageEdgeShare, foliageCutoutEdgeEnabled,
  foliageFringeLight, treeBarkEmission, treeFoliageAtmosphereEmission, treeFoliageSurfaceEmission,
} from '../forest/foliageLight.js';
import { decodeTreeCanopyVisibilityNode, decodeTreeFoliageMaskNode } from './TreeImpostorNormalEncoding.js';
import { perObjectTexture } from '../../materials/TerrainSlotBindings.js';
import * as THREE from 'three/webgpu';
import {
  atan,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  float,
  cross,
  dot,
  smoothstep,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  mod,
  normalize,
  positionGeometry,
  positionLocal,
  sin,
  step,
  storage,
  texture,
  uint,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { sampleWorldSurfaceContextAt } from '../worldSurfaceContext/WorldSurfaceContextState.js';
import {
  TREE_COLOR_VARIATION_MIN,
  TREE_COLOR_VARIATION_RANGE,
  unpackImpostorWidthNode,
} from '../forest/TreeAppearance.js';
import { applyCanopySnow, canopySnowCap, canopySnowTransmission, withStormSnow } from '../forest/canopySnow.js';
import { foliageMaterialClass } from '../forest/FoliageNodeMaterial.js';
import { orientedScreenDitherThreshold } from '../lod/screenDither.js';
import { assignTreeFoliageMaterialData } from '../../../render/postprocessing/PostProcessingMaterialData.js';
import { forestGusts } from '../../weather/wind/windExposure.js';
import { canonicalFromRender, sampleWorldWind, windWaveCoordinates } from '../../weather/wind/worldWindState.js';
import { applyTreeFoliageSnowSurface, configureTreeFoliageSurface } from '../forest/TreeFoliageSurface.js';
import { resolveTreeFoliageSettings, resolveTreeBarkSettings } from '../forest/treeSurfaceSettings.js';
import { wetSurfaceRoughness } from '../forest/TreeWetSurface.js';
import { surfaceWetnessUniform } from '../../weather/surfaceWetness.js';

const TWO_PI = Math.PI * 2;
export const IMPOSTOR_BATCH_KEY = 'treeImpostorBatch';

export function createImpostorCameraUniforms() {
  return {
    cameraRight: { value: new THREE.Vector3(1, 0, 0) },
    cameraUp: { value: new THREE.Vector3(0, 1, 0) },
    sphericalBlend: { value: 0 },
    time: { value: 0 },
  };
}

export function buildImpostorBatchMaterialData(atlas, extras = null) {
  const lowElevation = atlas.lowElevationDegrees * Math.PI / 180;
  const highElevation = atlas.highElevationDegrees * Math.PI / 180;
  const elevationSpan = Math.max(0.0001, highElevation - lowElevation);
  const gutter = Math.max(0, atlas.gutter ?? 0);
  const tileScale = Math.max(0.001, (atlas.tileSize - gutter * 2) / atlas.tileSize);
  const tileOffset = gutter / atlas.tileSize;
  return {
    atlas,
    atlasSize: new THREE.Vector4(atlas.width, atlas.height, atlas.centerY ?? 0, 0),
    atlasGrid: new THREE.Vector4(atlas.columns, atlas.rows, lowElevation, elevationSpan),
    atlasTile: new THREE.Vector2(tileScale, tileOffset),
    ...(extras ?? {}),
  };
}

function createPlaceholderTexture(pixel, colorSpace) {
  const texture = new THREE.DataTexture(new Uint8Array(pixel), 1, 1);
  if (colorSpace) texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createPlaceholderAtlas(templateAtlas) {
  const albedo = createPlaceholderTexture([255, 255, 255, 255], templateAtlas.albedo?.colorSpace);
  const normal = createPlaceholderTexture([128, 128, 255, 255], templateAtlas.normal?.colorSpace);
  return {
    atlas: { ...templateAtlas, albedo, normal },
    dispose() {
      albedo.dispose();
      normal.dispose();
    },
  };
}

export function impostorMaterialCacheKey(atlas, mode) {
  return JSON.stringify([
    mode,
    distanceNormalsEnabled(),
    Boolean(atlas.foliageLighting),
    Boolean(atlas.barkLighting),
    atlas.albedo?.colorSpace ?? null,
    atlas.normal?.colorSpace ?? null,
    atlas.foliageSurface ?? null,
    atlas.branchSnow ?? null,
    atlas.barkSurface ?? null,
  ]);
}

/**
 * Coverage-weighted bilinear blend of four impostor atlas views.
 * Alpha uses the unweighted bilinear blend so silhouettes morph smoothly,
 * while albedo RGB and normal RGBA (view normal + foliage mask / visibility)
 * are weighted by each view's coverage so empty background texels never
 * darken crown edges, twist normals, or misclassify rim foliage as bark.
 */
export function blendImpostorViews(a00, a10, a01, a11, n00, n10, n01, n11, columnBlend, rowBlend) {
  const c0 = columnBlend.oneMinus();
  const r0 = rowBlend.oneMinus();
  const w00 = c0.mul(r0).mul(a00.a);
  const w10 = columnBlend.mul(r0).mul(a10.a);
  const w01 = c0.mul(rowBlend).mul(a01.a);
  const w11 = columnBlend.mul(rowBlend).mul(a11.a);
  const alpha = w00.add(w10).add(w01).add(w11);
  const invWeight = float(1).div(max(alpha, float(1e-4)));
  const albedoRgb = a00.rgb.mul(w00)
    .add(a10.rgb.mul(w10))
    .add(a01.rgb.mul(w01))
    .add(a11.rgb.mul(w11))
    .mul(invWeight);
  const normalSample = n00.mul(w00)
    .add(n10.mul(w10))
    .add(n01.mul(w01))
    .add(n11.mul(w11))
    .mul(invWeight);
  return { albedo: vec4(albedoRgb, alpha), normalSample };
}

export function treeImpostorBarkEmission(color, foliageMask, worldNormal, atlas) {
  // Billboard vertices are in [-.5,.5], not prototype metres. Restore height
  // above the foot so ground bounce fades over the same band as live bark.
  return treeBarkEmission(color, {
    height: positionGeometry.y.mul(atlas.height).add(atlas.centerY),
    up: worldNormal.y,
    // Far trees: past the WSC window, where the spatial ambient is the hemisphere anyway.
    ambient: false,
  }).mul(foliageMask.oneMinus());
}

function createMaterial({ atlas, readTransform, readParameters, readAppearance, ambientEffects, perObject = false }) {
  const defaultCameraRight = new THREE.Vector3(1, 0, 0);
  const defaultCameraUp = new THREE.Vector3(0, 1, 0);
  const cameraRight = perObject
    ? uniform(defaultCameraRight.clone()).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.cameraUniforms?.cameraRight.value ?? defaultCameraRight)
    : uniform(defaultCameraRight);
  const cameraUp = perObject
    ? uniform(defaultCameraUp.clone()).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.cameraUniforms?.cameraUp.value ?? defaultCameraUp)
    : uniform(defaultCameraUp);
  const sphericalBlend = perObject
    ? uniform(0).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.cameraUniforms?.sphericalBlend.value ?? 0)
    : uniform(0);
  const time = perObject
    ? uniform(0).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.cameraUniforms?.time.value ?? 0)
    : uniform(0);
  const windStrength = frameUniform(0.03);
  const templateData = perObject ? buildImpostorBatchMaterialData(atlas) : null;
  const atlasSizeNode = perObject
    ? uniform(templateData.atlasSize.clone()).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.atlasSize ?? templateData.atlasSize)
    : null;
  const atlasGridNode = perObject
    ? uniform(templateData.atlasGrid.clone()).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.atlasGrid ?? templateData.atlasGrid)
    : null;
  const atlasTileNode = perObject
    ? uniform(templateData.atlasTile.clone()).onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.atlasTile ?? templateData.atlasTile)
    : null;
  const atlasWidth = perObject ? atlasSizeNode.x : atlas.width;
  const atlasHeight = perObject ? atlasSizeNode.y : atlas.height;
  const atlasCenterY = perObject ? atlasSizeNode.z : atlas.centerY;
  const atlasColumns = perObject ? atlasGridNode.x : atlas.columns;
  const atlasRows = perObject ? atlasGridNode.y : atlas.rows;
  const atlasMaxRow = perObject ? max(float(0), atlasRows.sub(1)) : Math.max(0, atlas.rows - 1);
  const lowElevation = perObject ? atlasGridNode.z : atlas.lowElevationDegrees * Math.PI / 180;
  const elevationSpan = perObject
    ? atlasGridNode.w
    : Math.max(0.0001, (atlas.highElevationDegrees * Math.PI / 180) - (atlas.lowElevationDegrees * Math.PI / 180));
  const gutter = Math.max(0, atlas.gutter ?? 0);
  const tileScale = perObject ? atlasTileNode.x : Math.max(0.001, (atlas.tileSize - gutter * 2) / atlas.tileSize);
  const tileOffset = perObject ? atlasTileNode.y : gutter / atlas.tileSize;
  const transform = readTransform();
  const parameters = readParameters();
  const appearance = readAppearance();
  const scale = transform.w;
  // Crown width and canopy snow share x (TreeAppearance.packImpostorWidth).
  const { width: widthScale, snow: canopySnow } = unpackImpostorWidthNode(appearance.x);
  const right = normalize(cameraRight);
  const up = normalize(mix(vec3(0, 1, 0), cameraUp, sphericalBlend));
  const normalUp = normalize(cameraUp);
  const backward = normalize(cross(right, normalUp));
  const local = positionLocal;
  const field = sampleWorldWind(transform.xz);
  const wave = windWaveCoordinates(canonicalFromRender(transform.xz));
  const crownWeight = local.y.add(0.5).clamp(0, 1).pow(2);
  // Same slow, lean-dominated sway as the live crown (treeSway.js), so a tree
  // does not change rhythm when it hands over to its impostor.
  const seedPhase = parameters.z.mul(TWO_PI);
  const sway = sin(time.mul(0.85).add(seedPhase).add(wave.along.mul(0.06))).mul(0.65)
    .add(sin(time.mul(0.85 * 1.73).add(seedPhase.mul(1.9)).add(1.3)).mul(0.35));
  const shelter = forestGusts();
  const envelope = field.envelope.clamp(0.35, 3.5);
  const canopyOffset = sway.mul(0.35).add(0.65)
    .mul(windStrength)
    .mul(shelter ? envelope.mul(field.shelter.mul(1 - shelter.crown).add(shelter.crown)) : envelope)
    .mul(scale).mul(crownWeight);
  const worldPosition = transform.xyz
    .add(right.mul(local.x.mul(atlasWidth).mul(scale).mul(widthScale)))
    .add(up.mul(local.y.mul(atlasHeight).mul(scale)))
    // Keep the foot planted. Wind moves the crown in world axes; the old
    // screen-right offset slid the whole tree and turned whenever the camera did.
    .add(vec3(field.direction.x, 0, field.direction.y).mul(canopyOffset));

  const viewDelta = cameraPosition.sub(transform.xyz);
  const localAzimuth = mod(atan(viewDelta.x, viewDelta.z).sub(parameters.x).add(TWO_PI), TWO_PI);
  const columnPosition = localAzimuth.div(TWO_PI).mul(atlasColumns);
  const column0 = mod(floor(columnPosition), atlasColumns);
  const column1 = mod(column0.add(1), atlasColumns);
  const columnBlend = fract(columnPosition);
  const elevation = atan(viewDelta.y, length(viewDelta.xz));
  const overhead = clamp(
    elevation.sub(lowElevation).div(elevationSpan),
    0,
    1,
  );
  const rowPosition = overhead.mul(atlasMaxRow);
  const row0 = floor(rowPosition);
  const row1 = min(row0.add(1), atlasMaxRow);
  const rowBlend = fract(rowPosition);
  const localUv = uv().mul(tileScale).add(tileOffset);
  const perObjectAtlasTextures = perObject
    ? {
      albedo: perObjectTexture(atlas.albedo, null, (object) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.atlas?.albedo),
      normal: perObjectTexture(atlas.normal, null, (object) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.atlas?.normal),
    }
    : null;
  const sampleAtlas = (fieldName, column, row) => {
    const sampleUv = vec2(
      localUv.x.add(column).div(atlasColumns),
      localUv.y.add(row).div(atlasRows),
    );
    return perObject
      ? perObjectAtlasTextures[fieldName].sample(sampleUv)
      : texture(atlas[fieldName], sampleUv);
  };
  const { albedo, normalSample } = blendImpostorViews(
    sampleAtlas('albedo', column0, row0),
    sampleAtlas('albedo', column1, row0),
    sampleAtlas('albedo', column0, row1),
    sampleAtlas('albedo', column1, row1),
    sampleAtlas('normal', column0, row0),
    sampleAtlas('normal', column1, row0),
    sampleAtlas('normal', column0, row1),
    sampleAtlas('normal', column1, row1),
    columnBlend,
    rowBlend,
  );
  const foliageMask = decodeTreeFoliageMaskNode(normalSample.a);
  const decoded = normalSample.rgb.mul(2).sub(1);
  const viewNormal = atlas.foliageLighting
    ? crownAtlasNormal(decoded, uv(), foliageMask, atlas.foliageSurface?.crownProfile === 'conifer', overhead, atlasNormalShare(parameters.y))
    : decoded;
  const worldNormal = normalize(
    right.mul(viewNormal.x)
      .add(normalUp.mul(viewNormal.y))
      .add(backward.mul(viewNormal.z)),
  );
  const variation = parameters.z
    .mul(TREE_COLOR_VARIATION_RANGE)
    .add(TREE_COLOR_VARIATION_MIN);
  // Match near-crown per-tree hue temperature, macro landscape patch harmony, and world-space strokes.
  const harmony = canopyPainterlyHarmony({
    canonicalXZ: canonicalFromRender(worldPosition.xz),
    worldPos: worldPosition,
    seed: parameters.z,
    label: 'impostor',
  });
  const colorMultiplier = mix(
    vec3(variation),
    appearance.yzw.mul(variation).mul(harmony),
    foliageMask,
  );
  const signedFade = parameters.y;
  const fadeMask = step(
    orientedScreenDitherThreshold(parameters.z, signedFade),
    signedFade.abs(),
  );

  const barkSurface = resolveTreeBarkSettings({ barkSurface: atlas.barkSurface ?? {} });
  const material = new (foliageMaterialClass(THREE.MeshStandardNodeMaterial))({
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  material.positionNode = worldPosition;
  const barkWet = surfaceWetnessUniform.mul(barkSurface.enabled ? 0.7 : 0).mul(foliageMask.oneMinus());
  const pigment = albedo.rgb.mul(colorMultiplier).mul(barkWet.mul(barkSurface.wetStrength * 0.45).oneMinus());
  let crown = pigment;
  if (finish.woodland) {
    const softness = varying(smoothstep(...crownSettings.distance, length(viewDelta)).mul(crownSettings.softness), 'woodlandSoftness');
    crown = mix(pigment, vec3(dot(pigment, vec3(0.2126, 0.7152, 0.0722))), foliageMask.mul(softness));
  }
  const wscRaw = sampleWorldSurfaceContextAt(transform.xz, { includeBase: true, includeEco: false });
  const wscGround = varying(vec4(wscRaw.albedo, wscRaw.validity), 'impostorWscGround');
  const localGroundBounce = crownLocalGroundBounce(wscGround.xyz, wscGround.w);
  const surface = configureTreeFoliageSurface(material, {
    settings: resolveTreeFoliageSettings({ foliageLighting: atlas.foliageSurface ?? {} }),
    visibility: decodeTreeCanopyVisibilityNode(normalSample.a), color: crown,
  });
  // The crown's snow cap, on the atlas's own normals and only on foliage texels.
  const cap = canopySnowCap(withStormSnow(canopySnow).mul(foliageMask), worldNormal.y, atlas.branchSnow);
  const snowed = applyCanopySnow({
    color: crown,
    emissive: atlas.foliageLighting
      ? treeFoliageSurfaceEmission(crown, surface.visibility, localGroundBounce).mul(foliageMask)
      : null,
    cap,
  });
  if (atlas.barkLighting) {
    const barkFill = treeImpostorBarkEmission(crown, foliageMask, worldNormal, { height: atlasHeight, centerY: atlasCenterY });
    snowed.emissive = snowed.emissive ? snowed.emissive.add(barkFill) : barkFill;
  }
  if (atlas.foliageLighting) {
    balanceCrownLight(material, foliageMask);
    material.foliageTransmissionNode = foliageMask.mul(canopySnowTransmission(material.foliageTransmissionNode ?? float(0.8), cap));
    const air = treeFoliageAtmosphereEmission().mul(foliageMask);
    snowed.emissive = snowed.emissive.add(air).add(crownSkyLight(surface.visibility, cap, foliageMask));
  }
  if (material.foliageWetnessNode) material.foliageWetnessNode = material.foliageWetnessNode.mul(foliageMask);
  if (material.foliageNeedleSpecularNode) material.foliageNeedleSpecularNode = material.foliageNeedleSpecularNode.mul(foliageMask);
  applyTreeFoliageSnowSurface(material, cap);
  // Canopy AO belongs only to foliage; bark uses its own baked material grade.
  if (material.foliageVisibilityNode) {
    material.foliageVisibilityNode = mix(float(1), surface.visibility, foliageMask);
    material.aoNode = material.foliageVisibilityNode;
  }
  if (barkSurface.enabled) material.roughnessNode = mix(
    wetSurfaceRoughness(float(barkSurface.roughness), barkWet, barkSurface), material.roughnessNode ?? float(0.9), foliageMask,
  );
  if (foliageCutoutEdgeEnabled() && atlas.foliageLighting) {
    const fringe = foliageEdgeShare(material, albedo.a, 0.5, albedo.a, foliageMask.mul(surface.visibility).mul(cap.oneMinus()), null);
    snowed.color = snowed.color.mul(fringe.oneMinus());
    snowed.emissive = snowed.emissive.add(foliageFringeLight(fringe, worldNormal.y.clamp(0, 1)));
  }
  material.colorNode = environmentSurface('canopy', snowed.color).color;
  material.emissiveNode = snowed.emissive;
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(worldNormal, 0)).xyz);
  // Keep atlas alpha stable at full coverage. Feeding it into the stochastic
  // fade threshold re-dithered every soft foliage edge in screen space and made
  // distant crowns shimmer during camera motion.
  material.opacityNode = albedo.a.mul(fadeMask);
  material.alphaTest = 0.5;
  material.transparent = false;
  material.depthWrite = true;
  material.fog = true;
  applyJungleMist(material, ambientEffects);
  assignTreeFoliageMaterialData(material);
  return {
    material,
    uniforms: { cameraRight, cameraUp, sphericalBlend, time, windStrength },
  };
}

export function createCpuTreeImpostorMaterial(atlas, ambientEffects = null) {
  return createMaterial({
    atlas,
    ambientEffects,
    readTransform: () => attribute('instanceTransform', 'vec4'),
    readParameters: () => attribute('instanceImpostorParams', 'vec4'),
    readAppearance: () => attribute('instanceImpostorAppearance', 'vec4'),
  });
}

export function createSharedCpuTreeImpostorMaterial(templateAtlas, ambientEffects = null) {
  const placeholder = createPlaceholderAtlas(templateAtlas);
  const built = createMaterial({
    atlas: placeholder.atlas,
    ambientEffects,
    perObject: true,
    readTransform: () => attribute('instanceTransform', 'vec4'),
    readParameters: () => attribute('instanceImpostorParams', 'vec4'),
    readAppearance: () => attribute('instanceImpostorAppearance', 'vec4'),
  });
  return {
    ...built,
    dispose() {
      built.material.dispose();
      placeholder.dispose();
    },
  };
}

export function createSharedGpuTreeImpostorMaterial({
  templateAtlas,
  capacity,
  instanceIndex,
  ambientEffects = null,
}) {
  const placeholder = createPlaceholderAtlas(templateAtlas);
  const placeholderBuffers = {
    transformBuffer: new THREE.StorageBufferAttribute(new Float32Array(4), 4),
    parameterBuffer: new THREE.StorageBufferAttribute(new Float32Array(4), 4),
    appearanceBuffer: new THREE.StorageBufferAttribute(new Float32Array(4), 4),
    visibleBuffer: new THREE.StorageBufferAttribute(new Uint32Array(1), 1),
  };
  const perObjectStorage = (name, type) => storage(placeholderBuffers[name], type, capacity)
    .toReadOnly()
    .onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.[name] ?? placeholderBuffers[name]);
  const transformRead = perObjectStorage('transformBuffer', 'vec4');
  const parameterRead = perObjectStorage('parameterBuffer', 'vec4');
  const appearanceRead = perObjectStorage('appearanceBuffer', 'vec4');
  const visibleRead = perObjectStorage('visibleBuffer', 'uint');
  const fallbackOrigin = new THREE.Vector3();
  const originUniform = uniform(fallbackOrigin.clone())
    .onObjectUpdate(({ object }) => object?.userData?.[IMPOSTOR_BATCH_KEY]?.originValue ?? fallbackOrigin);
  const built = createMaterial({
    atlas: placeholder.atlas,
    ambientEffects,
    perObject: true,
    readTransform: () => {
      const transform = transformRead.element(visibleRead.element(uint(instanceIndex)));
      return vec4(transform.xyz.sub(originUniform), transform.w);
    },
    readParameters: () => parameterRead.element(visibleRead.element(uint(instanceIndex))),
    readAppearance: () => appearanceRead.element(visibleRead.element(uint(instanceIndex))),
  });
  return {
    ...built,
    dispose() {
      built.material.dispose();
      placeholder.dispose();
      for (const buffer of Object.values(placeholderBuffers)) buffer.dispose?.();
    },
  };
}

export function createGpuTreeImpostorMaterial({
  atlas,
  transformRead,
  parameterRead,
  appearanceRead,
  visibleRead,
  instanceIndex,
  originUniform,
  ambientEffects = null,
}) {
  return createMaterial({
    atlas,
    ambientEffects,
    readTransform: () => {
      const transform = transformRead.element(visibleRead.element(instanceIndex));
      return vec4(transform.xyz.sub(originUniform), transform.w);
    },
    readParameters: () => parameterRead.element(visibleRead.element(instanceIndex)),
    readAppearance: () => appearanceRead.element(visibleRead.element(instanceIndex)),
  });
}
