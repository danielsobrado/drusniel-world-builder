/**
 * Serves a page's own files through Node while it starts.
 *
 * Chrome aborts every request in flight, local ones too, when a network adapter changes (`net::ERR_NETWORK_CHANGED`).
 * On a Wi-Fi that re-authenticates every ten seconds a page of three thousand modules never finishes loading. A request
 * answered here never reaches Chrome's network stack. Lift it before anything is timed, so that streaming is measured
 * as players have it. The page itself comes from Chrome: one answered here has no address on the local network, and newer
 * versions of Chrome then refuse its connections to the local server.
 *
 * @param {import('playwright').BrowserContext} context
 * @param {string} url the page to open; only its origin is served
 * @returns {Promise<() => Promise<void>>} lifts the shield
 */
export async function shieldStartup(context, url, { fetch = globalThis.fetch, patienceMs = 30000 } = {}) {
  const { origin } = new URL(url), inside = (target) => target.origin === origin;
  const answer = async (route) => {
    const request = route.request();
    if (request.method() !== 'GET' || request.resourceType() === 'document') return route.fallback();
    try {
      const { host, connection, ...headers } = request.headers();
      const response = await fetch(request.url(), { headers, signal: AbortSignal.timeout(patienceMs) });
      const sent = Object.fromEntries(response.headers);
      // Node has already decoded the body.
      delete sent['content-encoding'];
      delete sent['content-length'];
      return await route.fulfill({ status: response.status, headers: sent, body: Buffer.from(await response.arrayBuffer()) });
    } catch {
      // The page closed, or the server did not answer in time: let Chrome report it as it would have.
      return route.fallback().catch(() => {});
    }
  };
  await context.route(inside, answer);
  return () => context.unroute(inside, answer);
}
