'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MultiFormatReader, BarcodeFormat, DecodeHintType, ReaderException,
  NotFoundException, FormatException, ChecksumException,
  BinaryBitmap, HybridBinarizer, RGBLuminanceSource, QRCodeWriter,
} = require('@zxing/library');
const { patchSource, variants } = require('./prepare-zxing-reader-compat.cjs');

const expected = [ReaderException, NotFoundException, FormatException, ChecksumException];
const formats = [BarcodeFormat.CODE_128, BarcodeFormat.DATA_MATRIX, BarcodeFormat.EAN_13, BarcodeFormat.QR_CODE];

function reader() {
  const decoder = new MultiFormatReader();
  decoder.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS, formats]]));
  return decoder;
}

function bitmap(pixels, width, height) {
  return new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, width, height)));
}

test('published ZXing module variants are patched, idempotent and reject upstream drift', () => {
  const root = path.dirname(require.resolve('@zxing/library/package.json'));
  for (const variant of variants) {
    const source = fs.readFileSync(path.join(root, variant, 'core', 'MultiFormatReader.js'), 'utf8');
    assert.equal(patchSource(source, variant), source);
    assert.throws(() => patchSource(source.replace('console.warn(', 'console.error('), variant), /Unexpected/);
  }
});

test('expected decoding failures stay silent and decoding proceeds to the next reader', t => {
  const warn = t.mock.method(console, 'warn');
  const decoder = reader();
  const result = {};
  // Test the actual published MultiFormatReader with controlled reader outcomes.
  decoder.readers = [...expected.map(ErrorType => ({ decode() { throw new ErrorType(); } })),
    { decode() { return result; } }];
  assert.equal(decoder.decodeWithState(null), result);
  assert.equal(warn.mock.callCount(), 0);
});

test('unexpected exceptions retain the original warning and the reader still tries alternatives', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const decoder = reader();
  const failure = new TypeError('unexpected decoder failure');
  const result = {};
  decoder.readers = [{ decode() { throw failure; } }, { decode() { return result; } }];
  assert.equal(decoder.decodeWithState(null), result);
  assert.deepEqual(warn.mock.calls.map(call => call.arguments), [
    ['MultiFormatReader: non-ReaderException from reader:', failure]
  ]);
});

test('a blank frame is not an error and a genuine QR still decodes', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const size = 240;
  assert.throws(() => reader().decodeWithState(bitmap(new Uint8ClampedArray(size * size).fill(255), size, size)), NotFoundException);
  assert.equal(warn.mock.callCount(), 0);

  const text = 'Nault QR regression';
  const matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, new Map());
  const pixels = new Uint8ClampedArray(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) pixels[y * size + x] = matrix.get(x, y) ? 0 : 255;
  }
  assert.equal(reader().decodeWithState(bitmap(pixels, size, size)).getText(), text);
  assert.equal(warn.mock.callCount(), 0);
});
