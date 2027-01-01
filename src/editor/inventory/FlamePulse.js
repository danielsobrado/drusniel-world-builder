import { sin, time } from 'three/tsl';

/** The shared flicker of a held flame and the light it gives, from the flame's `volume` profile. */
export function flamePulse({ frequency, pulse }) {
  const t = time.mul(frequency);
  return sin(t).mul(0.5).add(sin(t.mul(1.73)).mul(0.32)).add(sin(t.mul(0.47)).mul(0.18))
    .mul(pulse).add(1);
}
