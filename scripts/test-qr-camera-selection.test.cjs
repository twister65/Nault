'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { selectQrCamera } = require('../src/app/services/qr-camera-selection.ts');

const camera = id => ({ deviceId: id, label: id, kind: 'videoinput' });
function scannerWith(device) {
  let active = device;
  const writes = [];
  return { writes, get device() { return active; }, set device(next) { writes.push(next); active = next; } };
}

test('reselecting the active camera by ID does not write to ZXing', () => {
  const active = camera('camera-1');
  const scanner = scannerWith(active);
  assert.equal(selectQrCamera(scanner, [camera('camera-1')], 'camera-1'), active);
  assert.deepEqual(scanner.writes, []);
});

test('changing to another camera writes exactly once; stale IDs leave it running', () => {
  const other = camera('camera-2');
  const scanner = scannerWith(camera('camera-1'));
  assert.equal(selectQrCamera(scanner, [other], other.deviceId), other);
  assert.equal(selectQrCamera(scanner, [other], 'missing'), other);
  assert.equal(selectQrCamera(scanner, [other], other.deviceId), other);
  assert.deepEqual(scanner.writes, [other]);
});

test('explicitly selecting no device stops the current selection once and allows restarting', () => {
  const active = camera('camera-1');
  const scanner = scannerWith(active);
  assert.equal(selectQrCamera(scanner, [active], ''), null);
  assert.equal(selectQrCamera(scanner, [active], ''), null);
  assert.equal(selectQrCamera(scanner, [active], active.deviceId), active);
  assert.deepEqual(scanner.writes, [undefined, active]);
});

test('both scanner variants receive the automatic camera without a two-way input binding', () => {
  const root = path.join(__dirname, '..');
  const markup = fs.readFileSync(path.join(root, 'src/app/components/qr-scan/qr-scan.component.html'), 'utf8');
  assert.match(markup, /\(deviceChange\)="onScannerDeviceChange\(\$event\)"/);
  assert.match(markup, /\(autostarted\)="onScannerReady\(\)"/);
  assert.doesNotMatch(markup, /\[\(device\)\]|\[device\]/);
  for (const name of ['qr-scan', 'qr-modal']) {
    const source = fs.readFileSync(path.join(root, 'src/app/components', name, name + '.component.ts'), 'utf8');
    assert.match(source, /onScannerDeviceChange\([^)]*\): void \{\s*\/\/[^\n]*\n\s*if \(!this\.stopped\) this\.currentDevice = device \?\? null;/);
    assert.match(source, /this\.currentDevice = selectQrCamera\(this\.scanner, this\.availableDevices, selected\);/);
  }
});
