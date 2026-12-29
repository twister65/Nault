import { isIP } from 'node:net';

// Exact, stable origins only. Arbitrary Vercel preview URLs must never reach the test backend.
const ORIGINS = new Set([
  'https://nault-wallet-staging.vercel.app',
  'https://nault-tablet-css-test.vercel.app',
  'https://nault-android-test.vercel.app',
]);
const UPSTREAM = 'https://twister32.changeip.org/api/push-test/';
const LIMIT = 32768;
function reply(status) {
  return Response.json({ error: 'Web Push test unavailable' }, { status, headers: { 'Cache-Control': 'no-store' } });
}
export default {
  async fetch(request) {
    const secret = process.env.NAULT_PUSH_TEST_PROXY_TOKEN || '';
    const allowed = (process.env.NAULT_PUSH_TEST_ALLOWED_IPS || '').split(',').map(s => s.trim()).filter(s => isIP(s));
    const url = new URL(request.url);
    const origin = url.origin;
    if (!ORIGINS.has(origin) || !/^[a-f0-9]{64}$/.test(secret) || !allowed.length) return reply(503);
    const ip = request.headers.get('x-forwarded-for') || '';
    if (!isIP(ip) || !allowed.includes(ip)) return reply(403);
    const route = url.searchParams.get('route');
    const id = url.searchParams.get('id');
    let path;
    if (route === 'config' && !id && request.method === 'GET') path = 'config';
    else if (route === 'subscriptions' && !id && request.method === 'POST') path = 'subscriptions';
    else if (route === 'subscriptions' && /^[A-Za-z0-9_-]{32}$/.test(id || '') && ['PUT','DELETE'].includes(request.method)) path = 'subscriptions/' + id;
    else return reply(404);
    if (request.method !== 'GET' && (request.headers.get('origin') !== origin || request.headers.get('sec-fetch-site') !== 'same-origin')) return reply(403);
    const headers = new Headers({ 'X-Nault-Test-Token': secret, 'X-Nault-Client-IP': ip });
    let body;
    if (request.method !== 'GET') {
      headers.set('Origin', origin);
      headers.set('Sec-Fetch-Site', 'same-origin');
      if (id) {
        const authorization = request.headers.get('authorization') || '';
        if (!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)) return reply(401);
        headers.set('Authorization', authorization);
      }
    }
    if (['POST','PUT'].includes(request.method)) {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return reply(415);
      if (Number(request.headers.get('content-length')) > LIMIT) return reply(413);
      const reader = request.body?.getReader();
      if (!reader) return reply(400);
      const parts = []; let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > LIMIT) { await reader.cancel(); return reply(413); }
          parts.push(Buffer.from(value));
        }
      } catch { return reply(400); }
      body = Buffer.concat(parts);
      headers.set('Content-Type', 'application/json');
    }
    try {
      const upstream = await fetch(UPSTREAM + path, { method: request.method, headers, body, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(13000) });
      const responseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      if (upstream.status === 204) return new Response(null, { status: 204, headers: responseHeaders });
      if (!(upstream.headers.get('content-type') || '').includes('application/json')) return reply(upstream.status >= 400 && upstream.status <= 599 ? upstream.status : 502);
      const data = await upstream.json();
      return Response.json(data, { status: upstream.status, headers: responseHeaders });
    } catch { return reply(502); }
  }
};
