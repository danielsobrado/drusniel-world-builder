/** Plans need new inputs or another fade step; draw culling still runs every frame. */
export function cachedLodPlan(view, key, timestamp, intervalMs, create, camera = null) {
  const cached = view.cachedLodPlan;
  const orthographic = Boolean(camera?.isOrthographicCamera);
  const projection = orthographic ? camera.top - camera.bottom : camera?.fov;
  const zoom = camera?.zoom;
  const age = timestamp - cached?.timestamp;
  if (cached?.key === key && cached.camera === camera && cached.orthographic === orthographic
      && cached.projection === projection && cached.zoom === zoom && age >= 0 && age < intervalMs) {
    return cached.plan;
  }
  const plan = create();
  view.cachedLodPlan = { key, timestamp, plan, camera, orthographic, projection, zoom };
  return plan;
}
