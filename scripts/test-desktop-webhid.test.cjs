'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');
const {configureWalletPermissions} = require('../desktop-app/dist/lib/wallet-permissions.js');
const {desktopLabels} = require('../desktop-app/dist/lib/desktop-locale.js');

function setup(enabled = true) {
  const url = 'file:///wallet/dist/index.html';
  const contents = new EventEmitter();
  contents.getURL = () => url;
  contents.isDestroyed = () => false;
  contents.mainFrame = {url};
  const session = new EventEmitter();
  session.setDevicePermissionHandler = fn => { session.permission = fn; };
  session.setPermissionCheckHandler = fn => { session.check = fn; };
  session.setPermissionRequestHandler = fn => { session.request = fn; };
  contents.session = session;
  let dialog;
  let resolve;
  const exports = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../desktop-app/dist/lib/web-hid.js'), 'utf8'), {
    exports, setTimeout, clearTimeout, AbortController,
    require: name => name === 'electron' ? {dialog: {showMessageBox(_win, options) {
      dialog = options; return new Promise(r => { resolve = r; });
    }}} : {'desktopLabels':desktopLabels}
  });
  const window = {webContents: contents, isDestroyed: () => false};
  configureWalletPermissions(session, contents, u => u === url, enabled);
  exports.configureWebHid(window, enabled, u => u === url, () => 'fr');
  const ledger = {deviceId:'a', guid:'g-a', name:'Ledger', vendorId:0x2c97, productId:0x5000,
    collections:[{usagePage:0xffa0}]};
  const other = {...ledger, deviceId:'b', guid:'g-b', vendorId:0x1234};
  const results = [];
  const select = (list = [ledger, other], frame = contents.mainFrame) =>
    session.emit('select-hid-device', {preventDefault(){}}, {deviceList:list, frame}, id => results.push(id));
  const allow = (device = ledger, origin = 'file://', deviceType = 'hid') =>
    session.permission({deviceType, origin, device});
  return {contents, session, ledger, other, results, select, allow, get dialog(){return dialog;},
    choose: async response => {resolve({response}); await new Promise(r=>setImmediate(r));},
    check: (permission, details = {}, w = contents) => session.check(w, permission, 'file://',
      {requestingUrl:url, isMainFrame:true, mediaType:'video', ...details})};
}

test('macOS main frame only; no grant before explicit consent', async () => {
  const h = setup();
  assert.equal(h.check('hid'), true);
  assert.equal(h.check('hid', {isMainFrame:false}), false);
  assert.equal(h.check('hid', {requestingUrl:'https://example.invalid/'}), false);
  assert.equal(h.check('hid', {requestingUrl:undefined}), false);
  assert.equal(h.check('media'), true);
  assert.equal(h.check('usb'), false);
  assert.equal(h.check('display-capture'), false);
  assert.equal(h.allow(), false);
  h.select();
  assert.equal(h.dialog.buttons.length, 2);
  assert.equal(h.allow(), false);
  await h.choose(1);
  assert.deepEqual(h.results, ['a']);
  assert.equal(h.allow(), true);
  assert.equal(h.allow(h.other), false);
  assert.equal(h.allow({...h.ledger, collections:[{usagePage:1}]}), false);
  assert.equal(h.allow({...h.ledger, deviceId:'b', guid:'g-b'}), false);
  assert.equal(h.allow(h.ledger, 'https://example.invalid'), false);
  assert.equal(h.allow(h.ledger, 'file://', 'usb'), false);
  h.contents.emit('did-start-navigation', {}, 'file:///other', false, true);
  assert.equal(h.allow(), false);
});

test('wrong frame, platform, non-Ledger and non-APDU interfaces fail closed', () => {
  const h = setup();
  h.select([h.ledger], {url:h.contents.getURL()});
  h.select([h.other]);
  h.select([{...h.ledger, collections:[{usagePage:1}]}]);
  assert.deepEqual(h.results, [undefined, undefined, undefined]);
  assert.equal(h.dialog, undefined);
  const win = setup(false);
  assert.equal(win.check('hid'), false);
  win.select();
  assert.deepEqual(win.results,[undefined]);
  assert.equal(win.allow(), false);
});

test('cancel, removal and navigation during chooser never grant a device', async () => {
  const h = setup();
  h.select();
  await h.choose(0);
  assert.equal(h.allow(), false);
  h.select();
  h.session.emit('hid-device-removed', {}, {device:h.ledger,frame:h.contents.mainFrame});
  await h.choose(1);
  assert.equal(h.allow(), false);
  h.select();
  h.contents.emit('did-start-navigation', {}, 'file:///other', false, true);
  await h.choose(1);
  assert.deepEqual(h.results, [undefined,undefined,undefined]);
  assert.equal(h.allow(), false);
});
