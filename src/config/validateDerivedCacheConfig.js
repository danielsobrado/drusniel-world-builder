const SUPPORTED_BACKENDS = Object.freeze(['indexeddb']);
const SUPPORTED_HASHES = Object.freeze(['sha256']);
const SUPPORTED_COMPRESSIONS = Object.freeze(['auto', 'none']);

function assertPlainObject(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid editor configuration: ${path} must be an object.`);
  }
}

function assertBoolean(value, path) {
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid editor configuration: ${path} must be boolean.`);
  }
}

function assertNonNegativeNumber(value, path) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid editor configuration: ${path} must be a non-negative finite number.`);
  }
}

function assertPositiveInteger(value, path) {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid editor configuration: ${path} must be a positive integer.`);
  }
}

/**
 * Validates the optional `derivedCache` configuration block.
 */
export function validateDerivedCacheConfig(block) {
  if (block === undefined) return;
  assertPlainObject(block, 'derivedCache');
  assertBoolean(block.enabled, 'derivedCache.enabled');

  if (block.memory !== undefined) {
    assertPlainObject(block.memory, 'derivedCache.memory');
    assertNonNegativeNumber(block.memory.maxBytes, 'derivedCache.memory.maxBytes');
  }

  if (block.persistent !== undefined) {
    assertPlainObject(block.persistent, 'derivedCache.persistent');
    assertBoolean(block.persistent.enabled, 'derivedCache.persistent.enabled');
    if (block.persistent.backend !== undefined && !SUPPORTED_BACKENDS.includes(block.persistent.backend)) {
      throw new Error(
        `Invalid editor configuration: derivedCache.persistent.backend must be one of ${SUPPORTED_BACKENDS.join(', ')}.`,
      );
    }
    assertNonNegativeNumber(block.persistent.maxBytes, 'derivedCache.persistent.maxBytes');
    if (block.persistent.highWatermark !== undefined) {
      if (!Number.isFinite(block.persistent.highWatermark)
          || block.persistent.highWatermark <= 0
          || block.persistent.highWatermark > 1) {
        throw new Error(
          'Invalid editor configuration: derivedCache.persistent.highWatermark must be within (0, 1].',
        );
      }
    }
    if (block.persistent.lowWatermark !== undefined) {
      if (!Number.isFinite(block.persistent.lowWatermark)
          || block.persistent.lowWatermark < 0
          || block.persistent.lowWatermark >= (block.persistent.highWatermark ?? 1)) {
        throw new Error(
          'Invalid editor configuration: derivedCache.persistent.lowWatermark must be within [0, highWatermark).',
        );
      }
    }
  }

  if (block.admission !== undefined) {
    assertPlainObject(block.admission, 'derivedCache.admission');
    if (block.admission.minGenerateMs !== undefined) {
      assertNonNegativeNumber(block.admission.minGenerateMs, 'derivedCache.admission.minGenerateMs');
    }
    if (block.admission.maxWriteToGenerateRatio !== undefined) {
      assertNonNegativeNumber(
        block.admission.maxWriteToGenerateRatio,
        'derivedCache.admission.maxWriteToGenerateRatio',
      );
    }
    if (block.admission.maxWriteCostMs !== undefined) {
      assertNonNegativeNumber(
        block.admission.maxWriteCostMs,
        'derivedCache.admission.maxWriteCostMs',
      );
    }
  }

  if (block.records !== undefined) {
    assertPlainObject(block.records, 'derivedCache.records');
    assertPositiveInteger(block.records.maxBytes, 'derivedCache.records.maxBytes');
    if (block.records.compression !== undefined
        && !SUPPORTED_COMPRESSIONS.includes(block.records.compression)) {
      throw new Error(
        `Invalid editor configuration: derivedCache.records.compression must be one of ${SUPPORTED_COMPRESSIONS.join(', ')}.`,
      );
    }
  }

  if (block.integrity !== undefined) {
    assertPlainObject(block.integrity, 'derivedCache.integrity');
    if (block.integrity.hash !== undefined && !SUPPORTED_HASHES.includes(block.integrity.hash)) {
      throw new Error(
        `Invalid editor configuration: derivedCache.integrity.hash must be one of ${SUPPORTED_HASHES.join(', ')}.`,
      );
    }
  }

  if (block.concurrency !== undefined) {
    assertPlainObject(block.concurrency, 'derivedCache.concurrency');
    if (block.concurrency.reads !== undefined) {
      assertPositiveInteger(block.concurrency.reads, 'derivedCache.concurrency.reads');
    }
    if (block.concurrency.writes !== undefined) {
      assertPositiveInteger(block.concurrency.writes, 'derivedCache.concurrency.writes');
    }
    if (block.concurrency.maxPendingWrites !== undefined) {
      assertPositiveInteger(
        block.concurrency.maxPendingWrites,
        'derivedCache.concurrency.maxPendingWrites',
      );
    }
    if (block.concurrency.maxQueuedWriteBytes !== undefined) {
      assertNonNegativeNumber(
        block.concurrency.maxQueuedWriteBytes,
        'derivedCache.concurrency.maxQueuedWriteBytes',
      );
    }
  }
}
