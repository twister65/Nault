'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { configureWalletPermissions } = require('../desktop-app/dist/lib/wallet-permissions.js');

function setup() {
  let check, request;
  const url = 'file:///wallet/dist/index.html#/qr-scan';
  const trusted = { getURL: () => url };
  const other = { getURL: () => url };
  const session = {
    setPermissionCheckHandler: handler => { check = handler; },
    setPermissionRequestHandler: handler => { request = handler; },
  };
  configureWalletPermissions(session, trusted, candidate => candidate === url);
  const details = { isMainFrame: true, requestingUrl: url, mediaType: 'video', mediaTypes: ['video'] };
  return {
    check: (permission, overrides = {}, contents = trusted) => check(contents, permission, 'file://', { ...details, ...overrides }),
    request: (permission, overrides = {}, contents = trusted) => {
      let calls = 0, allowed;
      request(contents, permission, value => { ++calls; allowed = value; }, { ...details, ...overrides });
      assert.equal(calls, 1);
      return allowed;
    },
    other,
  };
}

test('only video from the trusted local main frame receives camera permission', () => {
  const { check, request, other } = setup();
  assert.equal(check('media'), true);
  assert.equal(request('media'), true);
  for (const overrides of [
    { isMainFrame: false }, { requestingUrl: 'https://example.invalid/' }, { requestingUrl: undefined },
  ]) {
    assert.equal(check('media', overrides), false);
    assert.equal(request('media', overrides), false);
  }
  for (const contents of [other, null, { getURL: () => 'https://example.invalid/' }]) {
    assert.equal(check('media', {}, contents), false);
    assert.equal(request('media', {}, contents), false);
  }
});

test('microphone, mixed media, unknown requests, screen sharing and hardware permissions remain denied', () => {
  const { check, request } = setup();
  for (const mediaType of ['audio', 'unknown', undefined]) assert.equal(check('media', { mediaType }), false);
  for (const mediaTypes of [['audio'], ['video', 'audio'], [], undefined]) assert.equal(request('media', { mediaTypes }), false);
  for (const permission of ['display-capture', 'hid', 'usb', 'serial', 'geolocation', 'notifications']) {
    assert.equal(check(permission), false);
    assert.equal(request(permission), false);
  }
  for (const permission of ['clipboard-read', 'clipboard-sanitized-write']) {
    assert.equal(check(permission), true);
    assert.equal(request(permission), true);
  }
});
