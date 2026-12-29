'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const origin = 'https://nault-wallet-staging.vercel.app';
const origins = [origin, 'https://nault-tablet-css-test.vercel.app', 'https://nault-android-test.vercel.app'];
const ip = '192.0.2.10';
const secret = 'a'.repeat(64); // synthetic test value only
const upstream = 'https://twister32.changeip.org/api/push-test/';
const keys = ['NAULT_PUSH_TEST_PROXY_TOKEN', 'NAULT_PUSH_TEST_ALLOWED_IPS'];

async function setup(t, configured = true) {
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
  if (configured) {
    process.env[keys[0]] = secret;
    process.env[keys[1]] = ip;
  } else {
    delete process.env[keys[0]];
    delete process.env[keys[1]];
  }
  // No network access. Every allowed request must go through this mock.
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({url, options});
    return Response.json({enabled: false});
  });
  const {default: proxy} = await import('../api/nault-push-proxy.mjs');
  return {proxy, calls};
}
function request(route, options = {}, host = origin) {
  return new Request(host + '/api/nault-push-proxy?' + route, {
    ...options,
    headers: {'x-forwarded-for': ip, ...options.headers},
  });
}

test('test bridge fails closed without server-side credentials', async t => {
  const {proxy, calls} = await setup(t, false);
  for (const host of origins) {
    assert.equal((await proxy.fetch(request('route=config', {}, host))).status, 503);
  }
  assert.equal(calls.length, 0);
});

test('reject other hosts, IPs, multi-address headers and unapproved paths', async t => {
  const {proxy, calls} = await setup(t);
  for (const host of [
    'https://other.invalid',
    'https://nault-tablet-css-test-git-pr-42.vercel.app',
    'https://nault-wallet-staging.vercel.app.other.invalid',
    'http://nault-wallet-staging.vercel.app',
    'https://nault-wallet-staging.vercel.app:8443',
  ]) {
    assert.equal((await proxy.fetch(request('route=config', {}, host))).status, 503);
  }
  for (const client of ['192.0.2.11', ip + ', 192.0.2.11', 'invalid']) {
    assert.equal((await proxy.fetch(request('route=config', {headers: {'x-forwarded-for': client}}))).status, 403);
  }
  assert.equal((await proxy.fetch(request('route=healthz'))).status, 404);
  assert.equal((await proxy.fetch(request('route=config', {method: 'POST'}))).status, 404);
  assert.equal(calls.length, 0);
});

test('authorized configuration uses only the authenticated test backend', async t => {
  const {proxy, calls} = await setup(t);
  const response = await proxy.fetch(request('route=config'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {enabled: false});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, upstream + 'config');
  assert.equal(calls[0].options.headers.get('X-Nault-Test-Token'), secret);
  assert.equal(calls[0].options.headers.get('X-Nault-Client-IP'), ip);
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.cache, 'no-store');
});

test('subscription changes require same-origin, bounded JSON and bearer credentials for an ID', async t => {
  const {proxy, calls} = await setup(t);
  const headers = {origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'};
  assert.equal((await proxy.fetch(request('route=subscriptions', {method:'POST', headers: {...headers, origin:'https://other.invalid'}, body:'{}'}))).status, 403);
  assert.equal((await proxy.fetch(request('route=subscriptions', {method:'POST', headers: {...headers, 'content-type':'text/plain'}, body:'{}'}))).status, 415);
  assert.equal((await proxy.fetch(request('route=subscriptions', {method:'POST', headers, body:'x'.repeat(32769)}))).status, 413);
  const id = 'i'.repeat(32);
  assert.equal((await proxy.fetch(request('route=subscriptions&id=' + id, {method:'PUT', headers, body:'{}'}))).status, 401);
  assert.equal(calls.length, 0);
  const authorization = 'Bearer ' + 'b'.repeat(43);
  const response = await proxy.fetch(request('route=subscriptions&id=' + id, {method:'PUT', headers: {...headers, authorization}, body:'{}'}));
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, upstream + 'subscriptions/' + id);
  assert.equal(calls[0].options.headers.get('authorization'), authorization);
});

test('all three stable test hosts use the same test backend, never another origin', async t => {
  const {proxy, calls} = await setup(t);
  for (const host of origins) {
    const config = await proxy.fetch(request('route=config', {}, host));
    assert.equal(config.status, 200);
    assert.equal(calls.at(-1).url, upstream + 'config');
    const headers = {origin: host, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'};
    const count = calls.length;
    for (const other of origins.filter(item => item !== host)) {
      const wrongOrigin = request('route=subscriptions', {method:'POST', headers: {...headers, origin:other}, body:'{}'}, host);
      assert.equal((await proxy.fetch(wrongOrigin)).status, 403);
    }
    const crossSite = request('route=subscriptions', {method:'POST', headers: {...headers, 'sec-fetch-site':'cross-site'}, body:'{}'}, host);
    assert.equal((await proxy.fetch(crossSite)).status, 403);
    const wrongIp = request('route=config', {headers: {'x-forwarded-for':'192.0.2.11'}}, host);
    assert.equal((await proxy.fetch(wrongIp)).status, 403);
    assert.equal(calls.length, count);
    const enrollment = request('route=subscriptions', {method:'POST', headers, body:'{}'}, host);
    assert.equal((await proxy.fetch(enrollment)).status, 200);
    assert.equal(calls.at(-1).url, upstream + 'subscriptions');
    assert.equal(calls.at(-1).options.headers.get('Origin'), host);
    assert.equal(calls.at(-1).options.headers.get('X-Nault-Test-Token'), secret);
  }
  assert.equal(calls.length, 6);
});

test('missing or malformed IP allowlist or token disables every stable host', async t => {
  const {proxy, calls} = await setup(t);
  for (const [token, ips] of [['', ip], ['short', ip], [secret, ''], [secret, 'invalid']]) {
    process.env[keys[0]] = token;
    process.env[keys[1]] = ips;
    for (const host of origins) {
      assert.equal((await proxy.fetch(request('route=config', {}, host))).status, 503);
    }
  }
  assert.equal(calls.length, 0);
});

test('Vercel retains master toolchain commands and routes API before SPA fallback', () => {
  const config = require('../vercel.json');
  assert.equal(config.installCommand, 'bash scripts/vercel-pwa.sh install');
  assert.equal(config.buildCommand, 'bash scripts/vercel-pwa.sh build');
  assert.equal(config.git.deploymentEnabled['maintenance/**'], false);
  assert.deepEqual(config.rewrites, [
    {source:'/api/push/config', destination:'/api/nault-push-proxy?route=config'},
    {source:'/api/push/subscriptions', destination:'/api/nault-push-proxy?route=subscriptions'},
    {source:'/api/push/subscriptions/:id', destination:'/api/nault-push-proxy?route=subscriptions&id=:id'},
    {source:'/((?!api/).*)', destination:'/index.html'},
  ]);
  assert.equal(require('../package.json').engines.node, '24.x');
  const rootNpmrc = require('node:fs').readFileSync(require('node:path').join(__dirname, '../.npmrc'), 'utf8');
  assert.match(rootNpmrc, /^legacy-peer-deps=true$/m);
});
