import * as THREE from "three";
function placeCameraFacingBillboard(options) {
  const widthScale = options.widthScale ?? 1;
  const heightScale = options.heightScale ?? 1;
  options.camera.getWorldDirection(options.scratchDirection);
  options.mesh.position.copy(options.cameraPosition).addScaledVector(options.scratchDirection, options.distance);
  options.mesh.quaternion.copy(options.camera.quaternion);
  let width;
  let height;
  if (options.camera.isOrthographicCamera) {
    const zoom = options.camera.zoom || 1;
    width = (options.camera.right - options.camera.left) / zoom;
    height = (options.camera.top - options.camera.bottom) / zoom;
  } else {
    height = 2 * options.distance * Math.tan(THREE.MathUtils.degToRad(options.camera.fov) * 0.5);
    width = height * options.camera.aspect;
  }
  options.mesh.scale.set(width * widthScale, height * heightScale, 1);
}
export {
  placeCameraFacingBillboard
};
