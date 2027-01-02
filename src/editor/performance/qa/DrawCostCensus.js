import { drawFamily } from '../../../render/preparation/DrawFamily.js';
import { DRAW_STAGES, MAX_DRAW_KINDS, MAX_FAMILY_LENGTH } from './drawCensusConstants.js';

const OVERFLOW_KEY = 'overflow';
const NEW_FRAME = Object.freeze({ frameDraws: 0, frameMs: 0, frameFirstMs: 0 });
const emptyStages = () => Object.fromEntries(DRAW_STAGES.map(([stage]) => [stage, 0]));

/** The family without the tiles, cells and indices it is drawn for. */
const familyName = (object) => drawFamily(object).replace(/[-_:\s]?-?\d+([,.:_-]-?\d*)*/g, '').replace(/[-_:,\s]+$/, '').slice(0, MAX_FAMILY_LENGTH);

/** What a draw binds besides its geometry; two draws that differ here cannot share one draw as they are. */
function boundTextures(renderObject) {
  return renderObject.getBindings().flatMap(({ bindings }) => bindings)
    .filter(binding => binding.isSampledTexture).map(({ texture }) => texture?.id ?? 'none').join(',');
}

function nativeCommands(renderObject) {
  const offsets = renderObject.getIndirect?.() ? renderObject.getIndirectOffset?.() : null;
  return Array.isArray(offsets) ? offsets.length : 1;
}

/**
 * Counts and times every draw the renderer sends, by pass, family, material and pipeline (`?drawCensus=1`, perf QA only).
 * Its clock calls cost time of their own: compare kinds of draw within one capture, and pace frames without it.
 */
export class DrawCostCensus {
  /** @param {{ clock: () => number, passName: () => string }} options */
  constructor({ clock, passName }) {
    this.clock = clock;
    this.passName = passName;
    this.recording = false;
    this.open = null;
    this.ids = new WeakMap();
    this.nextId = 1;
    /** Render objects sent at least once: their first draw also builds what they need. */
    this.sent = new WeakSet();
    /** Per render object, the kind it was last drawn as, and what that rested on. */
    this.known = new WeakMap();
    this.reset();
  }

  reset() {
    this.frame = 0;
    this.kinds = new Map();
    this.touched = new Set();
  }

  /** @param {(target: object, name: string, operation: Function) => void} wrap restores what it wraps when the renderer goes */
  attach(renderer, wrap) {
    const census = this;
    for (const [stage, owner, method] of DRAW_STAGES) {
      wrap(owner === 'backend' ? renderer.backend : renderer[owner], method, function (original, args) {
        const draw = census.open;
        if (!draw || draw.stage) return original.apply(this, args);
        draw.stage = stage;
        const start = census.clock(), nestedBefore = draw.nestedMs;
        try {
          const result = original.apply(this, args);
          if (stage === 'lookup') draw.renderObject = result;
          return result;
        } finally {
          draw.stages[stage] += census.clock() - start - (draw.nestedMs - nestedBefore);
          draw.stage = null;
        }
      });
    }
    wrap(renderer, '_renderObjectDirect', function (original, args) {
      const draw = census.open = { stage: null, stages: emptyStages(), nestedMs: 0, renderObject: null };
      const start = census.clock();
      try { return original.apply(this, args); }
      finally {
        const elapsed = census.clock() - start;
        census.open = null;
        if (draw.renderObject) census.record(draw, elapsed - draw.nestedMs);
      }
    });
    // A node may render a whole scene while a draw is prepared (a pass, a shadow): that is not the draw's own time.
    wrap(renderer, '_renderScene', function (original, args) {
      const outer = census.open;
      if (!outer) return original.apply(this, args);
      const start = census.clock();
      census.open = null;
      try { return original.apply(this, args); }
      finally { census.open = outer; outer.nestedMs += census.clock() - start; }
    });
  }

  start() { this.reset(); this.recording = true; }

  endFrame() {
    if (!this.recording) return;
    for (const kind of this.touched) {
      kind.frames.push([this.frame, kind.frameDraws, kind.frameMs, kind.frameFirstMs]);
      Object.assign(kind, NEW_FRAME);
    }
    this.touched.clear();
    this.frame += 1;
  }

  idOf(value) {
    if (!value) return 0;
    if (!this.ids.has(value)) this.ids.set(value, this.nextId++);
    return this.ids.get(value);
  }

  kindOf(renderObject) {
    const { object, material, pipeline, geometry } = renderObject, pass = this.passName(), known = this.known.get(renderObject);
    if (known?.epoch === this.kinds && known.pass === pass && known.pipeline === pipeline && known.version === material.version) return known.kind;
    const family = familyName(object), textures = boundTextures(renderObject);
    const key = [pass, family, material.uuid, this.idOf(pipeline), textures].join('|');
    let kind = this.kinds.get(key) ?? (this.kinds.size >= MAX_DRAW_KINDS ? this.kinds.get(OVERFLOW_KEY) : null);
    if (!kind) {
      const overflow = this.kinds.size >= MAX_DRAW_KINDS;
      kind = overflow ? { pass: 'any', family: OVERFLOW_KEY, material: OVERFLOW_KEY }
        : { pass, family, material: material.name || material.type, materialId: this.idOf(material), pipeline: this.idOf(pipeline),
          textures, transparent: material.transparent === true };
      Object.assign(kind, { instanced: object.isInstancedMesh === true || geometry.isInstancedBufferGeometry === true,
        indirect: Boolean(geometry.indirect), draws: 0, commands: 0, ms: 0, stages: emptyStages(),
        firstDraws: 0, firstMs: 0, geometries: new Set(), frames: [], ...NEW_FRAME });
      this.kinds.set(overflow ? OVERFLOW_KEY : key, kind);
    }
    this.known.set(renderObject, { epoch: this.kinds, pass, pipeline, version: material.version, kind });
    return kind;
  }

  record({ renderObject, stages }, ms) {
    const first = !this.sent.has(renderObject);
    if (first) this.sent.add(renderObject);
    if (!this.recording) return;
    const kind = this.kindOf(renderObject);
    kind.draws += 1;
    kind.commands += nativeCommands(renderObject);
    kind.geometries.add(renderObject.geometry.id);
    kind.frameDraws += 1;
    this.touched.add(kind);
    if (first) {
      kind.firstDraws += 1;
      kind.firstMs += ms;
      kind.frameFirstMs += ms;
      return;
    }
    kind.ms += ms;
    kind.frameMs += ms;
    for (const [stage] of DRAW_STAGES) kind.stages[stage] += stages[stage];
  }

  /**
   * Ends the recording. `ms` and `stages` leave out every first draw, which `firstMs` holds.
   * `frames` of a kind are [frame, draws, ms, firstMs], for the frames it was drawn in.
   */
  report() {
    this.recording = false;
    return { frames: this.frame, kinds: [...this.kinds.values()].map(({ frameDraws, frameMs, frameFirstMs, geometries, ...kind }) => (
      { ...kind, geometries: geometries.size })) };
  }
}
