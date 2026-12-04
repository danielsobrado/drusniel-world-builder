# Spatial settlement ground bounce

Status: implemented as an opt-in experiment on main. Native acceptance pending.

## Design

The existing World Surface Context (WSC) already supplies local albedo, canopy, contact and validity. Previously, SettlementGroundBounce also tinted the entire scene hemisphere according to the camera's nearest town. This made unrelated scenery susceptible to a town-dependent colour change.

The new optional mode leaves the hemisphere at the sky look's own ground colour, retaining the existing urban directional-shadow policy. Town building and paving ambient emission reuses the existing vertex-stage WSC sample, replacing its ground-bounce colour with an earth-hued local reflectance. The tint operation preserves linear luminance before the existing WSC per-channel gain clamp. Local reflectance, canopy and contact still modulate ambient response. Missing samples fade to a luminance-preserving warm fallback; distant skyline proxies use that fallback without WSC sampling. Snow-coated town-kit materials retain their existing WSC shader path so fragment-stage snow masks never enter vertex-stage calculations. No extra texture, render pass, probe volume or added light source is introduced.

## Configuration

In config/settlement-visual-quality.yaml:

```yaml
lighting:
  spatialGroundBounce:
    enabled: true
    earthTint: 0.65
```

This is an excerpt, not a replacement for the lighting section. Default enabled is false to preserve the recently calibrated foliage look until native A/B tests pass. Earth tint is a bounded 0–1 linear mix. Restart/rebuild materials after changing the option; it is a shader construction setting rather than a live uniform. Both settings participate in the visual-quality fingerprint.

## Evidence

Four isolated source-level test groups passed with 28 assertions, including the real hemisphere-controller logic using simulated Three.js colour/light objects. Six modules passed isolated syntax checks with imports/exports removed. The dependency-backed regression in test/settlement-spatial-lighting.test.js also builds real shader graphs to check vertex-only WSC and zero proxy texture loads; those shader tests have not been executed remotely.

## Native acceptance

- Run npm test, npm run lint and npm run build.
- Compare disabled/enabled at identical camera transforms and time/weather in stone, sandy, snowy and vegetation-adjacent settlements. Include noon, golden hour, overcast, night and WSC window transitions.
- Include vegetation in the same frame as buildings and compare fixed-world patches while crossing the town boundary. Check colour and exposure stability, shaded walls, wet paving, near/far transitions and metallic reflections.
- Record CPU/GPU frame percentiles, cold shader preparation, shader resource counts and actual WebGPU validation. Verify no new fragment texture reads and no render-pass growth.
- Do not use strict same-config comparison across different config fingerprints. Record both configurations and compare explicitly.

This is artistic spatial ambient replacement, not physical SH irradiance, sunlit-ground bounce, radiosity, or building-to-building light transport. The WSC surface is still a camera-centred streamed window; its source does not represent exact paving texture reflectance or wall-to-wall occlusion. Direct shadow contrast still follows the existing camera-dependent urban policy, and actual PBR hemisphere lighting still uses the unmodified scene ground colour. Full streamed SH probes remain a separate prerequisite for a physically based solution. No GitHub Actions used.
