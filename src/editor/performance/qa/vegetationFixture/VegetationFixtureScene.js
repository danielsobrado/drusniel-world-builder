import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { buildingShadeEmission, foliageLight, rockShadeEmission } from '../../../stylized/forest/foliageLight.js';
import { registerSunCasterSource, sunCasterSource } from '../../../stylized/forest/sunCasterFeed.js';
import { registerWscCanopyOverlay } from '../../../stylized/groundContact/wscCanopyOverlay.js';
import { PerfCounters } from '../PerfCounters.js';
import { FIXTURE_LAYOUT } from './fixtureLayout.js';
import { FIXTURE_ANCHOR, canonicalBoxes, fixtureCanopyOverlay, fixtureCasterSource } from './fixtureWorld.js';

const NEUTRAL_LINEAR = FIXTURE_LAYOUT.soil.albedoLinear;
const COUNTER_PREFIXES = ['vegetationCard', 'meadow', 'wscSun'];

/**
 * One fixture scene in the running world (QA only, built on request, never at startup).
 * Solids are boxes with the production shade terms of their families (masonry for the roof,
 * wall and room, stone for the neutral stones) and reach the V02 caster feed alongside the
 * collision world; the canopy patch casts a shadow and reaches the WSC as a canopy overlay,
 * never as a solid. Everything follows the floating origin and is released by `dispose`.
 */
export class VegetationFixtureScene {
  constructor(editor, id, definition, anchor = FIXTURE_ANCHOR) {
    this.editor = editor;
    this.id = id;
    this.definition = definition;
    this.anchor = anchor;
    const { terrainView } = editor;
    this.group = new THREE.Group();
    this.group.name = `vegetation-fixture-${id}`;
    const receivers = new Set(definition.receivers);
    const stone = this.material(rockShadeEmission);
    const masonry = this.material(buildingShadeEmission);
    for (const box of definition.solids) this.group.add(this.boxMesh(box, receivers.has(box) ? stone : masonry));
    if (definition.canopy) this.group.add(this.canopyMesh());
    terrainView.scene.add(this.group);
    this.place();
    this.unsubscribeOrigin = terrainView.floatingOrigin.subscribe(() => this.place());

    this.casterBoxes = canonicalBoxes(definition.solids, anchor);
    this.casters = null;
    this.ensureCasters();
    this.releaseCanopy = definition.canopy ? registerWscCanopyOverlay(fixtureCanopyOverlay(anchor)) : null;
    this.fogRestore = null;
  }

  /**
   * Wraps the current feed. A collision world that registered itself after us (a world
   * load re-attaches it) is wrapped again; returns whether the feed had to change.
   */
  ensureCasters() {
    const current = sunCasterSource();
    if (current && current === this.casters) return false;
    this.releaseCasters?.();
    this.innerCasters = current;
    this.casters = fixtureCasterSource(current, this.casterBoxes, { ownsSolids: this.definition.ownsSolids });
    this.releaseCasters = registerSunCasterSource(this.casters);
    return true;
  }

  material(shade) {
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
    const colour = vec3(NEUTRAL_LINEAR);
    material.colorNode = colour;
    material.emissiveNode = shade(colour);
    return material;
  }

  boxMesh({ min, max }, material) {
    const size = [0, 1, 2].map(a => max[a] - min[a]);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...[0, 1, 2].map(a => (min[a] + max[a]) / 2));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  canopyMesh() {
    const { centre, size, colourLinear } = FIXTURE_LAYOUT.canopy;
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
    material.colorNode = vec3(...colourLinear);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[2]), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(...centre);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    return mesh;
  }

  /** Anchors the group at the fixture's canonical origin in render space. */
  place() {
    const render = this.editor.terrainView.floatingOrigin.toRender(this.anchor.x, this.anchor.z);
    this.group.position.set(render.x, this.anchor.y, render.z);
    this.group.updateMatrixWorld(true);
  }

  /** The scene's sky fog, applied after the lighting settled (a sky look resets it). */
  applyFog() {
    const density = this.definition.fogDensity;
    const sky = this.editor.stylizedSurface?.skyView;
    if (!(density > 0) || !sky?.setFogDensity) return null;
    if (!this.fogRestore) {
      const previous = sky.baseFogDensity;
      this.fogRestore = () => sky.setFogDensity(previous);
    }
    sky.setFogDensity(density);
    return this.editor.terrainView.scene.fog?.density ?? null;
  }

  /** What the scorer needs: the camera and sun in fixture-local metres, and the owners' state. */
  describe() {
    const e = this.editor, camera = e.viewModeController.camera;
    camera.updateMatrixWorld(true);
    const m = camera.matrixWorld.elements;
    const canonical = e.terrainView.floatingOrigin.toCanonical(m[12], m[14]);
    const sun = foliageLight.sunDirection.value.clone().normalize();
    const field = e.stylizedSurface?.groundContactField ?? null;
    const counters = Object.fromEntries(Object.entries(PerfCounters.snapshot())
      .filter(([key]) => COUNTER_PREFIXES.some(prefix => key.startsWith(prefix))));
    return {
      scene: this.id,
      anchor: { ...this.anchor },
      camera: {
        position: [canonical.x - this.anchor.x, m[13] - this.anchor.y, canonical.z - this.anchor.z],
        forward: [-m[8], -m[9], -m[10]], up: [m[4], m[5], m[6]],
        fovDegrees: camera.fov, aspect: camera.aspect,
      },
      sun: [sun.x, sun.y, sun.z],
      casterSource: { id: sunCasterSource()?.id ?? null, inner: this.innerCasters?.id ?? null,
        familiesComplete: this.casters.familiesComplete, ownsSolids: Boolean(this.definition.ownsSolids) },
      sunPermission: field?.sunPermission ? { ...field.sunPermission.stats } : null,
      canopyCompanion: Boolean(field?.canopy),
      cardVisibility: e.stylizedSurface?.cardVisibility ? { factor: e.stylizedSurface.cardVisibility.reach.factor ?? null,
        reason: e.stylizedSurface.cardVisibility.reach.reason ?? null, ...e.stylizedSurface.cardVisibility.reach.stats } : null,
      fogDensity: e.terrainView.scene.fog?.density ?? null,
      counters,
    };
  }

  dispose() {
    this.unsubscribeOrigin?.();
    this.releaseCasters?.();
    // Hand the feed back to the collision world if it was the one we wrapped.
    if (this.innerCasters && !sunCasterSource()) registerSunCasterSource(this.innerCasters);
    this.releaseCanopy?.();
    this.fogRestore?.();
    this.group.removeFromParent();
    const materials = new Set();
    this.group.traverse(node => {
      if (!node.isMesh) return;
      node.geometry.dispose();
      materials.add(node.material);
    });
    for (const material of materials) material.dispose();
    this.unsubscribeOrigin = this.releaseCasters = this.releaseCanopy = this.fogRestore = null;
  }
}
