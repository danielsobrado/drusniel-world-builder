/**
 * What the world builder and its labs agree on. The rules behind the types are in
 * docs/plans/libraries/lab-integration-plumbing-2026-12-31.md; test/labs-contract.test.js holds the adapters to them.
 */

/** 'workshop' is our own building generator, until the House Lab replaces it. */
export type LabId = 'workshop' | 'stones' | 'textures' | 'npcs' | 'houses' | 'castles' | 'valleys' | 'simulator';
export type LabLevel = 'near' | 'middle' | 'far';

export interface LabAttribute { readonly array: Float32Array | Uint8Array | Uint16Array; readonly itemSize: number; readonly normalized: boolean }

/** The shape SettlementMeshData.js packs, so its install path takes lab meshes unchanged. */
export interface LabPart {
  readonly slot: string;
  /** The same in every level, but for a mask that only some need: where one is left out it is zero throughout. */
  readonly attributes: Readonly<Record<string, LabAttribute>>;
  readonly index: Uint16Array | Uint32Array | null;
}
export interface LabMesh {
  readonly level: LabLevel;
  readonly parts: readonly LabPart[];
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  readonly triangles: number;
  /** Of the buffers behind the parts, each counted once. */
  readonly bytes: number;
  /** What else a generator says of its mesh: small plain data, kept with it. */
  readonly meta?: object;
}

export type GroundSampler = (x: number, z: number) => { height: number; normal: readonly [number, number, number] } | null;
/** What crosses to a worker in its place. Row by row, x first. `NaN` where there is no ground. */
export interface GroundGrid { readonly minX: number; readonly minZ: number; readonly step: number; readonly columns: number; readonly rows: number; readonly heights: Float32Array }

export interface LabGenerateRequest { readonly levels: readonly LabLevel[]; readonly options?: object; readonly ground?: GroundGrid | null }

/** One per lab. Runs in a worker or on the calling thread, touches no page, GPU or clock. */
export interface LabGenerator<Input, Recipe> {
  readonly id: LabId;
  /** Changes when the lab's generating code changes, not with every release. */
  readonly generatorVersion: string;
  /** The lab's own level for each of ours, matched by triangle count and not by name. */
  readonly tiers: Readonly<Record<LabLevel, string | number>>;
  /** Throws LabError 'invalid_recipe' or 'unsupported_version'. */
  normalize(input: Input): Recipe;
  /** Whether a recipe is worth storing. All are, unless told: some meshes are made faster than they are read. */
  keeps?(recipe: Recipe): boolean;
  /** One mesh for each of the lab's levels that was asked for: two of ours may share one. A level with nothing simpler to show is left out. */
  generate(recipe: Recipe, request: LabGenerateRequest): LabMesh[] | Promise<LabMesh[]>;
}

export interface LabBuildRequest extends LabGenerateRequest {
  /** Metres away, say: the lowest is built first. 0 unless told. */
  readonly priority?: number;
  /** Takes the request back. One that a thread has begun is finished and stored, and given to nobody. */
  readonly signal?: AbortSignal;
}
export interface LabBuilderState { readonly queued: number; readonly running: number; /** A guess, from what was finished so far. */ readonly bytesPending: number; readonly degraded: boolean }

/** Builds the meshes of all labs on a few threads that they share. Equal requests at one time are built once and share their arrays. */
export interface LabBuilder {
  readonly state: LabBuilderState;
  /** Jobs that the threads take at once. More only wait. */
  readonly capacity: number;
  /** Rejects with a `LabError`, or with the reason of `signal`. The arrays are the caller's. */
  build(lab: LabId, input: unknown, request: LabBuildRequest): Promise<LabMesh[]>;
  reprioritize(score: (job: { readonly key: string; readonly priority: number }) => number | undefined): void;
  setLoading(active: boolean): void;
  dispose(): void;
}
/** Where the threads keep what they made (LabMeshStore.js). */
export interface LabCacheSettings { readonly databaseName?: string; readonly maxBytes: number; readonly highWatermark: number; readonly lowWatermark: number; readonly maxRecordBytes: number; readonly compression: 'auto' | 'none' }
export interface LabBuilderOptions {
  readonly workerFactory?: (() => Worker) | null;
  readonly lanes?: number;
  /** Threads while a load is boosted. */
  readonly loadingLanes?: number;
  /** Null keeps nothing. */
  readonly cache?: LabCacheSettings | null;
}
export declare function createLabBuilder(options?: LabBuilderOptions): LabBuilder;

export type LabErrorCode = 'invalid_recipe' | 'unsupported_version' | 'generation_failed' | 'worker_failed' | 'disposed' | 'unknown_lab';
export declare class LabError extends Error {
  constructor(code: LabErrorCode, lab: LabId, message: string, options?: ErrorOptions);
  readonly code: LabErrorCode;
  readonly lab: LabId;
}
