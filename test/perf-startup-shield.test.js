import assert from 'node:assert/strict';
import test from 'node:test';
import { shieldStartup } from '../scripts/lib/perf-startup-shield.mjs';

const routeOf = (method = 'GET', type = 'script') => {
  const calls = [];
  return { calls, request: () => ({ method: () => method, resourceType: () => type, url: () => 'http://127.0.0.1:5198/a.js', headers: () => ({ host: 'x', accept: '*/*' }) }),
    fulfill: async (answer) => { calls.push(answer); }, fallback: async () => { calls.push('chrome'); } };
};

test('a starting page gets its own files past the browser network, until the shield is lifted', async () => {
  const routes = new Map(), asked = [];
  const context = { route: async (match, answer) => { routes.set(match, answer); }, unroute: async (match) => { routes.delete(match); } };
  let down = false;
  const fetch = async (url, { headers }) => {
    asked.push(headers);
    if (down) throw new Error('refused');
    return new Response('export {}', { headers: { 'content-type': 'text/javascript', 'content-encoding': 'gzip' } });
  };
  const lift = await shieldStartup(context, 'http://127.0.0.1:5198/?qa=x', { fetch });
  const [[match, answer]] = routes;
  assert.deepEqual([match(new URL('http://127.0.0.1:5198/b')), match(new URL('https://example.com/b'))], [true, false]);
  const served = routeOf(), posted = routeOf('POST'), page = routeOf('GET', 'document'), refused = routeOf();
  await answer(served);
  await answer(posted);
  await answer(page);
  down = true;
  await answer(refused);
  assert.equal(served.calls[0].body.toString(), 'export {}');
  assert.deepEqual(served.calls[0].headers, { 'content-type': 'text/javascript' });
  assert.deepEqual(asked[0], { accept: '*/*' });
  assert.deepEqual([posted.calls, page.calls, refused.calls], [['chrome'], ['chrome'], ['chrome']]);
  assert.equal(asked.length, 2, 'only the two scripts are fetched here');
  await lift();
  assert.equal(routes.size, 0);
});
