import { atmosphericLayerBudget } from './AtmosphericPassAdmission.js';
import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';
import * as THREE from 'three/webgpu';
import {
  mrt,
  normalView,
  output,
  packNormalToRGB,
  pass,
  renderOutput,
  velocity,
} from 'three/tsl';
import { packMaterialDataNode } from './PostProcessingMaterialData.js';
import { createPostProcessingTopologySignature } from './nodes/PostCommon.js';
import { createDebugViewNode } from './nodes/DebugViewNode.js';
import { AmbientOcclusionNode } from './nodes/AmbientOcclusionNode.js';
import { BloomNode } from './nodes/BloomNode.js';
import { CinematicDofNode } from './nodes/CinematicDofNode.js';
import { ContrastSharpenNode } from './nodes/ContrastSharpenNode.js';
import { HierarchicalDepthNode } from './nodes/HierarchicalDepthNode.js';
import {
  FilmGrainNode,
  createVignetteNode,
} from './nodes/LensEffectsNode.js';
import { ScreenSpaceShaftNode } from './nodes/ScreenSpaceShaftNode.js';
import { SelectiveSsrNode } from './nodes/SelectiveSsrNode.js';
import { TaaResolveNode } from './nodes/TaaResolveNode.js';
import { ToneMappingNode } from './nodes/ToneMappingNode.js';
import { scaledToneMapping } from '../sceneExposure.js';

export { createPostProcessingTopologySignature };

let sceneOutputs = null;

/**
 * Every topology renders the same outputs. Three keys render contexts by MRT node
 * id, so a node per graph would prepare every visible material again per topology.
 */
export function sharedSceneOutputs() {
  sceneOutputs ??= mrt({
    output,
    normal: packNormalToRGB(normalView),
    velocity,
    material: packMaterialDataNode(),
  });
  return sceneOutputs;
}

/**
 * One HDR scene pass produces all full-resolution post-processing inputs.
 */
export class PostProcessingGraph {
  constructor({
    renderer,
    scene,
    camera,
    settings,
    history,
    topologySignature,
    sunDirection,
    sunColor,
    adaptiveAtmosphere = false,
  }) {
    this.renderer = renderer;
    this.adaptiveAtmosphere = adaptiveAtmosphere;
    this.topologySignature = topologySignature;
    this.disposed = false;

    this.scenePass = pass(scene, camera);
    this.scenePass.name = 'World Post-Processing Scene Pass';
    this.scenePass.setMRT(sharedSceneOutputs());
    const taaEnabled = settings?.antiAliasing?.enabled === true;
    const taaUpscale = taaEnabled && settings.antiAliasing.mode === 'traau';
    this.sceneResolutionScale = taaUpscale ? settings.renderScale : 1;
    this.scenePass.setResolutionScale(this.sceneResolutionScale);

    const outputTexture = this.scenePass.getTexture('output');
    outputTexture.format = THREE.RGBAFormat;
    outputTexture.type = THREE.HalfFloatType;

    const normalTexture = this.scenePass.getTexture('normal');
    normalTexture.format = THREE.RGBAFormat;
    normalTexture.type = THREE.UnsignedByteType;
    normalTexture.colorSpace = THREE.NoColorSpace;

    const velocityTexture = this.scenePass.getTexture('velocity');
    velocityTexture.format = THREE.RGFormat;
    velocityTexture.type = THREE.HalfFloatType;
    velocityTexture.colorSpace = THREE.NoColorSpace;

    const materialTexture = this.scenePass.getTexture('material');
    materialTexture.format = THREE.RGBAFormat;
    materialTexture.type = THREE.UnsignedByteType;
    materialTexture.colorSpace = THREE.NoColorSpace;

    this.inputs = Object.freeze({
      output: this.scenePass.getTextureNode('output'),
      normal: this.scenePass.getTextureNode('normal'),
      velocity: this.scenePass.getTextureNode('velocity'),
      material: this.scenePass.getTextureNode('material'),
      depth: this.scenePass.getTextureNode('depth'),
    });

    this.ambientOcclusion = settings?.ambientOcclusion?.enabled === true
      ? new AmbientOcclusionNode({
        sourceNode: this.inputs.output,
        depthNode: this.inputs.depth,
        normalNode: this.inputs.normal,
        camera,
        settings: settings.ambientOcclusion,
      })
      : null;
    const occludedOutput = this.ambientOcclusion?.outputNode ?? this.inputs.output;

    this.screenSpaceShafts = settings?.screenSpaceShafts?.enabled === true
      ? new ScreenSpaceShaftNode({
        sourceNode: occludedOutput,
        depthNode: this.inputs.depth,
        settings: settings.screenSpaceShafts,
        sunDirection,
        sunColor,
        adaptiveSamples: adaptiveAtmosphere,
      })
      : null;
    const postShaftOutput = this.screenSpaceShafts?.outputNode ?? occludedOutput;
    this.hierarchicalDepth = settings?.ssr?.enabled === true
      ? new HierarchicalDepthNode({
        rawDepthNode: this.inputs.depth,
        linearDepthNode: this.scenePass.getViewZNode().negate(),
        resolutionScale: settings.ssr.resolutionScale,
      })
      : null;
    this.ssr = this.hierarchicalDepth
      ? new SelectiveSsrNode({
        sourceNode: postShaftOutput,
        inputs: this.inputs,
        depthPyramid: this.hierarchicalDepth,
        history,
        settings: settings.ssr,
      })
      : null;
    const preTaaOutput = this.ssr?.outputNode ?? postShaftOutput;
    this.taaResolve = taaEnabled
      ? new TaaResolveNode({
        scenePass: this.scenePass,
        inputs: this.inputs,
        sourceNode: preTaaOutput,
        history,
        settings: settings.antiAliasing,
      })
      : null;
    const resolvedOutput = this.taaResolve?.outputNode ?? preTaaOutput;
    this.depthOfField = settings?.depthOfField?.enabled === true
      ? new CinematicDofNode({
        sourceNode: resolvedOutput,
        depthNode: this.inputs.depth,
        settings: settings.depthOfField,
      })
      : null;
    const postDofOutput = this.depthOfField?.outputNode ?? resolvedOutput;
    this.bloom = settings?.bloom?.enabled === true
      ? new BloomNode({
        sourceNode: resolvedOutput,
        materialNode: this.inputs.material,
        settings: settings.bloom,
        exposure: settings?.toneMapping?.exposure ?? 1,
        adaptiveAtmosphere,
      })
      : null;
    this.bloomTextureNode = this.bloom?.outputNode ?? null;
    this.toneMapping = new ToneMappingNode({
      sourceNode: postDofOutput,
      bloomNode: this.bloomTextureNode,
      settings: settings.toneMapping,
      bloomIntensity: settings?.bloom?.intensity ?? 0,
    });
    this.vignette = settings?.vignette?.enabled === true
      ? createVignetteNode(this.toneMapping.outputNode, settings.vignette)
      : null;
    const displayLinearOutput = this.vignette?.outputNode
      ?? this.toneMapping.outputNode;
    this.outputConversion = renderOutput(
      displayLinearOutput,
      THREE.NoToneMapping,
      renderer.outputColorSpace,
    );
    this.sharpen = settings?.sharpen?.enabled === true
      ? new ContrastSharpenNode({
        sourceNode: this.outputConversion,
        materialNode: this.inputs.material,
        settings: settings.sharpen,
      })
      : null;
    const postSharpenOutput = this.sharpen?.outputNode ?? this.outputConversion;
    this.grain = settings?.grain?.enabled === true
      ? new FilmGrainNode({
        sourceNode: postSharpenOutput,
        settings: settings.grain,
      })
      : null;
    const finalOutput = this.grain?.outputNode ?? postSharpenOutput;
    const debugOverride = settings?.diagnostics?.enabled === true
      && settings.diagnostics.debugView !== 'final';

    this.pipeline = new THREE.RenderPipeline(renderer);
    this.previousOutputColorTransform = this.pipeline.outputColorTransform;
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = debugOverride
      ? renderOutput(
        createDebugViewNode(this.scenePass, settings.diagnostics.debugView),
        THREE.NoToneMapping,
        renderer.outputColorSpace,
      )
      : finalOutput;

    this.gpuPasses = Object.freeze([
      'sceneMrt',
      ...(this.ambientOcclusion ? ['ambientOcclusion'] : []),
      ...(this.screenSpaceShafts ? ['volumetricOrShafts'] : []),
      ...(this.hierarchicalDepth ? ['ssrDepthHierarchy'] : []),
      ...(this.ssr ? ['ssrTrace', 'ssrTemporal'] : []),
      ...(this.taaResolve ? ['taa'] : []),
      ...(this.depthOfField ? ['dof'] : []),
      ...(this.bloom
        ? ['bloomPrefilter', 'bloomDownsample', 'bloomUpsample']
        : []),
      'toneMap',
      ...(this.sharpen ? ['sharpen'] : []),
      ...(this.grain ? ['grain'] : []),
      'totalPost',
    ]);
  }

  updateUniforms(frameState, settings = null, atmosphere = null) {
    // Camera identity can change when switching editor/player views without
    // changing graph topology.
    this.scenePass.camera = frameState.camera;
    const nextSceneResolutionScale = settings?.antiAliasing?.enabled === true
      && settings.antiAliasing.mode === 'traau'
      ? settings.renderScale
      : 1;
    if (nextSceneResolutionScale !== this.sceneResolutionScale) {
      this.sceneResolutionScale = nextSceneResolutionScale;
      this.scenePass.setResolutionScale(nextSceneResolutionScale);
    }
    if (
      this.screenSpaceShafts
      && settings?.screenSpaceShafts?.resolutionScale
        !== this.screenSpaceShafts.resolutionScale
    ) {
      this.screenSpaceShafts.resolutionScale = settings.screenSpaceShafts.resolutionScale;
      const outputWidth = Math.max(
        1,
        Math.floor(frameState.width * frameState.pixelRatio),
      );
      const outputHeight = Math.max(
        1,
        Math.floor(frameState.height * frameState.pixelRatio),
      );
      this.screenSpaceShafts.resize(outputWidth, outputHeight);
    }
    this.ambientOcclusion?.updateUniforms(
      frameState,
      settings?.ambientOcclusion ?? this.ambientOcclusion.settings,
      atmosphericLayerBudget(atmosphere, 'ao'),
    );
    this.screenSpaceShafts?.updateUniforms(
      frameState,
      settings?.screenSpaceShafts ?? this.screenSpaceShafts.settings,
      atmosphericLayerBudget(atmosphere, 'shafts'),
    );
    if (
      this.ssr
      && settings?.ssr?.resolutionScale !== this.ssr.resolutionScale
    ) {
      this.ssr.resolutionScale = settings.ssr.resolutionScale;
      this.hierarchicalDepth.resolutionScale = settings.ssr.resolutionScale;
      const outputWidth = Math.max(
        1,
        Math.floor(frameState.width * frameState.pixelRatio),
      );
      const outputHeight = Math.max(
        1,
        Math.floor(frameState.height * frameState.pixelRatio),
      );
      this.hierarchicalDepth.resize(outputWidth, outputHeight);
      this.ssr.resize(outputWidth, outputHeight);
    }
    this.ssr?.updateUniforms(frameState, settings?.ssr ?? this.ssr.settings, atmosphericLayerBudget(atmosphere, 'ssr'));
    if (this.taaResolve) {
      this.taaResolve.settings = settings?.antiAliasing ?? this.taaResolve.settings;
      this.taaResolve.updateUniforms(frameState);
    }
    this.depthOfField?.updateUniforms(
      frameState,
      settings?.depthOfField ?? this.depthOfField.settings,
    );
    const toneMapping = scaledToneMapping(settings?.toneMapping);
    this.bloom?.updateUniforms(
      settings?.bloom ?? this.bloom.settings,
      toneMapping?.exposure ?? 1,
      atmosphericLayerBudget(atmosphere, 'bloom'),
    );
    this.toneMapping.updateUniforms(
      toneMapping,
      settings?.bloom?.intensity ?? 0,
    );
    this.vignette?.updateUniforms(settings?.vignette);
    this.sharpen?.updateUniforms(settings?.sharpen);
    this.grain?.updateUniforms(frameState, settings?.grain);
    if (this.adaptiveAtmosphere) {
      PerfCounters.set('atmosphericAdmission.world.aoScale', this.ambientOcclusion?.resolutionScale ?? 0);
      PerfCounters.set('atmosphericAdmission.world.aoSamples', this.ambientOcclusion?.sampleCount ?? 0);
      PerfCounters.set('atmosphericAdmission.world.ssrSteps', this.ssr?.maxSteps.value ?? 0);
      PerfCounters.set('atmosphericAdmission.world.shaftSamples', this.screenSpaceShafts?.activeSamples?.value ?? 0);
      PerfCounters.set('atmosphericAdmission.world.bloomDownsampleTaps', this.bloom ? (this.bloom.reducedFilter?.value ? 5 : 13) : 0);
    }
  }

  resize(width, height, pixelRatio = 1) {
    this.scenePass.setSize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.ambientOcclusion?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.screenSpaceShafts?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.taaResolve?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.hierarchicalDepth?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.ssr?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.bloom?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.depthOfField?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.sharpen?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
    this.grain?.resize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio)),
    );
  }

  async precompile() {
    await this.scenePass.compileAsync(this.renderer);
    this.pipeline.render();
  }

  warmup() {
    this.pipeline.render();
  }

  render() {
    this.pipeline.render();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.grain?.dispose();
    this.sharpen?.dispose();
    this.bloom?.dispose();
    this.depthOfField?.dispose();
    this.ambientOcclusion?.dispose();
    this.taaResolve?.dispose();
    this.ssr?.dispose();
    this.hierarchicalDepth?.dispose();
    this.screenSpaceShafts?.dispose();
    this.scenePass.dispose();
    this.pipeline.outputColorTransform = this.previousOutputColorTransform;
    this.pipeline.dispose();
    this.renderer = null;
  }
}
