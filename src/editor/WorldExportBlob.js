export function worldExportBlob(document) {
  return new Blob([JSON.stringify(document)], { type: 'application/json' });
}
