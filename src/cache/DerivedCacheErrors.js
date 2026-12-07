export class DerivedCacheError extends Error {
  constructor(message, { code = 'derived_cache_error', cause } = {}) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = this.constructor.name;
    this.code = code;
  }
}

export class CacheUnavailableError extends DerivedCacheError {
  constructor(message, options = {}) {
    super(message, { ...options, code: 'cache_unavailable' });
  }
}

export class CacheQuotaError extends DerivedCacheError {
  constructor(message, options = {}) {
    super(message, { ...options, code: 'cache_quota' });
  }
}

export class CacheCorruptionError extends DerivedCacheError {
  constructor(message, options = {}) {
    super(message, { ...options, code: 'cache_corruption' });
  }
}

export class CacheVersionError extends DerivedCacheError {
  constructor(message, options = {}) {
    super(message, { ...options, code: 'cache_version' });
  }
}

export class CacheValidationError extends DerivedCacheError {
  constructor(message, options = {}) {
    super(message, { ...options, code: 'cache_validation' });
  }
}

export function isQuotaExceededError(error) {
  if (!error) return false;
  if (error instanceof CacheQuotaError) return true;
  return error.name === 'QuotaExceededError'
    || error.code === 22
    || error.code === 1014
    || error.name === 'NS_ERROR_DOM_QUOTA_REACHED';
}
