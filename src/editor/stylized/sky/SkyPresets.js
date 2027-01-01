/**
 * Times of day for the sky (after grass-test's environment presets), each a
 * partial override of `stylizedSurface.sky`. `configured` is the sky exactly
 * as editor.config.yaml tunes it. Weather is not a preset: rain and storms
 * grey whichever look is active (see overcastSkyLook), so a rainy night stays
 * night.
 *
 * Sun angles are in degrees in the sky's own convention (directionFromAngles);
 * intensities are relative to the configured lights; `fogDensityScale`
 * multiplies the view-distance fog.
 */
export const SKY_PRESETS = Object.freeze({
  configured: Object.freeze({ label: 'Configured' }),
  // grass-test's shipped look (`presets.goldenHour` in cinematic-look.yaml): a
  // warm sun high enough (~57°) to light the meadow from above, a pale mint
  // horizon under a clear blue zenith, and a green-bounced ground light. The
  // donor's hemisphere light (0.95) and ambient fill (0.32) sum to the fill here.
  meadow: Object.freeze({
    label: 'Meadow (bright day)',
    sunElevation: 57,
    sunAzimuth: 235,
    lowColor: '#c5e7df',
    highColor: '#438ec5',
    sunGlowColor: '#ffe8ad',
    sunColor: '#fff0c9',
    directionalColor: '#fff0c9',
    directionalIntensity: 2.8,
    ambientIntensity: 1.3,
    groundLightColor: '#78945d',
    fogColor: '#a5ced3',
  }),
  // Building light after the Tiny Glade references (docs/reference/tiny-glade):
  // Warm sun with restrained cool sky fill and earthy green ground bounce.
  glade: Object.freeze({
    label: 'Glade (warm building light)',
    sunElevation: 38,
    sunAzimuth: 135,
    lowColor: '#f3dcbc',
    highColor: '#8ab4dc',
    sunGlowColor: '#ffd9a0',
    sunColor: '#fff3dc',
    sunGlowIntensity: 0.35,
    directionalColor: '#ffe0b1',
    directionalIntensity: 3.1,
    // Less, warmer fill: shaded faces stay a deep warm brown instead of grey.
    ambientIntensity: 1.9,
    ambientSaturation: 0.25,
    groundLightColor: '#a8936a',
    shadowRadius: 3.2,
    fogColor: '#e9d8bf',
  }),
  // The storybook-town reference: a low, honey-coloured sun raking down the
  // streets, warm fill and a cool high sky, windows starting to glow. The town
  // kit's Blender previews render with the same values
  // (tools/blender/medieval_town_kit/medkit/game_look.py, look 'storybook').
  storybook: Object.freeze({
    label: 'Storybook (town golden hour)',
    sunElevation: 16,
    sunAzimuth: 250,
    lowColor: '#f6c58f',
    highColor: '#6f8fc6',
    sunGlowColor: '#ffcf8a',
    sunColor: '#fff0cc',
    sunGlowIntensity: 0.55,
    cloudEdge: '#ffe2c0',
    cloudRim: '#ffc27a',
    directionalColor: '#ffc98a',
    directionalIntensity: 3.2,
    ambientIntensity: 1.6,
    groundLightColor: '#8a6f4e',
    fogColor: '#e3bf95',
  }),
  // A Frostgard winter afternoon: a low pink sun, a cold blue sky and a snow-bright
  // ground bounce, so lit windows read warm against the blue. The town kit's Frostgard
  // previews render with the same values (game_look.py, look 'winterlight').
  winterlight: Object.freeze({
    label: 'Winterlight (snowy afternoon)',
    sunElevation: 11,
    sunAzimuth: 250,
    lowColor: '#d9c4cf',
    highColor: '#5f7fb8',
    sunGlowColor: '#ffc6a2',
    sunColor: '#fff2e6',
    sunGlowIntensity: 0.45,
    cloudEdge: '#f2dde0',
    cloudRim: '#ffc6a2',
    directionalColor: '#ffc6a2',
    directionalIntensity: 1.7,
    ambientIntensity: 2.8,
    groundLightColor: '#d3dbe8',
    fogColor: '#b9c7dd',
    fogDensityScale: 1.6,
  }),
  highfield: Object.freeze({
    label: 'Highfield (day)',
    sunElevation: 42,
    sunAzimuth: 235,
    lowColor: '#b4ced8',
    highColor: '#527faa',
    sunGlowColor: '#ffd77d',
    sunColor: '#fff9dc',
    sunGlowIntensity: 0.3,
    directionalColor: '#fff0d5',
    directionalIntensity: 3.0,
    // Keep form in shade without filling it to the sunlit value.
    ambientIntensity: 1.25,
    ambientSaturation: 0.3,
    groundLightColor: '#696b53',
    shadowRadius: 1.8,
    fogColor: '#a5bdc8',
    fogDensityScale: 0.85,
    exposure: 0.96,
  }),
  emberfall: Object.freeze({
    label: 'Emberfall (golden hour)',
    sunElevation: 7,
    sunAzimuth: 262,
    lowColor: '#dfad84',
    highColor: '#60738e',
    sunGlowColor: '#ffb35c',
    sunColor: '#fff0c0',
    sunGlowIntensity: 0.45,
    cloudCore: '#b98a86',
    cloudEdge: '#ffd2b0',
    cloudRim: '#ffb35c',
    directionalColor: '#ffc284',
    directionalIntensity: 1.95,
    ambientIntensity: 1.2,
    ambientSaturation: 0.35,
    groundLightColor: '#514538',
    shadowRadius: 2.8,
    fogColor: '#b9a6a0',
    fogDensityScale: 1.15,
    exposure: 0.94,
  }),
  // After sundown, the Texture Lab's village lane: an amber band under a violet sky, little light from it, and
  // blue shade that leaves the lamps and windows to do the work.
  afterglow: Object.freeze({
    label: 'Afterglow (after sundown)',
    sunElevation: 3,
    sunAzimuth: 266,
    lowColor: '#e0935a',
    highColor: '#38406c',
    sunGlowColor: '#ffae74',
    sunColor: '#ffd9a8',
    sunEmission: 0,
    sunGlowIntensity: 0.6,
    cloudCore: '#3f3b56',
    cloudEdge: '#8d6a72',
    cloudRim: '#ffae74',
    directionalColor: '#ffae74',
    directionalIntensity: 0.6,
    ambientIntensity: 1,
    ambientSaturation: 0.45,
    groundLightColor: '#3c3a36',
    shadowRadius: 3.4,
    fogColor: '#8a7480',
    fogDensityScale: 1.1,
    cloudShadowStrength: 0,
    exposure: 1.1,
  }),
  stillmeadow: Object.freeze({
    label: 'Stillmeadow (soft morning)',
    sunElevation: 26,
    sunAzimuth: 110,
    lowColor: '#b8dce1',
    highColor: '#6289b8',
    sunGlowColor: '#f5d18f',
    sunColor: '#fff7dc',
    directionalColor: '#ffd995',
    directionalIntensity: 2.4,
    ambientIntensity: 2.1,
    groundLightColor: '#5c4b31',
    fogColor: '#b7cfd0',
    fogDensityScale: 1.25,
  }),
  galewind: Object.freeze({
    label: 'Galewind (bright, windy)',
    sunElevation: 30,
    sunAzimuth: 200,
    lowColor: '#91d0e8',
    highColor: '#316fc5',
    sunGlowColor: '#ffd58b',
    sunColor: '#fffbe5',
    cloudDensity: 0.5,
    directionalColor: '#ffd990',
    directionalIntensity: 3.0,
    ambientIntensity: 1.7,
    groundLightColor: '#4a3d28',
    fogColor: '#a6c8cf',
  }),
  lowsway: Object.freeze({
    label: 'Lowsway (low sun)',
    sunElevation: 14,
    sunAzimuth: 250,
    lowColor: '#91d5ff',
    highColor: '#2864d8',
    sunGlowColor: '#ffd77d',
    sunColor: '#fff9dc',
    directionalColor: '#ffd27a',
    // A low sun is weaker than noon's and the blue sky carries the shade, so shadows
    // read cool against warm light (2026-12-02 live test at 17:00: sun x0.75, sky x1.4).
    directionalIntensity: 2.25,
    ambientIntensity: 2.6,
    groundLightColor: '#51402a',
    fogColor: '#a8cbd0',
  }),
  moonrise: Object.freeze({
    label: 'Moonrise (night)',
    sunElevation: 24,
    sunAzimuth: 140,
    lowColor: '#526f8c',
    highColor: '#050b1c',
    sunGlowColor: '#9fc9ff',
    sunColor: '#ffffff',
    sunEmission: 1.1,
    sunGlowIntensity: 0.2,
    cloudCore: '#243247',
    cloudEdge: '#4a6384',
    cloudRim: '#9fc9ff',
    cloudOpacity: 0.5,
    directionalColor: '#8eafff',
    directionalIntensity: 0.9,
    ambientIntensity: 0.55,
    groundLightColor: '#151c1b',
    fogColor: '#263d52',
    cloudShadowStrength: 0.25,
    // The eye adapts to moonlight: opened, the grade's lift no longer has to stand in for it.
    // 1.8 put the night forest at 0.59 of noon and 1.35 under the night floor (qa:look
    // forest-off-21 holds night between 25 and 0.5 of day).
    exposure: 1.6,
    night: true,
  }),
});

/** The sky exactly as editor.config.yaml tunes it; applying it changes nothing. */
export const CONFIGURED_SKY_PRESET = 'configured';
export const DEFAULT_SKY_PRESET = 'meadow';
