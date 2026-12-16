/** Metres in the room's footprint frame, shared by the glass and the sunlight projection. Rooms less than `roomDepth` deep have no side windows. */
export const SIDE_PANE = Object.freeze({ inset: 0.07, halfWidth: 0.45, height: 0.8, sill: 1.05, bar: 0.03, roomDepth: 3 });
export const FRAME_SPAN = 64;
const UNITS = 65535 / FRAME_SPAN;

export function roomWindowFrame(shell, floor) {
  return {
    left: shell.x0 + SIDE_PANE.inset,
    right: shell.x1 - SIDE_PANE.inset,
    middle: (shell.back + shell.inner) / 2,
    center: floor + SIDE_PANE.sill + SIDE_PANE.height / 2,
  };
}

const encode = value => Math.round(Math.max(0, Math.min(FRAME_SPAN, value + FRAME_SPAN / 2)) * UNITS);

export function writeWindowFrame(buffer, frame, x, y, z) {
  if (!frame) return buffer.push(0, 0, 0, 0);
  buffer.push(encode(x - frame.left), encode(frame.right - x), encode(z - frame.middle), encode(y - frame.center));
}
