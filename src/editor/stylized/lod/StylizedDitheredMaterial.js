import {
  attribute,
  dot,
  float,
  floor,
  fract,
  mix,
  normalViewGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  step,
  smoothstep,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import { authoredTexture } from '../AuthoredTextureNode.js';
import { canopyPainterlyHarmony, cutoutFringe, foliageCutoutEdgeEnabled, foliageFringeLight } from '../forest/foliageLight.js';
import { worldNoiseField } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';
import { canonicalFromRender } from '../../weather/wind/worldWindState.js';
import { orientedScreenDitherThreshold } from './screenDither.js';
import { timedFadeNode } from './timedFade.js';
import { characterOcclusionKeep } from '../../character/CharacterOcclusion.js';
import { setPreInstancePosition } from './preInstancePosition.js';
import { applyCanopySnow, canopySnowCap, canopySnowTransmission, crownUpNode, trunkSnow, trunkSnowCap, withStormSnow } from '../forest/canopySnow.js';
import { applyTreeFoliageSnowSurface } from '../forest/TreeFoliageSurface.js';
import { shapeTreePosition, treeTrunkScaleNode } from '../forest/treeCrownShape.js';
import { inheritCoatCoverage } from '../surfaceCoatings/CoatCoverage.js';

/**
 * Share of a crown's 25 cm cells that cast a sun shadow. A crown is porous: with
 * every leaf casting, a closed deciduous wood halved its ground brightness
 * (101 to 56) and lost its lit-to-shade contrast (2026-11-12 captures). The
 * cells sit in the prototype's own space, so the dapple does not swim.
 */
const CROWN_SHADOW_COVER = 0.6;

function crownShadowCell() {
  const cell = floor(positionGeometry.mul(4));
  return fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)).lessThan(CROWN_SHADOW_COVER);
}

export function createSourceOpacityNode(material) {
  if (material.opacityNode) return material.opacityNode;
  // Keep the implicit UV node so TextureNode applies loader-provided
  // KHR_texture_transform matrices from optimized glTF assets.
  let opacity = material.map ? authoredTexture(material.map).a : null;
  if (material.alphaMap) {
    const alphaMapOpacity = authoredTexture(material.alphaMap).g;
    opacity = opacity ? opacity.mul(alphaMapOpacity) : alphaMapOpacity;
  }
  const scalarOpacity = Number.isFinite(material.opacity) ? material.opacity : 1;
  if (scalarOpacity < 1) {
    opacity = opacity ? opacity.mul(scalarOpacity) : float(scalarOpacity);
  }
  return opacity;
}

/**
 * Per-tree crown and trunk shape about the prototype's pivot. It must act in the
 * prototype's own space, so it runs before the instance matrix (see
 * preInstancePosition); applied after it, the scale pulled every crown toward the
 * mesh origin and parted it from its trunk by tens of metres. The source
 * material's wind stays in `positionNode`, after instancing, in world axes.
 */
function applyMorphology(material, kind, pivot) {
  if (kind !== 'leaf' && kind !== 'trunk') return;
  const morphology = attribute('instanceMorphology', 'vec3');
  // A tagged prototype (StylizedTreeView) is shaped as one tree; anything else
  // keeps the plain scale about its pivot.
  const band = material.userData.treeCrownBand ?? null;
  const horizontalScale = kind === 'leaf' ? morphology.x : treeTrunkScaleNode(morphology.z);
  const verticalScale = kind === 'leaf' ? morphology.y : float(1);
  const pivotX = float(pivot.x);
  const pivotY = float(pivot.y);
  const pivotZ = float(pivot.z);
  setPreInstancePosition(material, (position) => {
    const shaped = band ? shapeTreePosition(position, {
      kind, center: pivot, band, morphology, seed: attribute('instanceDither', 'vec3').y,
    }) : vec3(
      position.x.sub(pivotX).mul(horizontalScale).add(pivotX),
      position.y.sub(pivotY).mul(verticalScale).add(pivotY),
      position.z.sub(pivotZ).mul(horizontalScale).add(pivotZ),
    );
    if (kind !== 'trunk') return shaped;
    const root = attribute('instanceRootPlane', 'vec3');
    const weight = smoothstep(0, root.z.max(0.001), position.y).oneMinus();
    return vec3(shaped.x, shaped.y.add(shaped.x.mul(root.x).add(shaped.z.mul(root.y)).mul(weight)), shaped.z);
  });
  material.userData.treeMorphologyPivot = [pivot.x, pivot.y, pivot.z];
  material.userData.treeMorphologyPivotY = pivot.y;
}

/**
 * `tinted` adds a per-instance vec3 on top of the scalar brightness variation,
 * and the canopy snow cap from its w; `crownBounds` (the leaf part's bounds)
 * gathers that cap onto the crown's top.
 * `kind` selects the per-instance tree morphology transform. Other scatter layers
 * keep the identity morphology written by the shared instance runtime.
 */
export function createDitheredMaterial(sourceMaterial, {
  tinted = false,
  kind = null,
  morphologyPivot = null,
  morphologyPivotY = 0,
  crownBounds = null,
  timedFade = false,
} = {}) {
  // Coat coverage lives beside the material, not in the userData clone() copies.
  const material = inheritCoatCoverage(sourceMaterial, sourceMaterial.clone());
  // A classic material's clone() drops node properties; keep a position node the
  // source layer gave it (ground-detail wind).
  if (sourceMaterial.positionNode && !material.positionNode) material.positionNode = sourceMaterial.positionNode;
  // …and its emission: a textured crown's sky fill and backlight live there.
  if (sourceMaterial.emissiveNode && !material.emissiveNode) material.emissiveNode = sourceMaterial.emissiveNode;
  // Packed per-instance scalars; see createGeometry in StylizedLodRuntime for why these
  // share one attribute rather than taking a vertex buffer each.
  const dither = attribute('instanceDither', 'vec3');
  const signedFade = dither.x;
  const seed = dither.y;
  const colorVariation = dither.z;
  const sourceOpacity = createSourceOpacityNode(material);
  const cut = sourceOpacity ? Math.max(0.001, sourceMaterial.alphaTest ?? 0.32) : 0.5;
  // `timedFade` rows may carry a fade clock instead of a value (timedFade.js).
  const fadeMask = step(
    orientedScreenDitherThreshold(seed, signedFade),
    timedFade ? timedFadeNode(signedFade) : signedFade.abs(),
  );
  // Dither the LOD transition, not the texture's alpha. Multiplying alpha into
  // the threshold made partially transparent leaf texels sample a new random
  // screen pattern even at fade=1, so a stationary crown sparkled as the camera
  // moved. At full coverage this now resolves to the original stable cutout.
  material.opacityNode = sourceOpacity ? sourceOpacity.mul(fadeMask) : fadeMask;
  if (material.colorNode) {
    const leafTint = tinted ? attribute('instanceLeafTint', 'vec4') : null;
    let variation = leafTint ? leafTint.xyz.mul(colorVariation) : colorVariation;
    if (kind === 'leaf') {
      variation = variation.mul(canopyPainterlyHarmony({
        canonicalXZ: canonicalFromRender(positionWorld.xz),
        worldPos: positionWorld,
        seed,
        label: 'crown',
      }));
    }
    // One mesh, many crowns: each tree reads its own patch of the world noise
    // (by its seed) as warm-lit vs cool-shaded leaf masses a couple of metres across.
    // Per vertex and mild; per-pixel noise on textured crowns paints camouflage.
    const clump = kind === 'leaf'
      ? mix(
        vec3(0.94, 0.96, 0.97),
        vec3(1.05, 1.04, 0.98),
        varying(worldNoiseField(WORLD_NOISE_LAYERS.macro)(positionGeometry.xz.mul(0.045).add(vec2(seed.mul(17.3), seed.mul(5.1)))).b, 'crownClump'),
      )
      : null;
    material.colorNode = material.colorNode.mul(clump ? variation.mul(clump) : variation);
    if (material.emissiveNode) material.emissiveNode = material.emissiveNode.mul(variation);
    if (leafTint) {
      // Snow on the crown's upward faces; w is the tree's canopy snow.
      const cap = canopySnowCap(withStormSnow(leafTint.w), crownUpNode(crownBounds));
      const snowed = applyCanopySnow({
        color: material.colorNode,
        emissive: material.emissiveNode,
        cap,
      });
      if (material.foliageTransmissionNode) {
        material.foliageTransmissionNode = canopySnowTransmission(material.foliageTransmissionNode, cap);
      }
      applyTreeFoliageSnowSurface(material, cap);
      material.colorNode = snowed.color;
      material.emissiveNode = snowed.emissive;
      if (foliageCutoutEdgeEnabled() && kind === 'leaf' && material.map && sourceOpacity) {
        const alpha = authoredTexture(material.map).a;
        const exposure = material.foliageVisibilityNode ?? float(1);
        const skyShare = crownUpNode(crownBounds).clamp(0, 1);
        const fringe = cutoutFringe(alpha, cut, sourceOpacity).mul(exposure).mul(cap.oneMinus())
          .mul(skyShare.mul(0.5).add(0.5));
        material.colorNode = material.colorNode.mul(fringe.oneMinus());
        const air = foliageFringeLight(fringe, skyShare);
        material.emissiveNode = material.emissiveNode?.add(air) ?? air;
      }
    } else if (kind === 'trunk') {
      // The tree's canopy snow, carried in the trunk's morphology x.
      const trunkSnowAmount = withStormSnow(attribute('instanceMorphology', 'vec3').x);
      const groundHeight = sourceMaterial.treeGroundHeightNode ?? positionGeometry.y;
      const snowCap = trunkSnowCap(trunkSnowAmount, groundHeight).toVar();
      material.colorNode = trunkSnow(material.colorNode, trunkSnowAmount, groundHeight);
      if (material.roughnessNode) material.roughnessNode = mix(material.roughnessNode, float(0.95), snowCap);
      // Soften deep bark grooves under packed root/limb snow so vertical fissures do not stripe white drifts.
      if (material.normalNode) {
        material.normalNode = normalize(mix(material.normalNode, normalViewGeometry, snowCap.mul(0.72)));
      }
    }
    // Untinted atmosphere (distance air in-scatter & sky-edge dissolve) is composed
    // AFTER per-instance leaf/autumn tinting so horizon haze stays true to the sky.
    if (material.foliageAtmosphereNode) {
      material.emissiveNode = material.emissiveNode
        ? material.emissiveNode.add(material.foliageAtmosphereNode)
        : material.foliageAtmosphereNode;
    }
  }
  applyMorphology(
    material,
    kind,
    morphologyPivot ?? { x: 0, y: morphologyPivotY, z: 0 },
  );
  // Canopy between the third-person camera and the player dithers open around
  // the player's silhouette. Leaves only. The cut is measured from the view
  // camera and means nothing in the shadow pass, so crowns that cast
  // (`crownShadows`) get a shadow mask without it.
  if (kind === 'leaf') {
    const alive = attribute('instanceMorphology', 'vec3').y.greaterThan(0);
    const keep = characterOcclusionKeep().and(alive);
    const casts = alive.and(crownShadowCell());
    material.maskShadowNode = material.maskNode ? material.maskNode.and(casts) : casts;
    material.maskNode = material.maskNode ? material.maskNode.and(keep) : keep;
  }
  material.alphaTest = cut;
  material.transparent = false;
  material.depthWrite = true;
  return material;
}
