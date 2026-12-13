'use strict';

// Dependabot alerts #185 and #156 (engine.io denial of service),
// #177 (socket.io-parser binary attachment exhaustion), #128 (ws DoS).
// GHSA-v775-f652-7rv6: Engine.IO unhandled upgrade error denial of service.
// These dependencies run in Karma's development/test server, not the wallet.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const manifest = require('../package.json');
const lock = require('../package-lock.json');
const pk = lock.packages;
const copies = name => Object.entries(pk).filter(([p]) => p === 'node_modules/' + name || p.endsWith('/node_modules/' + name));

test('retired Karma Socket.IO and Engine.IO dependencies cannot return', () => {
  for (const name of ['karma', 'socket.io', 'socket.io-adapter', 'socket.io-parser', 'engine.io', 'engine.io-parser']) {
    assert.deepEqual(copies(name), [], name);
  }
});

test('all ws copies retain the patched version and npm integrity', () => {
  assert.equal(manifest.overrides.ws, '8.21.0');
  assert.ok(copies('ws').length > 0);
  for (const [p, entry] of copies('ws')) {
    assert.equal(entry.version, '8.21.0', p);
    assert.match(entry.integrity || '', /^sha512-/, p);
    assert.equal(entry.resolved, 'https://registry.npmjs.org/ws/-/ws-8.21.0.tgz', p);
    assert.equal(entry.dev, true, p);
  }
  const req = createRequire(require.resolve('@vitest/browser'));
  const ws = req('ws');
  assert.equal(typeof ws.WebSocketServer, 'function');
});

test('Electron and Ledger security pins remain unchanged', () => {
  assert.match(manifest.devDependencies.electron, /^45\.[0-9]+\.[0-9]+$/);
  assert.equal(manifest.devDependencies.electron, pk['node_modules/electron'].version);
  assert.equal(pk['node_modules/@ledgerhq/hw-transport-node-hid']?.version, '6.27.5');
  assert.equal(pk['node_modules/tar-fs']?.version, '2.1.4');
  assert.equal(pk['node_modules/lodash']?.version, '4.18.1');
});
