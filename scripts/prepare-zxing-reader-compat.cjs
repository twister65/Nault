'use strict';

// Temporary, version-pinned fix for ZXing 0.23.0 MultiFormatReader:
// NotFoundException, FormatException and ChecksumException inherit from
// Exception rather than ReaderException. Normal unsuccessful decode attempts
// must not generate warnings; genuinely unexpected exceptions must still log.
// https://github.com/zxing-js/library/blob/v0.23.0/src/core/MultiFormatReader.ts
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const variants = ['cjs', 'esm', 'es2015', 'esnext'];
const warning = "console.warn('MultiFormatReader: non-ReaderException from reader:', ex);";

function patchSource(source, variant) {
  assert.ok(variants.includes(variant), 'Unsupported ZXing module variant');
  const commonjs = variant === 'cjs';
  const readerImport = commonjs
    ? 'var ReaderException_1 = __importDefault(require("./ReaderException"));'
    : "import ReaderException from './ReaderException';";
  const imports = [readerImport, ...['FormatException', 'ChecksumException'].map(name =>
    commonjs ? 'var ' + name + '_1 = __importDefault(require("./' + name + '"));'
      : "import " + name + " from './" + name + "';")].join('\n');
  const reference = name => commonjs ? name + '_1.default' : name;
  const original = 'if (ex instanceof ' + reference('ReaderException') + ') {';
  const replacement = 'if (' + ['ReaderException', 'NotFoundException', 'FormatException', 'ChecksumException']
    .map(name => 'ex instanceof ' + reference(name)).join(' || ') + ') {';
  const count = value => source.split(value).length - 1;
  assert.equal(count(warning), 1, 'Unexpected ZXing warning path; review upstream');
  assert.equal(count(readerImport), 1, 'Unexpected ZXing imports; review upstream');
  if (count(original) === 0 && count(replacement) === 1 && count(imports) === 1) return source;
  assert.equal(count(original), 1, 'Unexpected ZXing exception guard; review upstream');
  assert.equal(count(replacement), 0, 'Ambiguous ZXing exception guard');
  assert.equal(count(imports), 0, 'Ambiguous ZXing exception imports');
  return source.replace(readerImport, imports).replace(original, replacement);
}

function prepareZxingReaderCompat(root = path.resolve(__dirname, '..')) {
  const packageRoot = path.join(root, 'node_modules', '@zxing', 'library');
  const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.version, '0.23.0', 'Review the patch before changing @zxing/library');
  // Angular consumes ESM; Node and tools consume CJS. Patch the four published
  // module variants only, not the global console or the scanner lifecycle.
  const writes = [];
  for (const variant of variants) {
    const file = path.join(packageRoot, variant, 'core', 'MultiFormatReader.js');
    const source = fs.readFileSync(file, 'utf8');
    const patched = patchSource(source, variant);
    if (patched !== source) writes.push([file, patched]);
  }
  for (const [file, contents] of writes) fs.writeFileSync(file, contents, 'utf8');
  console.log('Verified ZXing 0.23.0 expected decode-exception handling');
}

if (require.main === module) prepareZxingReaderCompat();
module.exports = { patchSource, prepareZxingReaderCompat, variants };
