/** Megabytes as a player reads them. */
export const gigabytes = (megabytes) => `${(megabytes / 1000).toFixed(1).replace('.0', '')} GB`;
