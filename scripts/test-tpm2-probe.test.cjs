'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { probe, probeLinux, probeWindows } = require('./probe-tpm2.cjs');

const linux = (version, accessible = true, character = true) => ({
  readdirSync: () => ['tpm0', '../invalid'],
  readFileSync: path => {
    assert.equal(path, '/sys/class/tpm/tpm0/tpm_version_major');
    return version;
  },
  statSync: path => {
    assert.equal(path, '/dev/tpmrm0');
    return { isCharacterDevice: () => character };
  },
  accessSync: path => {
    assert.equal(path, '/dev/tpmrm0');
    if (!accessible) throw new Error('Permission denied');
  }
});
const windows = items => (exe, args, options) => {
  assert.equal(exe, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.ok(args.includes('-NonInteractive'));
  assert.ok(args.includes('-NoProfile'));
  assert.match(args.at(-1), /Get-CimInstance/);
  assert.equal(options.timeout, 10000);
  assert.equal(options.windowsHide, true);
  assert.equal(options.shell, undefined);
  return JSON.stringify(items);
};
const win = (spec, enabled = true, activated = true) => ({ spec, enabled, activated });
function check(value, status) {
  assert.equal(value.status, status);
  assert.equal(value.unlockImplemented, false);
  assert.equal(value.hardwareBindingVerified, false);
}
test('Linux TPM2 with accessible resource manager is only a candidate', () => {
  check(probeLinux(linux('2\n')), 'candidate');
});
test('Linux does not use a raw device, inaccessible resource manager or non-device file', () => {
  check(probeLinux(linux('2', false)), 'unavailable');
  check(probeLinux(linux('2', true, false)), 'unavailable');
});
test('Linux rejects TPM1 and handles unknown version or sysfs failure', () => {
  check(probeLinux(linux('1')), 'unavailable');
  check(probeLinux(linux('unexpected')), 'unknown');
  check(probeLinux({ readdirSync: () => [] }), 'unavailable');
  check(probeLinux({ readdirSync: () => { throw Object.assign(new Error(), {code: 'EACCES'}); } }), 'unknown');
});
test('Windows TPM2 enabled and activated is only a candidate', () => {
  check(probeWindows(windows([win('2.0, 0, 1.38')]), 'C:\\Windows'), 'candidate');
});
test('Windows refuses disabled, inactive, missing or old TPM', () => {
  for (const items of [[win('2.0', false)], [win('2.0', true, false)], [], [win('1.2')]]) {
    check(probeWindows(windows(items), 'C:\\Windows'), 'unavailable');
  }
});
test('Windows fails closed on malformed data, unexpected version or access failure', () => {
  for (const data of ['null', '[null]', '[{"spec":"2.0","enabled":"true","activated":true}]', 'bad JSON']) {
    check(probeWindows(() => data, 'C:\\Windows'), 'unknown');
  }
  check(probeWindows(windows([win('3.0')]), 'C:\\Windows'), 'unknown');
  check(probeWindows(() => { throw new Error('Access denied'); }, 'C:\\Windows'), 'unknown');
  check(probeWindows(() => { throw new Error('must not launch'); }, 'relative'), 'unknown');
});
test('other platforms are not probed', () => {
  check(probe('darwin'), 'unavailable');
});
