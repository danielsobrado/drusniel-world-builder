/** Read all particle camera inputs from one current world matrix. */
export function updateParticleCamera(camera, lighting, position, forward) {
  camera.updateWorldMatrix(true, false);
  const elements = camera.matrixWorld.elements;
  lighting.cameraRight.value.set(elements[0], elements[1], elements[2]).normalize();
  lighting.cameraUp.value.set(elements[4], elements[5], elements[6]).normalize();
  position.set(elements[12], elements[13], elements[14]);
  lighting.cameraPosition.value.copy(position);
  forward.set(elements[8], elements[9], elements[10]).normalize().negate();
}
