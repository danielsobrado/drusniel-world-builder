import { DataTexture, FloatType, HalfFloatType, LinearFilter, StorageTexture, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { diffuseColor, materialEmissive, uniform } from 'three/tsl';
import { canSubmitSynchronousCompute, submitSynchronousCompute } from '../../../../../render/preparation/SynchronousComputeSubmission.js';
import { RoomVisibility } from './RoomVisibility.js';
import { ROW } from './RoomTransportBake.js';
import { gatherRoom, sampleRoom } from './RoomTransportNodes.js';

export class RoomTransport {
  constructor(settings, emitters, torch) {
    Object.assign(this, { settings, emitters, torch });
    const [nx, ny, nz] = settings.grid;
    this.input = new DataTexture(new Float32Array(ROW * nx * ny * nz * 4), ROW, nx * ny * nz);
    this.input.type = FloatType;
    this.output = new StorageTexture(nx * 3, ny * nz);
    this.output.type = HalfFloatType;
    this.output.minFilter = this.output.magFilter = LinearFilter;
    this.output.generateMipmaps = false;
    this.frame = uniform(new Vector4());
    this.source = uniform(new Vector4(0, 0, 0, 0));
    this.extent = uniform(new Vector3(1, 1, 1));
    this.origin = uniform(new Vector3());
    this.enabled = uniform(0);
    this.equipped = uniform(0);
    this.previous = new Vector2();
    this.point = new Vector3();
    this.last = new Vector3();
    this.bound = new WeakSet();
    this.dispatches = 0;
    this.shadowDispatches = 0;
    this.actors = 0;
    this.visibility = new RoomVisibility(settings, this.source);
    this.kernel = gatherRoom(this);
  }

  clear() {
    this.room = null;
    this.enabled.value = 0;
    this.source.value.w = 0;
    this.wear?.clear();
    this.shellMap?.clear();
    this.visibility.tree?.clear();
    this.visibility.count.value = this.visibility.walls.value = 0;
  }

  install(room, values, floor, height, visibility, shadowTree) {
    if (!(values instanceof Float32Array) || values.length !== this.input.image.data.length) {
      throw new Error('Invalid transport grid');
    }
    this.visibility.install(visibility, shadowTree);
    this.input.image.data.set(values);
    this.input.needsUpdate = true;
    this.room = room;
    this.floor = floor;
    const { shell, cos, sin } = room;
    this.frame.value.set(cos, sin, shell.x0, shell.back);
    this.extent.value.set(shell.x1 - shell.x0, height, shell.inner - shell.back);
    this.dirty = true;
  }

  // An equipment socket can replace the camera without changing the light field.
  update(renderer, camera, weight) {
    this.enabled.value = 0;
    if (!this.room || !weight || !canSubmitSynchronousCompute(renderer)) return;
    const { site, building, cos, sin, shell } = this.room;
    const origin = this.origin.value.copy(site.paving.position);
    origin.x += building.x;
    origin.y += this.floor;
    origin.z -= building.z;
    this.wear?.update(renderer);
    const { point, settings } = this;
    const socket = this.held ?? this.socket;
    this.equipped.value = this.held ? 1 : 0;
    const source = this.source.value;
    let power = 0;
    if ((this.held || this.torch) && (socket || camera)) {
      const anchor = socket ?? camera;
      anchor.updateWorldMatrix(true, false);
      if (socket) point.setFromMatrixPosition(socket.matrixWorld);
      else point.fromArray(settings.hand).applyMatrix4(camera.matrixWorld);
      point.sub(origin);
      point.set(cos * point.x + sin * point.z, point.y, sin * point.x - cos * point.z);
      const edge = Math.min(point.x - shell.x0, shell.x1 - point.x, point.z - shell.back, shell.inner - point.z,
        point.y, this.extent.value.y - point.y);
      power = settings.power * Math.min(1, Math.max(0, edge / settings.edge));
    }
    const shadowDirty = power > 0 && (this.dirty || source.w === 0
      || point.distanceToSquared(this.last) >= settings.threshold ** 2);
    if (this.dirty || shadowDirty || !this.previous.equals(this.emitters.value) || (power > 0) !== (source.w > 0)) {
      if (shadowDirty) {
        this.last.copy(point);
        this.visibility.shadowOrigin.value.copy(point);
      }
      source.set(this.last.x, this.last.y, this.last.z, power);
      try {
        if (shadowDirty) {
          submitSynchronousCompute(renderer, this.visibility.kernel);
          this.shadowDispatches++;
        }
        submitSynchronousCompute(renderer, this.kernel);
      } catch (error) {
        this.clear();
        console.error('Room transport disabled for this room', error);
        return;
      }
      this.dispatches++;
      this.previous.copy(this.emitters.value);
      this.dirty = false;
    }
    if (power > 0) source.set(point.x, point.y, point.z, power);
    else source.w = 0;
    this.enabled.value = weight;
  }

  sample(surface, base) {
    return sampleRoom(this, false, surface, base);
  }

  bindActors(root) {
    root.traverse(object => {
      if (!object.isMesh) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!material?.isMeshStandardNodeMaterial || this.bound.has(material)) continue;
        const fill = sampleRoom(this, true).mul(diffuseColor.rgb);
        material.emissiveNode = (material.emissiveNode ?? materialEmissive).add(fill);
        material.needsUpdate = true;
        this.bound.add(material);
        this.actors++;
      }
    });
  }

  dispose() {
    this.clear();
    this.wear?.dispose();
    this.shellMap?.dispose();
    this.visibility.dispose();
    this.kernel.dispose();
    this.input.dispose();
    this.output.dispose();
  }
}
