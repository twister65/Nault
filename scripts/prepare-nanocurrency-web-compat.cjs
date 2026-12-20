'use strict';

// Temporary, version-pinned compatibility patch for nanocurrency-web 2.0.0.
// Upstream: lib/util/secure-random.ts. Keep Web Crypto and the existing
// fail-closed behaviour; replace only the Node crypto loader, not the RNG.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const original = /\beval\s*\(\s*(['"\x60])require\1\s*\)\s*\(\s*(['"\x60])crypto\2\s*\)/g;
const replacement = 'process.getBuiltinModule("node:crypto")';

function patchSource(source) {
  const originals = [...source.matchAll(original)];
  const replacements = source.split(replacement).length - 1;
  if (originals.length === 0 && replacements === 1) return source;
  assert.equal(originals.length, 1, 'Unexpected nanocurrency-web crypto loader; review upstream');
  assert.equal(replacements, 0, 'Ambiguous nanocurrency-web crypto loader');
  return source.replace(original, replacement);
}

function main() {
  const root = path.resolve(__dirname, '..');
  const packageRoot = path.join(root, 'node_modules', 'nanocurrency-web');
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.version, '2.0.0', 'Review the patch before changing nanocurrency-web');
  const target = path.join(packageRoot, 'dist', 'index.js');
  assert.equal(require.resolve('nanocurrency-web', { paths: [root] }), target);
  const source = fs.readFileSync(target, 'utf8');
  assert.ok(source.includes('Secure random bytes are not available in this environment'),
    'Unexpected nanocurrency-web secure-random implementation');
  const patched = patchSource(source);
  if (patched !== source) fs.writeFileSync(target, patched, 'utf8');
  console.log('Verified nanocurrency-web 2.0.0 crypto loader without eval');
}

if (require.main === module) main();
module.exports = { patchSource };
