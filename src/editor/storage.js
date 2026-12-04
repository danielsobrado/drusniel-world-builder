import { AzgaarImportWorkerClient } from './import/AzgaarImportWorkerClient.js';
import { KeyedStorageOperations } from './KeyedStorageOperations.js';
import { prepareWorldExport, worldExportBlob } from './WorldExport.js';
import { isAzgaarFullJson } from './import/AzgaarJsonImporter.js';
import { buildAzgaarImportSummary } from './import/AzgaarMacroWorldSource.js';
import {
  browserDocument,
  createBrowserStorageRecord,
  preferredBrowserRecord,
  serializeBrowserFallback,
} from './BrowserStorageRecord.js';

const DATABASE_NAME = 'simcity-dnd-worlds';
const DATABASE_VERSION = 1;
const STORE_NAME = 'worlds';
const browserMutations = new KeyedStorageOperations();

function storageFailure(message, primaryError, fallbackError) {
  const error = typeof AggregateError === 'function'
    ? new AggregateError([primaryError, fallbackError].filter(Boolean), message)
    : new Error(message);
  if (!(error instanceof Error)) return error;
  error.cause ??= fallbackError ?? primaryError;
  error.storageFailure = true;
  return error;
}

function warnIndexedDbFallback(operation, error) {
  console.warn(`IndexedDB ${operation} failed; using localStorage fallback.`, error);
}

export function parseDocument(serialized) {
  const document = JSON.parse(serialized);
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new Error('The selected file is not a valid map document.');
  }
  return document;
}

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.addEventListener('upgradeneeded', () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    });
    let blocked = false;
    request.addEventListener('blocked', () => {
      blocked = true;
      reject(new Error('IndexedDB open was blocked by another connection.'));
    });
    request.addEventListener('success', () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    });
    request.addEventListener('error', () => reject(request.error ?? new Error('IndexedDB failed to open.')));
  });
}

async function withStore(mode, action) {
  const database = await openDatabase();
  if (!database) {
    return action(null);
  }
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const store = transaction.objectStore(STORE_NAME);
      let result;
      try {
        result = action(store);
      } catch (error) {
        reject(error);
        return;
      }
      transaction.addEventListener('complete', () => resolve(result?.result));
      transaction.addEventListener('abort', () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.')));
      transaction.addEventListener('error', () => reject(transaction.error ?? new Error('IndexedDB transaction failed.')));
    });
  } finally {
    database.close();
  }
}

async function listIndexedDbDocuments(prefix) {
  const database = await openDatabase();
  if (!database) return null;
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`, false, false);
      const matches = [];
      const request = store.openCursor(range);
      request.addEventListener('success', () => {
        const cursor = request.result;
        if (!cursor) return;
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          matches.push({ key: cursor.key, document: cursor.value });
        }
        cursor.continue();
      });
      request.addEventListener('error', () => {
        reject(request.error ?? new Error('IndexedDB document listing failed.'));
      });
      transaction.addEventListener('complete', () => resolve(matches));
      transaction.addEventListener('abort', () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.')));
      transaction.addEventListener('error', () => reject(transaction.error ?? new Error('IndexedDB transaction failed.')));
    });
  } finally {
    database.close();
  }
}

function saveToLocalStorage(storageKey, document) {
  const record = createBrowserStorageRecord(document, null, { fallback: true });
  localStorage.setItem(storageKey, serializeBrowserFallback(record));
}

function loadFromLocalStorage(storageKey) {
  const serialized = localStorage.getItem(storageKey);
  return serialized ? parseDocument(serialized) : null;
}

async function listLocalStorageDocuments(prefix) {
  const matches = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const document = loadFromLocalStorage(key);
      if (document !== null) matches.push({ key, document });
    } catch (error) {
      console.warn(`Ignoring invalid legacy browser document "${key}".`, error);
    }
  }
  return matches;
}

function mergeDocumentLists(primary, local) {
  const byKey = new Map(local.map((entry) => [entry.key, entry]));
  for (const entry of primary) {
    byKey.set(entry.key, {
      key: entry.key,
      document: preferredBrowserRecord(entry.document, byKey.get(entry.key)?.document),
    });
  }
  return [...byKey.values()]
    .map(({ key, document }) => ({ key, document: browserDocument(document) }))
    .sort((left, right) => left.key.localeCompare(right.key));
}

export async function saveToBrowser(storageKey, document) {
  const snapshot = structuredClone(document);
  return browserMutations.run(storageKey, () => saveBrowserSnapshot(storageKey, snapshot));
}

async function saveBrowserSnapshot(storageKey, snapshot) {
  let indexedDbError = null;
  try {
    if (typeof indexedDB !== 'undefined') {
      let previousLocal = null;
      try {
        previousLocal = localStorage.getItem(storageKey);
      } catch {
        // IndexedDB remains usable when localStorage is denied.
      }
      let localRecord = null;
      try {
        localRecord = previousLocal ? parseDocument(previousLocal) : null;
      } catch {
        // An invalid fallback must not prevent saving a valid document.
      }
      const record = createBrowserStorageRecord(snapshot, localRecord);
      await withStore('readwrite', (store) => store.put(record, storageKey));
      try {
        if (localStorage.getItem(storageKey) === previousLocal) {
          localStorage.removeItem(storageKey);
        }
      } catch {
        // The record acknowledges the old fallback even if cleanup is denied.
      }
      return;
    }
  } catch (error) {
    indexedDbError = error;
    warnIndexedDbFallback('save', error);
  }
  try {
    saveToLocalStorage(storageKey, snapshot);
  } catch (fallbackError) {
    if (indexedDbError) {
      throw storageFailure('Unable to save the browser document.', indexedDbError, fallbackError);
    }
    throw fallbackError;
  }
}

export async function loadFromBrowser(storageKey) {
  let indexedDbError = null;
  let primary = null;
  try {
    if (typeof indexedDB !== 'undefined') {
      primary = await withStore('readonly', (store) => store.get(storageKey));
    }
  } catch (error) {
    indexedDbError = error;
    warnIndexedDbFallback('load', error);
  }
  try {
    const document = browserDocument(preferredBrowserRecord(primary, loadFromLocalStorage(storageKey)));
    if (document !== null || !indexedDbError) return document;
    throw storageFailure('Unable to load the browser document.', indexedDbError, null);
  } catch (fallbackError) {
    if (primary != null) return browserDocument(primary);
    if (fallbackError?.storageFailure && indexedDbError) throw fallbackError;
    if (indexedDbError) {
      throw storageFailure('Unable to load the browser document.', indexedDbError, fallbackError);
    }
    throw fallbackError;
  }
}

export async function deleteFromBrowser(storageKey) {
  return browserMutations.run(storageKey, () => deleteBrowserSnapshot(storageKey));
}

async function deleteBrowserSnapshot(storageKey) {
  try {
    const serialized = localStorage.getItem(storageKey);
    if (typeof indexedDB === 'undefined') {
      localStorage.removeItem(storageKey);
      return;
    }

    let fallback = null;
    try {
      fallback = serialized ? parseDocument(serialized) : null;
    } catch {
      // Invalid fallback data is never the active save.
    }
    const primary = fallback ? await withStore('readonly', (store) => store.get(storageKey)) : null;
    const fallbackIsCurrent = fallback !== null && preferredBrowserRecord(primary, fallback) === fallback;
    const removeOriginalFallback = () => {
      if (localStorage.getItem(storageKey) === serialized) localStorage.removeItem(storageKey);
    };
    // Keep the current copy until its counterpart has been removed successfully.
    if (!fallbackIsCurrent) removeOriginalFallback();
    await withStore('readwrite', (store) => store.delete(storageKey));
    if (fallbackIsCurrent) removeOriginalFallback();
  } catch (error) {
    throw storageFailure('Unable to delete the browser document.', error, null);
  }
}

export async function listBrowserDocuments(prefix) {
  if (typeof prefix !== 'string') {
    throw new Error('Browser document prefixes must be strings.');
  }
  let indexedDbError = null;
  try {
    const documents = await listIndexedDbDocuments(prefix);
    if (documents) {
      try {
        return mergeDocumentLists(documents, await listLocalStorageDocuments(prefix));
      } catch {
        return mergeDocumentLists(documents, []);
      }
    }
  } catch (error) {
    indexedDbError = error;
    warnIndexedDbFallback('listing', error);
  }
  try {
    const documents = await listLocalStorageDocuments(prefix);
    if (documents.length > 0 || !indexedDbError) return mergeDocumentLists([], documents);
    throw storageFailure('Unable to list browser documents.', indexedDbError, null);
  } catch (fallbackError) {
    if (fallbackError?.storageFailure && indexedDbError) throw fallbackError;
    if (indexedDbError) {
      throw storageFailure('Unable to list browser documents.', indexedDbError, fallbackError);
    }
    throw fallbackError;
  }
}

export async function loadJsonFromUrl(url, { fetchImpl = null } = {}) {
  const resolvedFetch = fetchImpl ?? globalThis.fetch?.bind(globalThis);
  if (typeof resolvedFetch !== 'function') {
    throw new Error('URL loading is unavailable in this browser.');
  }
  const response = await resolvedFetch(url);
  if (!response.ok) {
    throw new Error(`Unable to load ${url}: HTTP ${response.status}.`);
  }
  return parseDocument(await response.text());
}

function downloadJsonBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function exportJson(documentValue, fileName) {
  downloadJsonBlob(worldExportBlob(documentValue), fileName);
}

export async function exportMap(worldDocument) {
  const fileName = `simcity-dnd-world-${Date.now()}.json`;
  downloadJsonBlob(await prepareWorldExport(worldDocument), fileName);
}

export async function importJson(file) {
  return parseDocument(await file.text());
}

export async function importMap(file, {
  config = null,
  resolveAzgaarOptions = null,
} = {}) {
  return importMapDocument(await importJson(file), {
    config,
    resolveAzgaarOptions,
  });
}

export async function importMapUrl(url, options = {}) {
  return importMapDocument(await loadJsonFromUrl(url, options), options);
}

export async function importMapDocument(document, {
  config = null,
  resolveAzgaarOptions = null,
} = {}) {
  if (!isAzgaarFullJson(document)) {
    return document;
  }
  if (!config) {
    throw new Error('Importing an Azgaar map requires the editor configuration.');
  }
  const summary = buildAzgaarImportSummary(document, config);
  const options = await resolveAzgaarOptions?.(summary) ?? {};
  const worker = new AzgaarImportWorkerClient();
  try {
    return await worker.convert(document, config, options);
  } finally {
    worker.dispose();
  }
}
