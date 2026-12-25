const POSITION = 0, QUATERNION = 3, PROJECTION = 7;
const STATE_SIZE = PROJECTION + 16;
/** Sub-pixel jitter and rounding must not read as a new projection; a zoom must. */
const PROJECTION_ABSOLUTE = 2e-3, PROJECTION_RELATIVE = 0.01;

/** A camera's canonical place, direction and lens, for judging whether a selection still fits it. */
export class DetailCameraPose {
  constructor() { this.values = new Float64Array(STATE_SIZE); }

  read(camera, origin) {
    const { position, quaternion } = camera, { values } = this;
    values[POSITION] = position.x + origin.x;
    values[POSITION + 1] = position.y;
    values[POSITION + 2] = position.z + origin.z;
    quaternion.toArray(values, QUATERNION);
    camera.projectionMatrix.toArray(values, PROJECTION);
    return this;
  }

  clone() {
    const copy = new DetailCameraPose();
    copy.values.set(this.values);
    return copy;
  }

  /** Whether the camera is still within `meters` and `degrees` of `other`, through the same lens. */
  within(other, meters, degrees) {
    const a = this.values, b = other.values;
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > meters) return false;
    let dot = 0;
    for (let index = QUATERNION; index < PROJECTION; index++) dot += a[index] * b[index];
    if (Math.abs(dot) < Math.cos(degrees * Math.PI / 360)) return false;
    for (let index = PROJECTION; index < STATE_SIZE; index++) {
      const allowed = PROJECTION_ABSOLUTE + PROJECTION_RELATIVE * Math.max(Math.abs(a[index]), Math.abs(b[index]));
      if (Math.abs(a[index] - b[index]) > allowed) return false;
    }
    return true;
  }
}
