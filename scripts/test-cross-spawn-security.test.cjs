'use strict';

// Dependabot #260: Windows command injection in cross-spawn.
// Keep the CommonJS 7.x API and use 7.1.2, including the batch-file regression fix.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pkg = require('../package.json');
const lock = require('../package-lock.json');
const patched = '7.1.2';

test('all cross-spawn copies are pinned, patched and development-only', () => {
  assert.equal(pkg.overrides['cross-spawn@^7.0.0'], patched);
  const copies = Object.entries(lock.packages).filter(([key]) =>
    key === 'node_modules/cross-spawn' || key.endsWith('/node_modules/cross-spawn'));
  assert.ok(copies.length > 0);
  for (const [key, entry] of copies) {
    assert.equal(entry.version, patched, key);
    assert.equal(entry.dev, true, key);
    assert.match(entry.integrity, /^sha512-/);
  }
  if (lock.dependencies) {
    let count = 0;
    function inspect(dependencies) {
      for (const [name, entry] of Object.entries(dependencies || {})) {
        if (name === 'cross-spawn') {
          count++;
          assert.equal(entry.version, patched);
          assert.equal(entry.dev, true);
          assert.match(entry.integrity, /^sha512-/);
        }
        inspect(entry.dependencies);
      }
    }
    inspect(lock.dependencies);
    assert.equal(count, copies.length);
  }
});

test('each cross-spawn consumer resolves the patched installed CommonJS API', () => {
  const consumers = Object.entries(lock.packages).filter(([, entry]) =>
    Object.hasOwn(entry.dependencies || {}, 'cross-spawn'));
  assert.ok(consumers.length >= 3);
  for (const [key] of consumers) {
    const consumerRequire = createRequire(path.resolve(__dirname, '..', key, 'package.json'));
    assert.equal(consumerRequire('cross-spawn/package.json').version, patched, key);
    const spawn = consumerRequire('cross-spawn');
    assert.equal(typeof spawn, 'function', key);
    assert.equal(typeof spawn.sync, 'function', key);
    const child = spawn.sync(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', 'hello world'], {
      encoding: 'utf8', timeout: 10000
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, 'hello world');
  }
});

test('Windows batch files forward ordinary arguments without breaking the caller', {
  skip: process.platform !== 'win32'
}, () => {
  const spawn = require('cross-spawn');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nault cross-spawn-'));
  try {
    const batch = path.join(dir, 'nault-test.cmd');
    fs.writeFileSync(path.join(dir, 'echo.cjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');
    fs.writeFileSync(batch, '@echo off\r\n"%NAULT_TEST_NODE%" "%~dp0echo.cjs" %*\r\n');
    const child = spawn.sync(batch, ['hello world', 'plain'], {
      env: { ...process.env, NAULT_TEST_NODE: process.execPath },
      encoding: 'utf8', timeout: 10000
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), ['hello world', 'plain']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
