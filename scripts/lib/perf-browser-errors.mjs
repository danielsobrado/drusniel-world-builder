/**
 * Keep failures visible without allowing a repeated error to grow the report. Every distinct
 * message is tallied (`byMessage`, bounded), so a report that keeps only the first `limit` still
 * says what the rest were.
 *
 * `net::ERR_NETWORK_CHANGED` is the machine's network changing under Chrome (seen on the laptop:
 * it aborts in-flight requests even to localhost). It is counted apart in `networkChanged` and
 * not in `count`; runners reload a page whose load it broke, and the shots' own gates still judge
 * what was drawn.
 */
const NETWORK_CHANGED = /net::ERR_NETWORK_CHANGED/;

export function createBrowserErrorMonitor(page, limit = 32) {
  let count = 0, networkChanged = 0;
  const errors = [];
  const byMessage = new Map();
  const record = (kind, message) => {
    const text = String(message).slice(0, 4096);
    if (NETWORK_CHANGED.test(text)) { networkChanged++; return; }
    count++;
    if (errors.length < limit) errors.push({ kind, message: text });
    const key = `${kind}: ${text.split('\n')[0].slice(0, 200)}`;
    if (byMessage.has(key) || byMessage.size < 64) byMessage.set(key, (byMessage.get(key) ?? 0) + 1);
  };
  page.on('pageerror', error => record('pageerror', error.stack ?? error.message));
  page.on('console', message => {
    if (message.type() === 'error') record('console', message.text());
  });
  return { snapshot: () => ({ count, errors, truncated: count > errors.length, networkChanged, byMessage: Object.fromEntries(byMessage) }) };
}
