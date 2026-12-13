'use strict';
// Patch only exact, pinned legacy consumer entry points after npm ci.
// Never edit glob itself or use a global require hook. Fail closed on drift.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const adapter = path.join(__dirname, 'glob-legacy-compat.cjs');
const modules = path.join(root, 'node_modules');
assert.equal(require(path.join(modules, 'glob/package.json')).version, '14.0.9');
const changes = [
  ['karma', '6.4.4', 'lib/file-list.js', "require('glob')"],
  ['karma', '6.4.4', 'lib/completion.js', "require('glob')"],
  ['@electron/asar', '3.4.1', 'lib/crawlfs.js', 'require("glob")'],
  ['rimraf', '3.0.2', 'rimraf.js', 'require("glob")'],
  ['istanbul-lib-source-maps/node_modules/rimraf', '2.7.1', 'rimraf.js', 'require("glob")']
];
const writes = [];
for (const [module, version, relative, original] of changes) {
  const directory = path.join(modules, module);
  assert.equal(require(path.join(directory, 'package.json')).version, version, module);
  const target = path.join(directory, relative);
  const source = fs.readFileSync(target, 'utf8');
  const targetAdapter = path.relative(path.dirname(target), adapter).split(path.sep).join('/');
  const replacement = 'require(' + JSON.stringify(targetAdapter) + ')';
  const originalCount = source.split(original).length - 1;
  const replacementCount = source.split(replacement).length - 1;
  if (replacementCount === 1 && originalCount === 0) continue;
  assert.equal(originalCount, 1, 'Unexpected glob import in ' + module + '/' + relative);
  assert.equal(replacementCount, 0, 'Ambiguous glob import in ' + module + '/' + relative);
  writes.push([target, source.replace(original, replacement)]);
}
for (const [file, content] of writes) fs.writeFileSync(file, content);
console.log('Verified glob 14 compatibility in all five legacy consumer files');
