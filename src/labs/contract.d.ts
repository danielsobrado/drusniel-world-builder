/**
 * What the world builder and its labs agree on. The rules behind the types are in
 * docs/plans/libraries/lab-integration-plumbing-2026-12-30.md; test/labs-contract.test.js holds the adapters to them.
 */

/** 'workshop' is our own building generator, until the House Lab replaces it. */
export type LabId = 'workshop' | 'stones' | 'textures' | 'npcs' | 'houses' | 'valleys' | 'simulator';
export type LabLevel = 'near' | 'middle' | 'far';

export interface LabAttribute { readonly array: Float32Array | Uint8Array | Uint16Array; readonly itemSize: number; readonly normalized: boolean }

/** The shape SettlementMeshData.js packs, so its install path takes lab meshes unchanged. */
export interface LabPart {
  readonly slot: string;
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
  /** One mesh for each of the lab's levels that was asked for: two of ours may share one. */
  generate(recipe: Recipe, request: LabGenerateRequest): LabMesh[];
}

export type LabErrorCode = 'invalid_recipe' | 'unsupported_version' | 'generation_failed' | 'worker_failed' | 'disposed' | 'unknown_lab';
export declare class LabError extends Error {
  constructor(code: LabErrorCode, lab: LabId, message: string, options?: ErrorOptions);
  readonly code: LabErrorCode;
  readonly lab: LabId;
}
