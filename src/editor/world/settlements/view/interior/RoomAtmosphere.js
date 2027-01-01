import { Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { settlementSunlight } from '../SettlementWindowLight.js';
import { openingFill, openingKey, windowGain } from './OpeningLight.js';
import { IndoorAdaptation } from './IndoorAdaptation.js';
import { RoomEnvironment } from './RoomEnvironment.js';
import { SIDE_PANE } from './WindowFrame.js';
import { entranceWeight, meterRoom } from './RoomMeter.js';
import { PaneDepth } from './PaneDepth.js';

export class RoomAtmosphere {
  direction = new Vector3();

  constructor({ indoor, atmosphere }, field) {
    this.profile = atmosphere;
    this.field = field;
    this.adaptation = new IndoorAdaptation(indoor.adaptation);
    this.environment = new RoomEnvironment(indoor.environment);
    this.density = indoor.shaftDensity;
    this.shaft = { ...atmosphere, fade: uniform(0), density: uniform(0), reach: indoor.shaftReach, dust: indoor.dust,
      pane: new PaneDepth(field.visibility, atmosphere) };
  }

  clear() {
    this.environment.weight.value = this.shaft.density.value = this.shaft.fade.value = 0;
    this.shaft.pane.reset();
  }

  reset() {
    this.clear();
    this.adaptation.reset();
  }

  update(state, renderer, camera, now) {
    const { field, shaft, profile } = this;
    const room = field.room;
    this.environment.weight.value = shaft.density.value = shaft.fade.value = 0;
    if (!camera?.isPerspectiveCamera || !state?.patch || !room || room !== state.room || !field.enabled.value
      || room.site.disposed || !room.site.paving.visible || !room.site.paving.parent?.visible) {
      this.adaptation.update(now, 0);
      return;
    }
    const { shell, cos, sin } = room;
    camera.updateWorldMatrix(true, false);
    const eye = camera.matrixWorld.elements, origin = field.origin.value;
    const dx = eye[12] - origin.x, dz = eye[14] - origin.z;
    const x = dx * cos + dz * sin, z = dx * sin - dz * cos;
    const windows = shell.inner - shell.back >= SIDE_PANE.roomDepth;
    const panes = windows ? 4 * SIDE_PANE.halfWidth * SIDE_PANE.height : 0;
    const height = field.extent.value.y;
    const weight = field.enabled.value * entranceWeight(shell, x, eye[13] - origin.y, z, height, profile);
    const amount = meterRoom(shell, height, panes,
      openingFill.value.g + openingKey.value.g * windowGain.value, field.source.value.w / field.settings.power, profile);
    this.adaptation.update(now, amount * weight, weight);
    if (!weight) return;
    this.environment.update(state, weight);
    const sun = settlementSunlight.direction.value;
    const dir = this.direction.set(-cos * sun.x - sin * sun.z, -sun.y, cos * sun.z - sin * sun.x);
    if (this.density > 0 && windows && sun.y > 0 && Math.abs(dir.x) > 0.06 && openingKey.value.g * windowGain.value > 0
      && shaft.pane.update(renderer, room, dir)) {
      shaft.density.value = this.density;
      shaft.fade.value = weight;
    }
  }
}
