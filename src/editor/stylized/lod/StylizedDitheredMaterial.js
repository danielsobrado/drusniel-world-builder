import { distanceNormalsEnabled, atlasOverlapNodes } from '../forest/distanceNormals.js';
import {
  attribute,
  bool,
  float,
  mix,
  normalViewGeometry,
  normalize,
  positionGeometry,
  positionView,
  positionWorld,
  step,
  smoothstep,
  vec3,
} from 'three/tsl';
import { authoredTexture } from '../AuthoredTextureNode.js';
import { balanceCrownLight, crownClusterTint } from '../forest/crownLighting.js';
import { canopyPainterlyHarmony, crownSkyLight, foliageEdgeShare, foliageCutoutEdgeEnabled, foliageFringeLight } from '../forest/foliageLight.js';
import { canonicalFromRender } from '../../weather/wind/worldWindState.js';
import { orientedScreenDitherThreshold } from './screenDither.js';
import { timedFadeNode } from './timedFade.js';
import { characterOcclusionKeep } from '../../character/CharacterOcclusion.js';
import { setPreInstancePosition } from './preInstancePosition.js';
import { applyCanopySnow, canopySnowCap, canopySnowTransmission, crownUpNode, trunkSnow, trunkSnowCap, withStormSnow } from '../forest/canopySnow.js';
import { applyTreeFoliageSnowSurface } from '../forest/TreeFoliageSurface.js';
import { shapeTreePosition, treeTrunkScaleNode } from '../forest/treeCrownShape.js';
import { inheritCoatCoverage } from '../surfaceCoatings/CoatCoverage.js';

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
  branchSnow = null,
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
      balanceCrownLight(material);
      if (material.foliageHeightRatioNode) {
        const near = smoothstep(8, 18, positionView.length()).oneMinus().mul(signedFade.abs().clamp(0, 1));
        variation = variation.mul(mix(vec3(1), material.foliageHeightRatioNode, near));
      }
      variation = variation.mul(canopyPainterlyHarmony({
        canonicalXZ: canonicalFromRender(positionWorld.xz),
        worldPos: positionWorld,
        seed,
        label: 'crown',
      })).mul(crownClusterTint(seed));
    }
    material.colorNode = material.colorNode.mul(variation);
    if (material.emissiveNode) material.emissiveNode = material.emissiveNode.mul(variation);
    if (leafTint) {
      // Snow on the crown's upward faces; w is the tree's canopy snow.
      const overlap = distanceNormalsEnabled() ? atlasOverlapNodes(leafTint.w, signedFade) : null;
      if (overlap && material.foliageCrownNormalNode) material.foliageHandoffNode = overlap.progress;
      const cap = canopySnowCap(withStormSnow(overlap?.snow ?? leafTint.w),
        crownUpNode(crownBounds, branchSnow?.shape), branchSnow);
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
        const fringe = foliageEdgeShare(material, alpha, cut, sourceOpacity,
          exposure.mul(cap.oneMinus()).mul(skyShare.mul(0.5).add(0.5)));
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
    if (kind === 'leaf' && material.foliageVisibilityNode) {
      const sky = crownSkyLight(material.foliageVisibilityNode, material.foliageSnowNode ?? float(0));
      material.emissiveNode = material.emissiveNode?.add(sky) ?? sky;
    }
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
  // What stands between the third-person camera and the player dissolves (CharacterOcclusion.js). Leaf cards cast no
  // shadow (a crown casts through crownShadowCaster.js); a trunk does, and keeps the whole of it.
  const open = kind === 'leaf' || kind === 'trunk' ? characterOcclusionKeep() : null;
  const alive = kind === 'leaf' ? attribute('instanceMorphology', 'vec3').y.greaterThan(0) : null;
  const keep = open && alive ? open.and(alive) : open ?? alive;
  if (keep) {
    if (kind === 'trunk') material.maskShadowNode ??= material.maskNode ?? bool(true);
    material.maskNode = material.maskNode ? material.maskNode.and(keep) : keep;
  }
  material.alphaTest = cut;
  material.transparent = false;
  material.depthWrite = true;
  return material;
}
