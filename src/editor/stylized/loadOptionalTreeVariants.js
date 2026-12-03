export async function acquireTreeVariant(definition, acquire) {
  const scene = await acquire(definition.scene);
  if (!definition.authoredLods) return { definition, scene };
  const { proxy, fallback } = definition.authoredLods;
  if (![proxy, fallback].every(path => typeof path === 'string' && path.length) ||
      new Set([definition.scene, proxy, fallback]).size !== 3) throw new Error('Invalid authored tree LOD sources.');
  const [proxyScene, fallbackScene] = await Promise.all([acquire(proxy), acquire(fallback)]);
  return { definition, scene, authoredLods: { proxy: proxyScene, fallback: fallbackScene } };
}

export async function loadOptionalTreeVariants({
  definitions = [],
  acquire,
  onLoaded = () => {},
  warn = console.warn,
}) {
  if (typeof acquire !== 'function') {
    throw new Error('Optional tree variant loading requires an acquire function.');
  }
  const settled = await Promise.allSettled(definitions.map(definition => acquireTreeVariant(definition, acquire)));
  const variants = [];
  for (let index = 0; index < settled.length; index += 1) {
    const result = settled[index];
    const definition = definitions[index];
    if (result.status === 'fulfilled') {
      onLoaded(definition.scene);
      if (definition.authoredLods) {
        onLoaded(definition.authoredLods.proxy);
        onLoaded(definition.authoredLods.fallback);
      }
      variants.push(result.value);
      continue;
    }
    if (definition.authoredLods) throw new Error(`Authored tree LOD source failed: ${definition.scene}`, { cause: result.reason });
    warn(`Optional tree variant ${definition.scene} failed to load.`, result.reason);
  }
  return variants;
}
