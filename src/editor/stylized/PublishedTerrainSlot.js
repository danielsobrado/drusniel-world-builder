/** Only the page actually assigned to the visible terrain may feed a scatter build. */
export function publishedTerrainDescriptor(slot) {
  return slot?.mesh?.visible && slot.page ? (slot.activeDescriptor ?? slot.descriptor) : null;
}

export function isCurrentScatterJob(slot, job) {
  return Boolean(job && publishedTerrainDescriptor(slot)?.key === job.descriptor.key
    && slot.page === job.page && slot.pageRevision === job.revision);
}
