import { presetWeights } from '../../stylized/sky/dayNightCycle.js';

// First quarter holds the same lunar phase across repeated loads.
const QA_MOON_DAY = 7.4;

export async function setReviewLighting(editor, {
  preset = null, hour = 12, day = QA_MOON_DAY, weather = 'off', weatherIntensity = 1,
} = {}) {
  const { dayNightCycle, weatherController, skyLooks, weatherSettings, snowCover, stylizedSurface } = editor;
  dayNightCycle?.setPaused(true);
  dayNightCycle?.setDayCount(day);
  dayNightCycle?.setHour(hour);
  weatherController?.setSquallFrozen?.(true);
  if (preset) skyLooks?.setPreset(preset);
  else skyLooks?.setTimeBlend(presetWeights(hour));
  weatherSettings.weatherMode = weather;
  weatherSettings.weatherIntensity = weather === 'off' ? 0 : weatherIntensity;
  weatherController?.applySettings({ snap: true });
  if (weatherController) snowCover?.snap(weatherController.storm.snow);
  await stylizedSurface.skyView.environment.ready;
}
