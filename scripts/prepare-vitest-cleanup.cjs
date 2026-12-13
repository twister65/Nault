'use strict';

// Stage two: run only in the disposable migration checkout, after applying the
// immutable, validated stage-one artifact. Never modify production declarations.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, obj) => fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
const head = file => JSON.parse(execFileSync('git', ['show', 'HEAD:' + file], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));
const edit = (file, transform) => {
  const before = fs.readFileSync(file, 'utf8');
  const after = transform(before);
  assert.notEqual(after, before, 'Expected cleanup target: ' + file);
  fs.writeFileSync(file, after);
};
function once(source, before, after) {
  assert.equal(source.split(before).length, 2, 'Expected exactly one cleanup marker: ' + before);
  return source.replace(before, after);
}
function removeTest(source, name, replacement) {
  const start = source.indexOf("test('" + name + "'");
  assert.ok(start >= 0, 'Missing old security test: ' + name);
  const end = source.indexOf("\n});", start);
  assert.ok(end >= 0, 'Missing old security test terminator: ' + name);
  return source.slice(0, start) + replacement + source.slice(end + 4);
}
const obsolete = ['karma', 'karma-chrome-launcher', 'karma-cli', 'karma-coverage',
  'karma-coverage-istanbul-reporter', 'karma-jasmine', 'karma-jasmine-html-reporter',
  'jasmine-core', '@types/jasmine', 'istanbul-lib-instrument'];
const removedTree = [...obsolete, 'istanbul-lib-source-maps', 'rimraf', 'socket.io',
  'socket.io-adapter', 'socket.io-parser', 'engine.io', 'engine.io-parser',
  'body-parser', 'http-proxy', 'follow-redirects'];
const obsoleteOverrides = ['engine.io', 'socket.io-parser', 'body-parser', 'follow-redirects'];
const copies = (lock, name) => Object.keys(lock.packages).filter(p => p === 'node_modules/' + name || p.endsWith('/node_modules/' + name));
function assertRemoved(lock) {
  for (const name of removedTree) assert.deepEqual(copies(lock, name), [], 'Unexpected remaining consumer: ' + name);
}

if (process.argv[2] === 'manifest') {
  const p = read('package.json');
  for (const name of obsolete) {
    assert.ok(p.devDependencies[name], 'Missing old direct dependency: ' + name);
    delete p.devDependencies[name];
  }
  write('package.json', p);
} else if (process.argv[2] === 'configure') {
  const lock = read('package-lock.json');
  assertRemoved(lock);
  const p = read('package.json');
  for (const name of obsoleteOverrides) {
    assert.deepEqual(copies(lock, name), []);
    delete p.overrides[name];
  }
  write('package.json', p);
  assert.ok(fs.existsSync('karma.conf.js'));
  fs.unlinkSync('karma.conf.js');

  edit('scripts/prepare-glob-compat.cjs', s => {
    const start = s.indexOf('const changes = [');
    const end = s.indexOf('\n];', start);
    assert.ok(start >= 0 && end > start);
    const old = s.slice(start, end);
    assert.ok(old.includes("['@electron/asar', '3.4.1'"));
    return s.slice(0, start) +
      'const changes = [\n  [\'@electron/asar\', \'3.4.1\', \'lib/crawlfs.js\', \'require("glob")\']' +
      s.slice(end).replace('all five legacy consumer files', 'the legacy Electron ASAR consumer');
  });

  // make-dir 2.x/3.x were pulled in by the removed Istanbul reporters.
  // Keep the remaining make-dir (Less) and all resolved semver checks.
  edit('scripts/test-semver-security.test.cjs', s => {
    s = once(s, "    ['node_modules/make-dir', '5.7.2'],\n", '');
    s = once(s, "    ['node_modules/tiny-async-pool', '5.7.2'],\n    ['node_modules/istanbul-lib-report/node_modules/make-dir', '6.3.1']", "    ['node_modules/tiny-async-pool', '5.7.2']");
    return s + [
      '',
      "test('retired Istanbul make-dir consumers remain absent; remaining copies keep compatible semver', () => {",
      "  assert.equal(lock.packages['node_modules/istanbul-lib-report'], undefined);",
      "  assert.equal(lock.packages['node_modules/istanbul-lib-source-maps'], undefined);",
      "  for (const [path, entry] of Object.entries(lock.packages)) {",
      "    if (!path.endsWith('/make-dir')) continue;",
      "    assert.ok(!['2.1.0', '3.1.0'].includes(entry.version), path + ' retired make-dir copy');",
      "  }",
      "  assert.ok(Object.entries(lock.packages).some(([path, entry]) => path.endsWith('/make-dir') && entry.version === '5.1.0'), 'Less make-dir must remain installed');",
      "});",
      ""
    ].join('\n');
  });

  edit('scripts/test-lodash-security.test.cjs', s => once(
    once(s, " / Karma consumers", " consumers"),
    ",\n    ['node_modules/karma', '6.4.4', '^4.17.21']", ''));

  // Replace obsolete consumer checks with explicit absence assertions.
  // Keep the ws security checks and exercise the real browser-mode consumer.
  edit('scripts/test-socketio-security.test.cjs', s => {
    const start = s.indexOf("const { createRequire }");
    assert.ok(start >= 0);
    return s.slice(0, start) + [
      "const { createRequire } = require('node:module');",
      "const manifest = require('../package.json');",
      "const lock = require('../package-lock.json');",
      "const pk = lock.packages;",
      "const copies = name => Object.entries(pk).filter(([p]) => p === 'node_modules/' + name || p.endsWith('/node_modules/' + name));",
      "",
      "test('retired Karma Socket.IO and Engine.IO dependencies cannot return', () => {",
      "  for (const name of ['karma', 'socket.io', 'socket.io-adapter', 'socket.io-parser', 'engine.io', 'engine.io-parser']) {",
      "    assert.deepEqual(copies(name), [], name);",
      "  }",
      "});",
      "",
      "test('all ws copies retain the patched version and npm integrity', () => {",
      "  assert.equal(manifest.overrides.ws, '8.21.0');",
      "  assert.ok(copies('ws').length > 0);",
      "  for (const [p, entry] of copies('ws')) {",
      "    assert.equal(entry.version, '8.21.0', p);",
      "    assert.match(entry.integrity || '', /^sha512-/, p);",
      "    assert.equal(entry.resolved, 'https://registry.npmjs.org/ws/-/ws-8.21.0.tgz', p);",
      "    assert.equal(entry.dev, true, p);",
      "  }",
      "  const req = createRequire(require.resolve('@vitest/browser'));",
      "  const ws = req('ws');",
      "  assert.equal(typeof ws.WebSocketServer, 'function');",
      "});",
      "",
      "test('Electron and Ledger security pins remain unchanged', () => {",
      "  assert.match(manifest.devDependencies.electron, /^45\\.[0-9]+\\.[0-9]+$/);",
      "  assert.equal(manifest.devDependencies.electron, pk['node_modules/electron'].version);",
      "  assert.equal(pk['node_modules/@ledgerhq/hw-transport-node-hid']?.version, '6.27.5');",
      "  assert.equal(pk['node_modules/tar-fs']?.version, '2.1.4');",
      "  assert.equal(pk['node_modules/lodash']?.version, '4.18.1');",
      "});",
      ""
    ].join('\n');
  });

  edit('scripts/test-dev-tool-security.test.cjs', s => {
    s = once(s, "  assert.equal(resolve('node_modules/karma','tmp')?.entry.version,'0.2.7');\n", '');
    s = once(s, "  assert.equal(pk['node_modules/karma']?.version,'6.4.4');", "  assert.equal(pk['node_modules/karma'], undefined);");
    s = once(s, "Karma body-parser and ts-node diff resolve patched development-only copies", "ts-node diff resolves patched development-only copies");
    s = once(s, "    ['body-parser','1.20.9','node_modules/karma'],\n", '');
    s = removeTest(s, 'follow-redirects is patched in Karma HTTP proxy tooling', [
      "test('retired HTTP proxy and body-parser dependencies cannot return',()=>{",
      "  for (const name of ['http-proxy','follow-redirects','body-parser']) {",
      "    assert.ok(!Object.keys(pk).some(key=>key.endsWith('/'+name)), name);",
      "  }",
      "});"
    ].join('\n'));
    s = once(s, "  assert.ok(copies.length>=6,'expected legacy and modern minimatch consumers');", "  assert.ok(copies.length>0,'minimatch consumers must remain covered');");
    s = once(s, "  assert.equal(resolve('node_modules/karma','minimatch')?.entry.version,'3.1.5');\n", '');
    s = once(s, "['node_modules/karma','node_modules/@electron/asar','node_modules/rimraf','node_modules/istanbul-lib-source-maps/node_modules/rimraf']", "['node_modules/@electron/asar']");
    s = once(s, "legacy glob adapter and both rimraf versions use patched matching", "legacy glob adapter uses patched matching");
    const start = s.indexOf("    for(const module of ['rimraf','istanbul-lib-source-maps/node_modules/rimraf']){");
    const end = s.indexOf('\n    }',start);
    assert.ok(start >= 0 && end > start);
    s = s.slice(0,start) + s.slice(end+6);
    s = once(s, 'legacy Glob provides real statCache entries for Karma absolute and relative patterns', 'legacy Glob provides real statCache entries for absolute and relative patterns');
    s = once(s, "'nault-karma-stat-'", "'nault-glob-stat-'");
    s = removeTest(s, 'Karma FileList loads, preprocesses and tracks real matched files', [
      "test('retired Karma, Jasmine, and Istanbul rimraf consumers remain absent',()=>{",
      "  for (const name of ['karma','jasmine-core','rimraf','istanbul-lib-source-maps']) {",
      "    assert.ok(!Object.keys(pk).some(key=>key.endsWith('/'+name)), name);",
      "  }",
      "});"
    ].join('\n'));
    return s;
  });

  const paths = execFileSync('git',['ls-files','-z','.github/workflows'],{encoding:'utf8'}).split('\0').filter(Boolean);
  for (const file of paths) {
    if (file.includes('angular22-vitest-experiment') || file.includes('angular21')) continue;
    const before = fs.readFileSync(file,'utf8');
    if (!before.includes('ChromeHeadless')) continue;
    let after = before.replaceAll('ChromeHeadlessCI','chromiumHeadless').replaceAll('ChromeHeadless','chromiumHeadless');
    if (after.includes('npm ci') && !after.includes('playwright install')) {
      const lines = after.split('\n');
      const i = lines.findIndex(line => line.includes('run: npm ci'));
      if (i >= 0) {
        const indent = lines[i].slice(0,lines[i].indexOf('run:'));
        lines.splice(i+1,0,'','      - name: Install Chromium for Vitest',indent+'run: npx --no-install playwright install --with-deps chromium');
        after = lines.join('\n');
      } else {
        const i = lines.findIndex(line => line.trim().startsWith('npm ci'));
        assert.ok(i >= 0, 'Review install step in ' + file);
        const indent = lines[i].slice(0,lines[i].indexOf('npm ci'));
        lines.splice(i+1,0,indent+'npx --no-install playwright install --with-deps chromium');
        after = lines.join('\n');
      }
    }
    fs.writeFileSync(file,after);
  }

  edit('DEVELOPMENT.md', s => {
    s = s.replaceAll('Jasmine/Karma', 'Vitest / Chromium');
    s = s.replaceAll('--browsers=ChromeHeadless','--browsers=chromiumHeadless');
    s = once(s,
      'Set \x60CHROME_BIN\x60 to the Chrome/Chromium executable if it is not automatically detected. CI uses the dedicated \x60ChromeHeadlessCI\x60 launcher; its no-sandbox flags are for the hosted test runner, not for the Electron wallet.',
      'Install the Playwright Chromium browser once with \x60npx --no-install playwright install chromium\x60 (on Linux CI, add \x60--with-deps\x60). Vitest runs the Angular suite in a real Chromium browser. Keep the existing Node.js regression scripts and separate Playwright E2E tests.');
    return s;
  });
} else if (process.argv[2] === 'verify') {
  const prior = head('package.json');
  const p = read('package.json');
  assert.deepEqual(p.dependencies,prior.dependencies);
  assert.deepEqual(p.scripts,prior.scripts);
  const expectedOverrides = {...prior.overrides};
  for (const name of obsoleteOverrides) delete expectedOverrides[name];
  assert.deepEqual(p.overrides,expectedOverrides);
  const lock = read('package-lock.json');
  const old = head('package-lock.json');
  assert.equal(lock.lockfileVersion,2);
  assertRemoved(lock);
  for (const [name, entry] of Object.entries(old.packages)) {
    if (!name || entry.dev) continue;
    assert.equal(lock.packages[name]?.version,entry.version,'Production version/path changed: '+name);
    assert.equal(lock.packages[name]?.integrity,entry.integrity,'Production integrity changed: '+name);
  }
  for (const [name, entry] of Object.entries(lock.packages)) {
    if (!name || entry.dev) continue;
    assert.equal(old.packages[name]?.version,entry.version,'Unexpected production dependency: '+name);
  }
  const removed = Object.keys(old.packages).filter(name=>!lock.packages[name]);
  const added = Object.keys(lock.packages).filter(name=>!old.packages[name]);
  write('vitest-cleanup/dependency-report.json',{before:Object.keys(old.packages).length-1,after:Object.keys(lock.packages).length-1,removed,added});
  console.log('Dependency graph verified; retired consumers absent:',removed.length,'old package paths removed,',added.length,'new paths');
} else {
  throw Error('Expected manifest, configure, or verify');
}
