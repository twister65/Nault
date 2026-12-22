'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../package.json');
const lock = require('../package-lock.json');

const approvals = manifest.allowScripts;
const scripted = Object.entries(lock.packages)
  .filter(([path, entry]) => path && entry.hasInstallScript)
  .map(([path, entry]) => ({
    name: entry.name || path.split('node_modules/').pop(),
    version: entry.version,
    resolved: entry.resolved,
    integrity: entry.integrity,
  }));

test('npm install-script grants are restricted to reviewed, locked registry versions', () => {
  assert.ok(approvals && typeof approvals === 'object' && !Array.isArray(approvals));
  for (const [spec, decision] of Object.entries(approvals)) {
    assert.equal(typeof decision, 'boolean', spec);
    if (!decision) continue;
    // npm 12 accepts exact versions or exact-version disjunctions. No open
    // ranges, tags, name-only grants, Git dependencies or arbitrary URLs.
    const match = /^((?:@[^/]+\/)?[^@/]+)@(\d+\.\d+\.\d+(?:\s*\|\|\s*\d+\.\d+\.\d+)*)$/.exec(spec);
    assert.ok(match, 'Unpinned install-script approval: ' + spec);
    const [, name, versions] = match;
    for (const version of versions.split(/\s*\|\|\s*/)) {
      const entries = scripted.filter(entry => entry.name === name && entry.version === version);
      assert.ok(entries.length, 'Stale or unknown install-script approval: ' + name + '@' + version);
      for (const entry of entries) {
        assert.equal(entry.resolved, 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').pop() + '-' + version + '.tgz');
        assert.match(entry.integrity || '', /^sha512-/);
      }
    }
  }
});

test('each locked dependency install script has an explicit approval or denial', () => {
  for (const { name, version } of scripted) {
    const pinned = Object.entries(approvals).some(([spec, decision]) =>
      decision === true && spec.startsWith(name + '@') &&
      spec.slice(name.length + 1).split(/\s*\|\|\s*/).includes(version));
    assert.ok(pinned || approvals[name] === false, 'Review install scripts for ' + name + '@' + version);
  }
  assert.equal(approvals['core-js'], false, 'The core-js funding message is not needed for a build');
});
