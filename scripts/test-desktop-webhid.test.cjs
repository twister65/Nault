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
  const ledger = {deviceId:'a', serialNumber:'test-serial-a', name:'Ledger', vendorId:0x2c97, productId:0x5000,
    collections:[{usagePage:0xffa0}]};
  const other = {...ledger, deviceId:'b', serialNumber:'test-serial-b', vendorId:0x1234};
  const results = [];
  const select = (list = [ledger, other], frame = contents.mainFrame) =>
    session.emit('select-hid-device', {preventDefault(){}}, {deviceList:list, frame}, id => results.push(id));
  // Electron's permission descriptor deliberately omits the physical deviceId.
  // Devices with a USB serial number do not expose a guid in this descriptor.
  const permissionDevice = ({deviceId, ...descriptor}) => descriptor;
  const allow = (device = permissionDevice(ledger), origin = 'file://', deviceType = 'hid') =>
    session.permission({deviceType, origin, device});
  return {contents, session, ledger, other, results, select, allow, permissionDevice, get dialog(){return dialog;},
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
  assert.equal(h.allow({...h.permissionDevice(h.ledger), serialNumber:'test-serial-b'}), false);
  assert.equal(h.allow({...h.permissionDevice(h.ledger), serialNumber:undefined, deviceId:'a'}), false);
  assert.equal(h.allow({...h.permissionDevice(h.ledger), productId:0x4000}), false);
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

test('Electron 45 persistent-capable Ledger permission excludes deviceId and guid', async () => {
  const h = setup();
  h.select();
  await h.choose(1);
  const descriptor = h.permissionDevice(h.ledger);
  assert.equal('deviceId' in descriptor, false);
  assert.equal('guid' in descriptor, false);
  assert.equal(h.allow(descriptor), true);
  h.session.emit('hid-device-revoked', {}, {device:descriptor, origin:'file://'});
  assert.equal(h.allow(descriptor), false);
});

test('serial-less device uses its interface guid, not the physical chooser ID', async () => {
  const h = setup();
  const ephemeral = {...h.ledger, serialNumber:undefined, guid:'test-interface-a'};
  h.select([ephemeral]);
  await h.choose(1);
  assert.equal(h.allow(h.permissionDevice(ephemeral)), true);
  assert.equal(h.allow({...h.permissionDevice(ephemeral), guid:'test-interface-b'}), false);
  assert.equal(h.allow({...h.permissionDevice(ephemeral), guid:undefined, deviceId:'a'}), false);
});

test('indistinguishable physical devices and missing identity are not offered', () => {
  const h = setup();
  h.select([h.ledger, {...h.ledger, deviceId:'b'}]);
  h.select([{...h.ledger, serialNumber:undefined, guid:undefined}]);
  assert.deepEqual(h.results, [undefined, undefined]);
  assert.equal(h.dialog, undefined);
  assert.equal(h.allow(), false);
});

test('a same-identity device plugged in during consent invalidates that choice', async () => {
  const h = setup();
  h.select();
  h.session.emit('hid-device-added', {}, {device:{...h.ledger, deviceId:'b'}, frame:h.contents.mainFrame});
  await h.choose(1);
  assert.deepEqual(h.results, [undefined]);
  assert.equal(h.allow(), false);
});
