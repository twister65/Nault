'use strict';

// Run with the packaged Electron executable and ELECTRON_RUN_AS_NODE=1,
// not the development Node.js binary: these bindings must work in Electron.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

assert.ok(process.versions.electron, 'Run using packaged Electron');
const app = path.resolve(process.argv[2]);
for (const file of ['dist/index.html', 'desktop-app/dist/desktop-app.js', 'desktop-app/dist/preload.js']) {
  assert.ok(fs.existsSync(path.join(app, file)), 'Missing packaged file: ' + file);
}
const requireFromApp = createRequire(path.join(app, 'package.json'));
for (const name of ['node-hid', '@ledgerhq/hw-transport-node-hid-noevents']) {
  requireFromApp(name);
}
for (const name of ['usb', '@ledgerhq/hw-transport-node-hid']) {
  assert.throws(() => requireFromApp.resolve(name), {code: 'MODULE_NOT_FOUND'}, 'Retired dependency present: ' + name);
}
console.log('Packaged native bindings OK; Electron', process.versions.electron);
