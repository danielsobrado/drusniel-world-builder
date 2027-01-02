/** The parts of one draw in three's renderer, in the order it does them: [stage, owner, method]. */
export const DRAW_STAGES = Object.freeze([
  ['lookup', '_objects', 'get'],
  ['refreshCheck', '_nodes', 'needsRefresh'],
  ['nodesBefore', '_nodes', 'updateBefore'],
  ['geometry', '_geometries', 'updateForRender'],
  ['nodes', '_nodes', 'updateForRender'],
  ['bindings', '_bindings', 'updateForRender'],
  ['sharedBindings', '_bindings', 'updateSharedForRender'],
  ['pipeline', '_pipelines', 'updateForRender'],
  ['encode', 'backend', 'draw'],
]);

/** Past this many kinds of draw the rest are counted together, so that a long route cannot grow the report without end. */
export const MAX_DRAW_KINDS = 1024;
export const MAX_FAMILY_LENGTH = 48;
