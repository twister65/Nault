'use strict';
// Hardware-free integration tests for the actual main-process controller and
// renderer service. Compile Electron first; renderer TS is transpiled in memory.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
let passed = 0;
const flush = () => new Promise(resolve => setImmediate(resolve));
function load(code, deps, extra = {}) {
  const exports = {};
  vm.runInNewContext(code, { exports, console, setTimeout, clearTimeout, AbortController,
    require: name => { if (!(name in deps)) throw new Error(`Unexpected dependency: ${name}`); return deps[name]; }, ...extra });
  return exports;
}
function mainHarness() {
  const contents = new EventEmitter();
  contents.getURL = () => contents.url;
  contents.url = 'file:///wallet/index.html';
  contents.isDestroyed = () => false;
  contents.mainFrame = { url: contents.url };
  contents.session = { setBluetoothPairingHandler(handler) { this.pair = handler; } };
  const window = { webContents: contents, isDestroyed: () => false };
  const dialogs = [];
  const timers = new Map(); let next = 0;
  const code = fs.readFileSync(path.join(root, 'desktop-app/dist/lib/web-bluetooth.js'), 'utf8');
  const { configureWebBluetooth } = load(code, { './desktop-locale': require(path.join(root, 'desktop-app/dist/lib/desktop-locale.js')), electron: { app: { getLocale: () => 'en-US' }, dialog: {
    showMessageBox(_window, options) { return new Promise(resolve => dialogs.push({ options, resolve })); }
  } }, 'electron-log': { info() {}, warn() {} } }, {
    setTimeout(fn, delay) { timers.set(++next, { fn, delay }); return next; },
    clearTimeout(id) { timers.delete(id); }
  });
  const { cancelAll: cancel, takeUserCancellation } = configureWebBluetooth(window, candidate => candidate === 'file:///wallet/index.html');
  const results = [];
  const devices = [{ deviceId: 'ledger-a', deviceName: 'Nano X A' }, { deviceId: 'ledger-b', deviceName: 'Nano X B' }];
  const select = (list = devices) => contents.emit('select-bluetooth-device', { preventDefault() {} }, list, id => results.push(id));
  return { contents, dialogs, timers, cancel, results, devices, select, takeUserCancellation };
}
async function check(name, fn) { await fn(); console.log('PASS:', name); passed++; }
async function main() {
  await check('explicit device choice; list updates preserve button identity', async () => {
    const h = mainHarness(); h.select(); assert.equal(h.results.length, 0);
    h.select([...h.devices].reverse()); h.dialogs[0].resolve({ response: 2 }); await flush();
    assert.equal(h.results[0], 'ledger-a'); h.cancel();
  });
  await check('cancel selection', async () => {
    const h = mainHarness(); h.select(); h.dialogs[0].resolve({ response: 0 }); await flush();
    assert.deepEqual(h.results, ['']);
    assert.equal(typeof h.takeUserCancellation(), 'number');
    assert.equal(h.takeUserCancellation(), null, 'user cancellation is one-shot');
    h.cancel();
  });
  await check('no native chooser event or navigation does not imply user cancellation', async () => {
    const h = mainHarness();
    assert.equal(h.takeUserCancellation(), null);
    h.select(); h.dialogs[0].resolve({ response: 0 }); await flush();
    h.contents.emit('did-start-navigation', {}, 'file:///other', false, true);
    assert.equal(h.takeUserCancellation(), null);
    h.cancel();
  });
  await check('scan timeout rejects late dialog selection', async () => {
    const h = mainHarness(); h.select(); [...h.timers.values()].find(t => t.delay === 60000).fn();
    h.dialogs[0].resolve({ response: 2 }); await flush(); assert.deepEqual(h.results, ['']);
    assert.equal(h.takeUserCancellation(), null); h.cancel();
  });
  await check('untrusted page cannot select a device', async () => {
    const h = mainHarness(); h.contents.url = 'https://example.com'; h.select();
    assert.deepEqual(h.results, ['']); assert.equal(h.dialogs.length, 0); h.cancel();
  });
  await check('navigation cancels pending selection and consent', async () => {
    const h = mainHarness(); h.select(); h.contents.emit('did-start-navigation', {}, 'file:///other', false, true);
    assert.deepEqual(h.results, ['']); assert(h.dialogs[0].options.signal.aborted); h.cancel();
  });
  await check('pairing requires selected device and trusted main frame', async () => {
    const h = mainHarness(); let response;
    h.contents.session.pair({ deviceId: 'ledger-a', frame: h.contents.mainFrame, pairingKind: 'confirm' }, r => response = r);
    assert.equal(response.confirmed, false);
    h.select(); h.dialogs[0].resolve({ response: 2 }); await flush();
    h.contents.session.pair({ deviceId: 'ledger-a', frame: {}, pairingKind: 'confirmPin', pin: '123456' }, r => response = r);
    assert.equal(response.confirmed, false); h.cancel();
  });
  await check('pairing code requires explicit confirmation; cancellation fails closed', async () => {
    const h = mainHarness(); h.select(); h.dialogs[0].resolve({ response: 2 }); await flush();
    let response;
    const details = { deviceId: 'ledger-a', frame: h.contents.mainFrame, pairingKind: 'confirmPin', pin: '123456' };
    h.contents.session.pair(details, r => response = r);
    assert(h.dialogs[1].options.message.includes('123456')); assert.equal(response, undefined);
    h.dialogs[1].resolve({ response: 1 }); await flush(); assert.equal(response.confirmed, true);
    h.contents.session.pair(details, r => response = r);
    h.dialogs[2].resolve({ response: 0 }); await flush(); assert.equal(response.confirmed, false); h.cancel();
  });
  await check('unsupported PIN entry is rejected', async () => {
    const h = mainHarness(); h.select(); h.dialogs[0].resolve({ response: 2 }); await flush();
    let response; h.contents.session.pair({ deviceId: 'ledger-a', frame: h.contents.mainFrame, pairingKind: 'providePin' }, r => response = r);
    assert.equal(response.confirmed, false); h.cancel();
  });

  await check('pairing timeout rejects a late confirmation', async () => {
    const h = mainHarness(); h.select(); h.dialogs[0].resolve({ response: 2 }); await flush();
    const responses = [];
    h.contents.session.pair({ deviceId: 'ledger-a', frame: h.contents.mainFrame, pairingKind: 'confirmPin', pin: '123456' }, r => responses.push(r.confirmed));
    [...h.timers.values()].find(t => t.delay === 60000).fn();
    h.dialogs[1].resolve({ response: 1 }); await flush();
    assert.deepEqual(responses, [false]); h.cancel();
  });
  await check('native HID model classification accepts only known Ledger hardware', async () => {
    const { identifyNativeLedgerUsbModel, selectLedgerHidDescriptor } = require(path.join(root, 'desktop-app/dist/lib/ledger-usb-model.js'));
    const linux = selectLedgerHidDescriptor([
      { vendorId: 0x1234, productId: 0x5011, interface: 0, path: 'other' },
      { vendorId: 0x2c97, productId: 0x5011, interface: 1, path: 'wrong-interface' },
      { vendorId: 0x2c97, productId: 0x5011, interface: 0, path: 'selected-ledger' }
    ], 'linux');
    assert.equal(linux.path, 'selected-ledger', 'select the Ledger HID interface actually opened');
    assert.equal(identifyNativeLedgerUsbModel({ deviceModel: null }, linux), 'nanoSPlus',
      'read Linux USB model even if node-hid getDeviceInfo supplies no product metadata');
    assert.equal(identifyNativeLedgerUsbModel({ deviceModel: { id: 'nanoX' } }, linux), 'nanoSPlus',
      'the selected HID descriptor must win over stale name-based model hints');
    const windows = selectLedgerHidDescriptor([
      { vendorId: 0x2c97, productId: 0x4011, usagePage: 0xffa0, path: 'selected-x' }
    ], 'win32');
    assert.equal(identifyNativeLedgerUsbModel(null, windows), 'nanoX');
    assert.equal(selectLedgerHidDescriptor([{ vendorId: 0x2c97, productId: 0x5011, interface: 1, path: 'not-hid' }], 'linux'), null);
    assert.equal(identifyNativeLedgerUsbModel(null, {vendorId: 0x1234, productId: 0x5011}), null);
    assert.equal(identifyNativeLedgerUsbModel({ deviceModel: { id: 'nanoSP' } }), 'nanoSPlus');
    assert.equal(identifyNativeLedgerUsbModel({ deviceModel: { id: 'nanoS' } }), 'nanoS');
    assert.equal(identifyNativeLedgerUsbModel({ deviceModel: { id: 'nanoX' } }), 'nanoX');
    assert.equal(identifyNativeLedgerUsbModel({
      device: { getDeviceInfo: () => ({ vendorId: 0x2c97, productId: 0x5011 }) }
    }), 'nanoSPlus');
    assert.equal(identifyNativeLedgerUsbModel({
      device: { getDeviceInfo: () => ({ vendorId: 0x2c97, productId: 0x4011 }) }
    }), 'nanoX');
    assert.equal(identifyNativeLedgerUsbModel({
      device: { getDeviceInfo: () => ({ vendorId: 0x2c97, productId: 0x1011 }) }
    }), 'nanoS');
    assert.equal(identifyNativeLedgerUsbModel({
      device: { getDeviceInfo: () => ({ vendorId: 0x1234, productId: 0x5011 }) }
    }), null, 'never classify a non-Ledger USB device');
    assert.equal(identifyNativeLedgerUsbModel({ deviceModel: { id: 'unknown' } }), null);
    assert.equal(identifyNativeLedgerUsbModel({ device: { getDeviceInfo: () => { throw Error('unavailable'); } } }), null);
  });

  await check('macOS native USB IPC is not registered, even if a stale renderer tries to use it', async () => {
    const handlers = {};
    let incoming = 0;
    const { initialize } = load(fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
      './ledger-hid-worker-transport': {}, 'hw-app-nano': {}, rxjs: require('rxjs'),
      electron: {ipcMain: {handle(channel, fn) {handlers[channel]=fn;},on(){++incoming;}}}
    });
    initialize(event => event.trusted === true, false);
    assert.deepEqual(Object.keys(handlers), ['ledger-release-usb']);
    assert.equal(incoming,0);
    assert.equal(handlers['ledger-release-usb']({trusted:true}),true);
    assert.throws(() => handlers['ledger-release-usb']({trusted:false}), /Untrusted/);
  });
  await check('native BLE IPC is rejected without importing Noble', async () => {
    const { LedgerService } = load(fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
      './ledger-hid-worker-transport': {}, 'hw-app-nano': {}, rxjs: require('rxjs'), electron: {}
    });
    await assert.rejects(new LedgerService().loadTransport(true), /Native Bluetooth is disabled/);
  });

  await check('USB reconnect ignores the intentional disconnect event until native HID is ready', async () => {
    const callbacks = {};
    const handles = {};
    let opens = 0;
    let closes = 0;
    class FakeNano {
      async getAddress() { return { address: 'nano_mock' }; }
    }
    const compiled = fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8');
    const { initialize, LedgerService: NativeLedgerService } = load(compiled, {
      './ledger-hid-worker-transport': { async open() {
        opens++;
        return { usbModel: 'nanoSPlus', async close() { closes++; } };
      } },
      'hw-app-nano': FakeNano,
      rxjs: require('rxjs'),
      electron: { ipcMain: {
        on(channel, fn) { callbacks[channel] = fn; },
        handle(channel, fn) { handles[channel] = fn; }
      } }
    });
    // Avoid a background poller when exercising just the IPC handshake.
    NativeLedgerService.prototype.pollLedgerStatus = () => {};
    initialize(event => event.trusted === true);
    const messages = [];
    const event = { trusted: true, sender: { send(_channel, msg) { messages.push(msg); } } };
    callbacks.ledger(event, { event: 'disconnect' });
    assert.deepEqual(messages.filter(m => m.event === 'ledger-status'), [],
      'an intentional transport switch must not report a failed USB status');
    callbacks.ledger(event, { event: 'get-ledger-status', data: { bluetooth: false } });
    for (let i = 0; i < 5; i++) await flush();
    assert.equal(opens, 1);
    assert.deepEqual(messages.filter(m => m.event === 'ledger-status').map(m => m.data.status), ['ready']);
    assert.deepEqual(messages.filter(m => m.event === 'ledger-status').map(m => m.data.deviceModel), ['nanoSPlus'],
      'a ready native HID session must forward the USB model through trusted IPC');
    await assert.rejects(handles['ledger-release-usb']({ sender: event.sender, trusted: false }),
      /Untrusted Ledger IPC sender/);
    assert.equal(closes, 0, 'untrusted frames must not touch the HID handle');
    await handles['ledger-release-usb']({ sender: event.sender, trusted: true });
    assert.equal(closes, 1, 'USB HID must finish closing before acknowledgement');
  });

  await check('native USB polls keep READY stable and still report real failures', async () => {
    const { LedgerService: NativeLedgerService } = load(
      fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
        './ledger-hid-worker-transport': {}, 'hw-app-nano': {},
        rxjs: require('rxjs'), electron: {}
      }
    );
    const native = new NativeLedgerService();
    const events = [];
    native.ledger.status = 'ready';
    native.pollingLedger = true;
    native.ledgerStatus$.subscribe(event => events.push(event));
    let polls = 0;
    native.getLedgerAccount = async () => { polls++; return { address: 'nano_mock' }; };
    await native.checkLedgerStatus();
    await native.checkLedgerStatus();
    assert.equal(polls, 2, 'hardware readiness is still checked periodically');
    assert.deepEqual(events, [], 'repeated READY must not reach the renderer');
    assert.equal(native.ledger.status, 'ready');

    native.getLedgerAccount = async () => {
      throw Object.assign(new Error('Ledger locked'), { statusCode: 0x6982 });
    };
    await native.checkLedgerStatus();
    assert.deepEqual(events.map(event => event.status), ['locked'],
      'a locked device must still notify the renderer');
    assert.equal(native.pollingLedger, false);

    native.ledger.status = 'ready';
    native.pollingLedger = true;
    native.getLedgerAccount = async () => { throw new Error('HID disconnected'); };
    await native.checkLedgerStatus();
    assert.deepEqual(events.map(event => event.status), ['locked', 'not-connected'],
      'a real USB disconnection must still notify the renderer');
    assert.equal(native.pollingLedger, false);
  });

  await check('renderer reservation pauses native polling across cache and signing', async () => {
    const { LedgerService: NativeLedgerService } = load(
      fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
        './ledger-hid-worker-transport': {}, 'hw-app-nano': {},
        rxjs: require('rxjs'), electron: {}
      }
    );
    const native = new NativeLedgerService();
    native.ledger.status = 'ready';
    native.ledger.nano = {};
    native.pollingLedger = true;
    let releasePoll;
    let count = 0;
    native.getLedgerAccount = async () => {
      count++;
      await new Promise(resolve => { releasePoll = resolve; });
    };
    const polling = native.checkLedgerStatus();
    let reservationCompleted = false;
    const reserving = native.beginSigning().then(() => { reservationCompleted = true; });
    assert.equal(reservationCompleted, false, 'must wait for an in-flight native probe');
    assert.equal(count, 1);
    releasePoll();
    await polling;
    await reserving;
    assert.equal(reservationCompleted, true);
    await native.checkLedgerStatus();
    assert.equal(count, 1, 'new native probes must be suppressed during signing');
    await assert.rejects(native.beginSigning(), /already in progress/);
    native.endSigning();
    native.getLedgerAccount = async () => { count++; };
    await native.checkLedgerStatus();
    assert.equal(count, 2, 'probes resume after a completed or rejected signature');
  });

  await check('native USB signing extends only the HID confirmation timeout', async () => {
    const workerSource = fs.readFileSync(path.join(root, 'desktop-app/src/lib/ledger-hid-worker.ts'), 'utf8');
    assert.match(workerSource, /const boundedRead\s*=\s*!signingMode/,
      'human confirmation must have no arbitrary wall-clock deadline');
    assert.match(workerSource, /boundedRead && Date\.now\(\) - started >= 30000/,
      'ordinary HID health reads must still time out after 30 seconds');
    assert.doesNotMatch(workerSource, /signingMode\s*\?\s*\d{4,}/,
      'do not restore a finite signing deadline');
    const { LedgerService: NativeLedgerService } = load(
      fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
        './ledger-hid-worker-transport': {}, 'hw-app-nano': {},
        rxjs: require('rxjs'), electron: {}
      }
    );
    const native = new NativeLedgerService();
    const modes = [];
    native.ledger.status = 'ready';
    native.ledger.nano = {};
    native.ledger.transport = { setSigningMode(enabled) { modes.push(enabled); } };
    await native.beginSigning();
    assert.deepEqual(modes, [true], 'the worker must enter signing mode before signing');
    await assert.rejects(native.beginSigning(), /already in progress/);
    native.endSigning();
    assert.deepEqual(modes, [true, false], 'the original timeout must be restored afterward');
  });

  await check('address verification uses the same exclusive desktop HID signing reservation', async () => {
    const code = fs.readFileSync(path.join(root, 'src/app/services/ledger.service.ts'), 'utf8');
    assert.match(code, /showOnScreen\)\s*\{[\s\S]*?withSigningSession\(\(\) => this\.getLedgerAccountDesktop\(accountIndex, true\)\)/,
      'on-screen USB addresses must hold the signing reservation across the entire confirmation');
    assert.match(code, /eventType === 'account-details' && showOnScreen/,
      'on-screen address IPC must not inherit the normal background read timeout');
  });

  await check('send confirmation cannot be dismissed while the Ledger signature is pending', async () => {
    const confirmTemplate = fs.readFileSync(path.join(root, 'src/app/components/send/send.component.html'), 'utf8');
    assert.match(confirmTemplate, /\(click\)="activePanel = 'send'"\s+\[disabled\]="confirmingTransaction"/,
      'UI cancel must not hide a live Ledger signing operation');
  });

  await check('USB rejection 0x6985 preserves session and a subsequent signature succeeds', async () => {
    const { LedgerService: NativeLedgerService, isLedgerUserRejection } = load(
      fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
        './ledger-hid-worker-transport': {}, 'hw-app-nano': {},
        rxjs: require('rxjs'), electron: {}
      }
    );
    assert.equal(isLedgerUserRejection({ statusCode: 0x6985, message: 'Conditions not satisfied' }), true);
    assert.equal(isLedgerUserRejection(new Error('Ledger device: Condition of use not satisfied (0x6985)')), true);
    assert.equal(isLedgerUserRejection(new Error('Ledger HID read timed out')), false);
    assert.equal(isLedgerUserRejection({ statusCode: 0x6982, message: 'Locked' }), false);

    const service = new NativeLedgerService();
    let closes = 0;
    const transport = { async close() { closes++; } };
    const events = [];
    const statuses = [];
    service.ledger = {
      transport, status: 'ready',
      nano: {
        signBlock: async () => {
          throw Object.assign(new Error('Ledger device: Condition of use not satisfied (denied by the user?) (0x6985)'), { statusCode: 0x6985 });
        },
        cacheBlock: async () => { throw new Error('Ledger device: Condition of use not satisfied (0x6985)'); }
      }
    };
    service.ledgerMessage$.subscribe(event => events.push(event));
    service.ledgerStatus$.subscribe(status => statuses.push(status));

    await service.signBlock(0, {});
    assert.equal(events.at(-1).event, 'sign-block');
    assert.equal(events.at(-1).data.error, true, 'the refused signature must still notify the renderer');
    assert.match(events.at(-1).data.errorMessage, /0x6985/);
    assert.strictEqual(service.ledger.transport, transport);
    assert.equal(service.ledger.status, 'ready');
    assert.equal(closes, 0);
    assert.equal(statuses.length, 0, 'refusal must not notify disconnect');

    await service.cacheBlock(0, {}, '');
    assert.equal(events.at(-1).event, 'cache-block');
    assert.equal(events.at(-1).data.error, true);
    assert.strictEqual(service.ledger.transport, transport);
    assert.equal(service.ledger.status, 'ready');
    assert.equal(closes, 0);

    service.ledger.nano.signBlock = async () => ({ signature: 'mock-signature' });
    await service.signBlock(0, {});
    assert.equal(events.at(-1).data.signature, 'mock-signature',
      'the next signature succeeds on the original USB session');
    assert.strictEqual(service.ledger.transport, transport);
    assert.equal(closes, 0);

    service.ledger.nano.signBlock = async () => { throw new Error('Ledger HID read timed out'); };
    await service.signBlock(0, {});
    assert.equal(events.at(-1).data.error, true);
    await service.usbClosing;
    assert.equal(closes, 1, 'a genuine HID failure still releases the transport');
    assert.equal(service.ledger.status, 'not-connected');
    assert.equal(statuses.at(-1).status, 'not-connected');
  });

  await check('BLE switch cancels a USB worker that is still opening', async () => {
    let finishOpen;
    let closes = 0;
    const pendingOpen = new Promise(resolve => { finishOpen = resolve; });
    const { LedgerService: NativeLedgerService } = load(
      fs.readFileSync(path.join(root, 'desktop-app/dist/lib/ledger.js'), 'utf8'), {
        './ledger-hid-worker-transport': { open: () => pendingOpen },
        'hw-app-nano': class {},
        rxjs: require('rxjs'), electron: {}
      }
    );
    const service = new NativeLedgerService();
    const opening = service.loadTransport(false);
    const rejected = assert.rejects(opening, /cancelled by Bluetooth switch/);
    const releasing = service.releaseUsbForBluetooth();
    let releaseCompleted = false;
    releasing.then(() => { releaseCompleted = true; });
    await flush();
    assert.equal(releaseCompleted, false, 'release must wait for a pending native USB open');
    let finishClose;
    const closing = new Promise(resolve => { finishClose = resolve; });
    finishOpen({ async close() { closes++; await closing; } });
    await flush();
    assert.equal(closes, 1);
    assert.equal(releaseCompleted, false, 'USB release must wait for worker close, not just open');
    finishClose();
    await rejected;
    await releasing;
    assert.equal(closes, 1);
    assert.equal(service.ledger.transport, null);
  });

  const controlCode = ts.transpileModule(fs.readFileSync(path.join(root, 'src/app/services/ledger-ble-control.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 }
  }).outputText;
  const control = load(controlCode, { 'rxjs-ledger/operators': require('rxjs-ledger/operators') });
  await check('real BLE exchange tolerates repeated MTU replies and returns the signature bytes', async () => {
    const RealBLE = require('@ledgerhq/hw-transport-web-ble').default;
    const frames = new (require('rxjs-ledger').Subject)();
    let disconnected = false;
    const transport = new RealBLE({ id: 'test', gatt: { disconnect() { disconnected = true; } } }, {}, frames, {});
    transport.mtuSize = 153;
    control.handleLedgerBleControl(transport);
    transport.write = async () => {};
    const result = transport.exchange(Buffer.from('0102', 'hex'));
    frames.next(Buffer.from('080000990199', 'hex'));
    frames.next(Buffer.from('0500000004aabb', 'hex'));
    frames.next(Buffer.from('080000000199', 'hex'));
    frames.next(Buffer.from('0500019000', 'hex'));
    assert.equal((await result).toString('hex'), 'aabb9000');
    assert.equal(disconnected, false);
    for (const hex of ['090000000199', '080000000198', '08000099019900', '080000980199']) {
      const pending = transport.exchange(Buffer.from('0102', 'hex'));
      const rejected = assert.rejects(pending, error => error.id === 'InvalidTag');
      frames.next(Buffer.from(hex, 'hex'));
      await rejected;
    }
  });
  // Use the real allowlisted diagnostic buffer in the isolated renderer tests.
  const diagnosticCode = ts.transpileModule(
    fs.readFileSync(path.join(root, 'src/app/services/diagnostic-report.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }
  ).outputText;
  const diagnostics = load(diagnosticCode, {});
  const notificationCode = ts.transpileModule(
    fs.readFileSync(path.join(root, 'src/app/services/notification-message.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }
  ).outputText;
  const notificationMessages = load(notificationCode, {});
  const sessionCode = ts.transpileModule(fs.readFileSync(path.join(root, 'src/app/services/ledger-web-ble.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 }
  }).outputText;
  const SessionBLE = load(sessionCode, {
    '@ledgerhq/hw-transport-web-ble': require('@ledgerhq/hw-transport-web-ble'),
    '@ledgerhq/devices': require('@ledgerhq/devices'), 'rxjs-ledger': require('rxjs-ledger'), buffer: require('buffer'), './diagnostic-report': diagnostics
  }).default;
  function gattHarness(shouldReplyToMtu = () => true) {
    const device = new EventEmitter();
    device.id = 'same-ledger';
    device.addEventListener = device.on.bind(device);
    device.removeEventListener = device.removeListener.bind(device);
    const notifications = new EventEmitter();
    notifications.addEventListener = notifications.on.bind(notifications);
    notifications.removeEventListener = notifications.removeListener.bind(notifications);
    notifications.startNotifications = async () => {};
    let stops = 0;
    notifications.stopNotifications = async () => {
      stops++;
      if (!device.gatt.connected) throw Error('GATT Server is disconnected');
    };
    function receive(hex) {
      const bytes = Buffer.from(hex, 'hex');
      // A DataView can reference only part of its backing buffer.
      const padded = Buffer.concat([Buffer.from([0xff]), bytes, Buffer.from([0xff])]);
      notifications.value = new DataView(padded.buffer, padded.byteOffset + 1, bytes.length);
      notifications.emit('characteristicvaluechanged');
    }
    const devices = require('@ledgerhq/devices');
    const uuid = devices.getBluetoothServiceUuids()[0];
    const info = devices.getInfosForServiceUuid(uuid);
    const writer = { writeValue: async frame => {
      if (frame[0] === 8 && shouldReplyToMtu()) receive('080000990199');
    } };
    const service = { uuid, getCharacteristic: async id => id === info.notifyUuid ? notifications : writer };
    device.gatt = {
      connected: false,
      async connect() { this.connected = true; },
      disconnect() { this.connected = false; device.emit('gattserverdisconnected'); },
      async getPrimaryServices() { return [service]; }
    };
    return { device, notifications, receive, stops: () => stops };
  }
  await check('BLE GATT waits for authenticated native USB release after device choice', async () => {
    let finishRelease;
    let releaseFinished = false;
    let requests = 0;
    const pendingRelease = new Promise(resolve => { finishRelease = resolve; });
    const BridgeBLE = load(sessionCode, {
      '@ledgerhq/hw-transport-web-ble': require('@ledgerhq/hw-transport-web-ble'),
      '@ledgerhq/devices': require('@ledgerhq/devices'), 'rxjs-ledger': require('rxjs-ledger'), buffer: require('buffer'), './diagnostic-report': diagnostics
    }, {
      window: { naultDesktop: { releaseLedgerUsb() {
        requests++;
        return pendingRelease;
      } } }
    }).default;
    const h = gattHarness();
    const originalConnect = h.device.gatt.connect.bind(h.device.gatt);
    h.device.gatt.connect = async () => {
      assert.equal(releaseFinished, true, 'GATT must never open before native HID has closed');
      return originalConnect();
    };
    const opening = BridgeBLE.open(h.device, 1000);
    await flush();
    assert.equal(requests, 1);
    assert.equal(h.device.gatt.connected, false);
    releaseFinished = true;
    finishRelease(true);
    const transport = await opening;
    assert.equal(h.device.gatt.connected, true);
    await transport.close();
  });
  await check('failed USB release prevents GATT discovery', async () => {
    const BridgeBLE = load(sessionCode, {
      '@ledgerhq/hw-transport-web-ble': require('@ledgerhq/hw-transport-web-ble'),
      '@ledgerhq/devices': require('@ledgerhq/devices'), 'rxjs-ledger': require('rxjs-ledger'), buffer: require('buffer'), './diagnostic-report': diagnostics
    }, { window: { naultDesktop: { releaseLedgerUsb: async () => false } } }).default;
    const h = gattHarness();
    await assert.rejects(BridgeBLE.open(h.device, 1000), /USB transport could not be released/);
    assert.equal(h.device.gatt.connected, false);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
  });
  await check('GATT service-discovery rejection exposes the native error without APDUs', async () => {
    const messages = [];
    const DiagnosticBLE = load(sessionCode, {
      '@ledgerhq/hw-transport-web-ble': require('@ledgerhq/hw-transport-web-ble'),
      '@ledgerhq/devices': require('@ledgerhq/devices'), 'rxjs-ledger': require('rxjs-ledger'), buffer: require('buffer'), './diagnostic-report': diagnostics
    }, { console: {
      info(message, detail) { messages.push({ level: 'info', message, detail }); },
      warn(message, detail) { messages.push({ level: 'warn', message, detail }); },
      error(message, detail) { messages.push({ level: 'error', message, detail }); }
    } }).default;
    const h = gattHarness();
    h.device.gatt.getPrimaryServices = async () => {
      const error = new Error('Services could not be resolved');
      error.name = 'NetworkError';
      throw error;
    };
    await assert.rejects(DiagnosticBLE.open(h.device, 1000), /Services could not be resolved/);
    const rejected = messages.find(m => m.message === '[Ledger BLE GATT] service discovery rejected');
    assert(rejected);
    assert.equal(rejected.detail.name, 'NetworkError');
    assert.equal(rejected.detail.connected, true);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
    assert.equal(h.device.gatt.connected, false);
    assert(messages.every(m => !String(m.message).includes('APDU')));
  });
  await check('native GATT authentication error requests re-pairing', async () => {
    const h = gattHarness();
    h.device.gatt.getPrimaryServices = async () => {
      const error = Error('Authentication failed.');
      error.name = 'NetworkError';
      throw error;
    };
    await assert.rejects(SessionBLE.open(h.device, 1000), error =>
      error.name === 'LedgerBluetoothAuthenticationError' &&
      /authentication failed/i.test(error.message) &&
      /bluetoothctl/i.test(error.message)
    );
    assert.equal(h.device.gatt.connected, false);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
  });
  await check('GATT loss reports service discovery as the failing phase', async () => {
    const messages = [];
    const DiagnosticBLE = load(sessionCode, {
      '@ledgerhq/hw-transport-web-ble': require('@ledgerhq/hw-transport-web-ble'),
      '@ledgerhq/devices': require('@ledgerhq/devices'), 'rxjs-ledger': require('rxjs-ledger'), buffer: require('buffer'), './diagnostic-report': diagnostics
    }, { console: {
      info(message, detail) { messages.push({ message, detail }); },
      warn(message, detail) { messages.push({ message, detail }); },
      error(message, detail) { messages.push({ message, detail }); }
    } }).default;
    const h = gattHarness();
    h.device.gatt.getPrimaryServices = async () => {
      h.device.gatt.disconnect();
      return [];
    };
    await assert.rejects(DiagnosticBLE.open(h.device, 1000), /disconnected/i);
    const disposed = messages.find(m => m.message === '[Ledger BLE GATT] session disposed');
    assert.equal(disposed.detail.phase, 'GATT service discovery');
    assert.equal(disposed.detail.connected, false);
  });
  await check('Nano app restart waits for notification teardown and delayed GATT loss before rediscovery', async () => {
    const order = [];
    let releaseStop;
    const h = gattHarness(() => order.length === 1 || order.join(',') === 'start,stop,drop,start');
    h.notifications.startNotifications = async () => { order.push('start'); };
    h.notifications.stopNotifications = async () => {
      assert(h.device.gatt.connected);
      await new Promise(resolve => { releaseStop = resolve; });
      order.push('stop');
    };
    const drop = h.device.gatt.disconnect.bind(h.device.gatt);
    h.device.gatt.disconnect = () => setImmediate(() => { order.push('drop'); drop(); });
    const old = await SessionBLE.open(h.device, 1000, 40);
    const closing = old.close();
    const next = SessionBLE.open(h.device, 1000, 40);
    await flush();
    assert.deepEqual(order, ['start']);
    releaseStop();
    await closing;
    const fresh = await next;
    assert.deepEqual(order, ['start', 'stop', 'drop', 'start']);
    assert.equal(fresh.mtuSize, 153);
    await old.close();
    assert(h.device.gatt.connected);
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 1);
    h.device.gatt.disconnect = drop;
    drop();
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
  });
  await check('lost MTU reply recovers only after explicit notification unsubscribe', async () => {
    const h = gattHarness(() => h.stops() === 1);
    const transport = await SessionBLE.open(h.device, 1000, 30);
    assert.equal(transport.mtuSize, 153);
    assert.equal(h.stops(), 1);
    await transport.close();
    assert.equal(h.stops(), 2);
  });
  await check('stalled notification shutdown is bounded and does not strand GATT', async () => {
    diagnostics.clearDiagnostics();
    const h = gattHarness();
    h.notifications.stopNotifications = () => new Promise(() => {});
    const transport = await SessionBLE.open(h.device, 1000);
    await transport.close();
    assert.equal(h.device.gatt.connected, false);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
    const report = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
    assert.equal(report.events.at(-1).code, 'ledger-ble-notify-stop-failed');
  });
  await check('non-MTU notifications are distinguished from silence without recording payloads', async () => {
    diagnostics.clearDiagnostics();
    const h = gattHarness(() => {
      h.receive('05000000029000');
      return false;
    });
    await assert.rejects(SessionBLE.open(h.device, 1000, 30, false), /MTU negotiation timed out/);
    const report = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
    assert.deepEqual(Array.from(report.events, event => event.code),
      ['ledger-ble-mtu-unexpected-notify', 'ledger-ble-mtu-timeout']);
  });
  await check('MTU timeout recreates GATT once and then receives a new MTU reply', async () => {
    diagnostics.clearDiagnostics();
    let attempts = 0;
    let connections = 0;
    const h = gattHarness(() => ++attempts > 1);
    const originalConnect = h.device.gatt.connect.bind(h.device.gatt);
    h.device.gatt.connect = async () => { connections++; return originalConnect(); };
    const transport = await SessionBLE.open(h.device, 1000, 30);
    assert.equal(attempts, 2, 'one missing MTU response should cause exactly one new handshake');
    const report = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
    assert.equal(Array.from(report.events, event => event.code).join(','), 'ledger-ble-mtu-no-notify,ledger-ble-mtu-timeout,ledger-ble-mtu-retry');
    assert.equal(connections, 2, 'fresh Bluetooth GATT connection is required for recovery');
    assert.equal(transport.mtuSize, 153);
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 1);
    await transport.close();
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
  });
  await check('MTU recovery gives up after one retry without entering an APDU exchange', async () => {
    let attempts = 0;
    let connections = 0;
    const h = gattHarness(() => { attempts++; return false; });
    const originalConnect = h.device.gatt.connect.bind(h.device.gatt);
    h.device.gatt.connect = async () => { connections++; return originalConnect(); };
    await assert.rejects(SessionBLE.open(h.device, 1000, 30), /MTU negotiation timed out/);
    assert.equal(attempts, 2, 'do not loop indefinitely on missing MTU replies');
    assert.equal(connections, 2);
    assert.equal(h.device.gatt.connected, false);
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
  });
  await check('MTU disconnection records only the phase-specific safe event', async () => {
    diagnostics.clearDiagnostics();
    const h = gattHarness(() => {
      h.device.gatt.disconnect();
      return false;
    });
    await assert.rejects(SessionBLE.open(h.device, 1000, 100), /disconnected during MTU negotiation/);
    const report = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
    assert.equal(Array.from(report.events, event => event.code).join(','), 'ledger-ble-mtu-disconnected');
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
    diagnostics.clearDiagnostics();
  });
  await check('GATT loss rejects an in-flight exchange and reconnects on the same device without stale listeners', async () => {
    const h = gattHarness();
    for (let i = 0; i < 3; i++) {
      const transport = await SessionBLE.open(h.device, 1000);
      assert.equal(transport.mtuSize, 153);
      assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 1);
      const pending = transport.exchange(Buffer.from('0102', 'hex'));
      const rejected = assert.rejects(pending, e => e.name === 'DisconnectedDevice' &&
        !/pairing|authentication/i.test(e.message));
      h.device.gatt.disconnect();
      await rejected;
      assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
      assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
      assert.equal(transport.exchangeBusyPromise, undefined);
    }
    assert.equal(h.stops(), 0);
    const fresh = await SessionBLE.open(h.device, 1000);
    const response = fresh.exchange(Buffer.from('0102', 'hex'));
    h.receive('05000000029000');
    assert.equal((await response).toString('hex'), '9000');
    await fresh.close();
    await flush();
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
  });
  await check('Windows authentication error fails closed before MTU and removes listeners', async () => {
    const h = gattHarness();
    h.notifications.startNotifications = async () => {
      const error = new Error('Authentication failed.');
      error.name = 'NetworkError';
      throw error;
    };
    await assert.rejects(SessionBLE.open(h.device, 1000), error =>
      error.name === 'LedgerBluetoothAuthenticationError' &&
      error.message.includes('Bluetooth settings')
    );
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
    assert.equal(h.device.gatt.connected, false);
  });
  await check('GATT loss during service discovery fails closed and permits explicit reconnect', async () => {
    const h = gattHarness();
    const discover = h.device.gatt.getPrimaryServices.bind(h.device.gatt);
    h.device.gatt.getPrimaryServices = async () => {
      h.device.gatt.disconnect();
      return discover();
    };
    await assert.rejects(SessionBLE.open(h.device, 1000), error =>
      error.name === 'DisconnectedDevice' && /Reconnect/.test(error.message) &&
      /pairing may be missing or invalid/i.test(error.message) &&
      /bluetoothctl/i.test(error.message)
    );
    assert.equal(h.device.gatt.connected, false);
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
    h.device.gatt.getPrimaryServices = discover;
    const fresh = await SessionBLE.open(h.device, 1000);
    await fresh.close();
    assert.equal(h.device.listenerCount('gattserverdisconnected'), 0);
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
  });
  await check('disconnect during notification setup rejects opening promptly', async () => {
    const h = gattHarness();
    h.notifications.startNotifications = async () => { h.device.gatt.disconnect(); };
    await assert.rejects(SessionBLE.open(h.device, 1000), error =>
      error.name === 'DisconnectedDevice' && /Reconnect/i.test(error.message)
    );
    assert.equal(h.notifications.listenerCount('characteristicvaluechanged'), 0);
  });
  const calls = [];
  class BLE extends EventEmitter {
    constructor() { super(); this.notifyObservable = new (require('rxjs-ledger').Subject)(); this.device = { gatt: { disconnect: () => calls.push('disconnect') } }; }
    static isSupported() { return Promise.resolve(true); }
    static async create() { calls.push('create'); if (BLE.fail) throw BLE.fail instanceof Error ? BLE.fail : Error('GATT failed'); return new BLE(); }
    async close() { this.device.gatt.disconnect(); }
  }
  class Nano {
    async getAppConfiguration() { return {}; }
    async getAddress() { calls.push('address'); return { address: 'mock' }; }
    async cacheBlock() { calls.push('cache'); }
    async signBlock() { calls.push('sign'); }
  }
  const navigator = { userActivation: { isActive: true } };
  const desktopBridge = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src/app/services/ledger.service.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, experimentalDecorators: true }
  }).outputText;
  const { LedgerService } = load(code, {
    './ledger-web-ble': { __esModule: true, default: BLE },
    './ledger-ble-control': control,
    './diagnostic-report': diagnostics,
    '@angular/core': { Injectable: () => value => value }, 'hw-app-nano': { __esModule: true, default: Nano },
    '@ledgerhq/hw-transport-webusb': { __esModule: true, default: BLE },
    '@ledgerhq/hw-transport-webhid': { __esModule: true, default: BLE }, '@ledgerhq/hw-transport-web-ble': { __esModule: true, default: BLE },
    rxjs: require('rxjs'), '../../environments/environment': { environment: { desktop: true } }
  }, { navigator, window: { naultDesktop: desktopBridge } });
  const sends = []; let listener;
  const preferences = {};
  const removedNotifications = [];
  const service = new LedgerService({}, { connect() {}, on(_channel, fn) { listener = fn; }, send(_channel, data) { sends.push(data); return true; } },
    { sendWarning() {}, removeNotification(identifier) { removedNotifications.push(identifier); } },
    { getAppSetting(key) { return preferences[key]; }, setAppSetting(key, value) { preferences[key] = value; } });
  service.pollLedgerStatus = () => {};
  await flush();
  await check('macOS Desktop uses WebHID exclusively, with non-native account reads and signing', async () => {
    const chosen = {vendorId:0x2c97, productId:0x5000};
    const selected = [];
    const ipc = [];
    class FakeHid extends EventEmitter {
      static isSupported() { return Promise.resolve(true); }
      static async open(device) { selected.push(device); const t = new FakeHid(); t.device=device; return t; }
      async close() {}
    }
    const nav = {userActivation:{isActive:true}, hid:{async requestDevice(options) {
      assert.equal(options.filters[0].vendorId, 0x2c97); return [chosen];
    }}};
    const {LedgerService: MacLedger} = load(code, {
      './ledger-web-ble': {__esModule:true,default:BLE}, './ledger-ble-control':control,
      './diagnostic-report':diagnostics, '@angular/core':{Injectable:()=>v=>v},
      'hw-app-nano':{__esModule:true,default:Nano},
      '@ledgerhq/hw-transport-webusb':{__esModule:true,default:BLE},
      '@ledgerhq/hw-transport-webhid':{__esModule:true,default:FakeHid},
      rxjs:require('rxjs'),'../../environments/environment':{environment:{desktop:true}}
    }, {navigator:nav,window:{naultDesktop:{ledgerUsbMode:'webhid'}}});
    const mac = new MacLedger({}, {connect(){},on(){},send(_c,d){ipc.push(d);return true;}},
      {sendWarning(){},removeNotification(){}},{getAppSetting(){},setAppSetting(){}});
    mac.pollLedgerStatus=()=>{};
    await flush();
    assert.equal(mac.usesDesktopUsb,false);
    assert.equal(mac.supportsUSB,true);
    assert.equal(mac.supportsWebUSB,false);
    mac.enableBluetoothMode(false);
    assert.equal(mac.transportMode,'HID');
    assert.equal(await mac.loadLedger(),true);
    assert.equal(selected.length,1);
    assert.equal(mac.connectedDeviceModel,'nanoSPlus');
    await mac.getLedgerAccount(0,true);
    await mac.signBlock(0,{});
    assert.equal(ipc.length,0);
    mac.ledger.transport.emit('disconnect');
    assert.equal(mac.ledger.status,'not-connected');
    nav.userActivation.isActive=false;
    assert.equal(await mac.loadLedger(true),false);
    assert.equal(selected.length,1);
    nav.userActivation.isActive=true;
    nav.hid.requestDevice=async()=>[];
    assert.equal(await mac.loadLedger(true),false);
    assert.equal(mac.lastUsbSelectionCancelled,true);
    assert.equal(ipc.length,0);
  });
  await check('browser USB selects only WebUSB or WebHID, never legacy U2F', async () => {
    const browser = Object.create(LedgerService.prototype);
    browser.supportsWebUSB = true;
    browser.supportsWebHID = true;
    browser.detectUsbTransport();
    assert.equal(browser.transportMode, 'USB');
    browser.supportsWebUSB = false;
    browser.detectUsbTransport();
    assert.equal(browser.transportMode, 'HID');
    browser.supportsWebHID = false;
    browser.detectUsbTransport();
    assert.equal(browser.transportMode, 'USB');
    assert.equal(Object.prototype.hasOwnProperty.call(browser, 'supportsU2F'), false);
  });
  await check('unsupported browser refuses Ledger USB instead of attempting retired U2F', async () => {
    const statuses = [];
    const notices = [];
    const browser = Object.create(LedgerService.prototype);
    browser.isDesktop = false;
    browser.isAndroidWeb = false;
    browser.transportMode = 'USB';
    browser.supportsWebUSB = false;
    browser.supportsWebHID = false;
    browser.ledger = { status: 'not-connected', nano: null, transport: null };
    browser.ledgerStatus$ = { next(v) { statuses.push(v); } };
    browser.notifications = { sendWarning(msg) { notices.push(msg); } };
    assert.equal(await browser.loadLedger(false), false);
    assert.match(statuses[0].statusText, /WebUSB or WebHID/);
    assert.match(notices[0], /WebUSB or WebHID/);
  });
  await check('explicit Bluetooth choice persists even if Windows pairing fails', async () => {
    BLE.fail = true;
    service.enableBluetoothMode(true);
    assert.equal(preferences.ledgerReconnect, 'bluetooth');
    assert.equal(await service.loadLedger(), false);
    assert.equal(service.transportMode, 'Bluetooth');
    assert.equal(preferences.ledgerReconnect, 'bluetooth');
    BLE.fail = false;
  });
  await check('confirmed BLE authentication failure shows actionable pairing advice', async () => {
    const auth = new Error('Authentication failed');
    auth.name = 'LedgerBluetoothAuthenticationError';
    BLE.fail = auth;
    assert.equal(await service.loadLedger(), false);
    assert.match(service.bluetoothErrorMessage, /authentication failed/i);
    assert.match(service.bluetoothErrorMessage, /bluetoothctl/i);
    BLE.fail = false;
  });
  await check('early GATT disconnect mentions possible pairing without asserting it', async () => {
    const disconnected = new Error('Ledger Nano X Bluetooth pairing may be missing or invalid (authentication may have failed). Re-pair your Ledger in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.');
    disconnected.name = 'DisconnectedDevice';
    BLE.fail = disconnected;
    assert.equal(await service.loadLedger(), false);
    assert.match(service.bluetoothErrorMessage, /pairing may be missing or invalid/i);
    assert.doesNotMatch(service.bluetoothErrorMessage, /is not paired/i);
    BLE.fail = false;
  });
  await check('generic radio disconnection does not claim authentication failure', async () => {
    const disconnected = new Error('Ledger Bluetooth disconnected. Click Reconnect.');
    disconnected.name = 'DisconnectedDevice';
    BLE.fail = disconnected;
    assert.equal(await service.loadLedger(), false);
    assert.equal(service.bluetoothErrorMessage, '');
    BLE.fail = false;
  });
  await check('desktop Bluetooth connects through renderer, not native IPC', async () => {
    service.enableBluetoothMode(true); sends.length = 0;
    assert.equal(await service.loadLedger(), true); assert.equal(service.ledger.status, 'ready'); assert.equal(sends.length, 0);
    assert(removedNotifications.includes('ledger-connection-help'),
      'successful reconnect must clear any previous Ledger readiness warning');
  });
  await check('address, cached block and signature use Web Bluetooth', async () => {
    calls.length = 0; await service.getLedgerAccount(0, true);
    await service.updateCacheOffline(0, { previous: '1', representative: 'r', balance: '0', link: 'l', signature: 's' });
    await service.signBlock(0, {}); assert.deepEqual(calls, ['address', 'cache', 'sign']); assert.equal(sends.length, 0);
  });
  await check('missed GATT disconnect does not reuse a READY transport', async () => {
    const stale = service.ledger.transport;
    stale.device.gatt.connected = false;
    calls.length = 0;
    assert.equal(await service.loadLedger(), true);
    assert.notEqual(service.ledger.transport, stale);
    assert.equal(service.ledger.status, 'ready');
    assert(calls.includes('create'));
  });
  await check('manual BLE reconnect replaces an apparently connected stale session', async () => {
    const stale = service.ledger.transport;
    stale.device.gatt.connected = true;
    calls.length = 0;
    assert.equal(await service.loadLedger(false, true), true);
    assert.notEqual(service.ledger.transport, stale);
    assert.equal(service.ledger.status, 'ready');
    assert(calls.includes('create'));
  });
  await check('stale USB statuses cannot overwrite Bluetooth state', async () => {
    listener(null, { event: 'ledger-status', data: { status: 'not-connected', statusText: '' } });
    assert.equal(service.ledger.status, 'ready');
  });
  await check('polling preserves a pending Ledger signature while the app API is locked', async () => {
    const Transport = require('@ledgerhq/hw-transport').default;
    const transport = new Transport();
    let confirm;
    const nano = service.ledger.nano;
    const ble = service.ledger.transport;
    const pendingNano = {
      signBlock: () => new Promise(resolve => { confirm = resolve; }),
      getAddress: async () => ({ address: 'mock' })
    };
    transport.decorateAppAPIMethods(pendingNano, ['signBlock', 'getAddress'], 'nano');
    service.ledger.nano = pendingNano;
    calls.length = 0;
    const signing = service.signBlock(0, {});
    await flush();
    await service.checkLedgerStatus();
    await service.checkLedgerStatus();
    assert.equal(service.ledger.status, 'ready');
    assert.equal(service.ledger.transport, ble);
    assert.equal(calls.includes('disconnect'), false);
    confirm({ signature: 'confirmed-signature' });
    assert.deepEqual(await signing, { signature: 'confirmed-signature' });
    await service.checkLedgerStatus();
    assert.equal(service.ledger.status, 'ready');
    service.ledger.nano = nano;
  });
  await check('GATT disconnect resets connection; reconnect needs gesture', async () => {
    service.ledger.transport.emit('disconnect'); assert.equal(service.ledger.status, 'not-connected');
    navigator.userActivation.isActive = false; calls.length = 0;
    assert.equal(await service.loadLedger(), false); assert.equal(calls.length, 0);
    navigator.userActivation.isActive = true;
  });
  await check('an old status failure cannot reset a reconnected Bluetooth session', async () => {
    assert.equal(await service.loadLedger(), true);
    let failOld;
    service.ledger.nano.getAddress = () => new Promise((_resolve, reject) => { failOld = reject; });
    const checking = service.checkLedgerStatus();
    service.ledger.transport.emit('disconnect');
    assert.equal(await service.loadLedger(), true);
    const fresh = service.ledger.transport;
    failOld(Error('Old session disconnected'));
    await checking;
    assert.equal(service.ledger.transport, fresh);
    assert.equal(service.ledger.status, 'ready');
    service.ledger.transport.emit('disconnect');
  });
  await check('GATT opening failure returns disconnected, not ready', async () => {
    BLE.fail = true; assert.equal(await service.loadLedger(), false); assert.equal(service.ledger.status, 'not-connected'); BLE.fail = false;
  });
  await check('cancelled Bluetooth chooser is silent and preserves the saved wallet', async () => {
    const cancelled = Error('User cancelled the requestDevice selection');
    cancelled.name = 'TransportOpenUserCancelled';
    BLE.fail = cancelled;
    const previousMode = service.transportMode;

    let status;
    let warnings = 0;
    const oldWarning = service.notifications.sendWarning;
    service.notifications.sendWarning = () => { warnings++; };
    const sub = service.ledgerStatus$.subscribe(value => { status = value; });
    try {
      assert.equal(await service.loadLedger(), false);
      assert.equal(status.status, 'not-connected');
      assert.equal(status.statusText, '');
      assert.equal(warnings, 0, 'cancelled chooser must not create an error toast');
      assert.equal(service.lastBluetoothSelectionCancelled, true);
      assert.equal(service.transportMode, previousMode);
    } finally {
      BLE.fail = false;
      service.notifications.sendWarning = oldWarning;
      sub.unsubscribe();
    }
  });
  await check('Electron generic chooser cancellation without an explicit user cancel shows Bluetooth unavailable', async () => {
    const cancelled = Error('User cancelled the requestDevice() chooser.');
    cancelled.name = 'TransportOpenUserCancelled';
    BLE.fail = cancelled;
    let status;
    const warnings = [];
    const oldWarning = service.notifications.sendWarning;
    service.notifications.sendWarning = message => warnings.push(message);
    const sub = service.ledgerStatus$.subscribe(value => { status = value; });
    try {
      // Powered-off adapter: Electron returns cancellation before any chooser.
      desktopBridge.takeBluetoothChooserCancellation = async () => null;
      assert.equal(await service.loadLedger(), false);
      assert.equal(service.lastBluetoothSelectionCancelled, false);
      assert.match(status.statusText, /Bluetooth unavailable/);
      assert.match(service.bluetoothErrorMessage, /Bluetooth unavailable/);
      assert.equal(warnings.length, 1);
      // A stale cancel from a previous connection cannot silence a new failure.
      desktopBridge.takeBluetoothChooserCancellation = async () => Date.now() - 10000;
      assert.equal(await service.loadLedger(true), false);
      assert.equal(service.lastBluetoothSelectionCancelled, false);
      assert.match(service.bluetoothErrorMessage, /Bluetooth unavailable/);
      assert.equal(warnings.length, 1, 'hidden notifications still provide an inline hint');
      // Deliberate cancellation remains silent and leaves the wallet untouched.
      desktopBridge.takeBluetoothChooserCancellation = async () => Date.now();
      assert.equal(await service.loadLedger(), false);
      assert.equal(service.lastBluetoothSelectionCancelled, true);
      assert.equal(status.statusText, '');
      assert.equal(service.bluetoothErrorMessage, '');
      assert.equal(warnings.length, 1);
    } finally {
      delete desktopBridge.takeBluetoothChooserCancellation;
      service.notifications.sendWarning = oldWarning;
      BLE.fail = false;
      sub.unsubscribe();
    }
  });
  await check('Ledger WebUSB descriptors distinguish Nano S Plus from Nano X', async () => {
    const source = ts.transpileModule(
      fs.readFileSync(path.join(root, 'src/app/services/ledger.service.ts'), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, experimentalDecorators: true } }
    ).outputText;
    const { identifyLedgerUsbModel } = load(source, {
      './ledger-web-ble': { __esModule: true, default: BLE },
      './ledger-ble-control': control,
      './diagnostic-report': diagnostics,
      '@angular/core': { Injectable: () => value => value },
      'hw-app-nano': { __esModule: true, default: Nano },
      '@ledgerhq/hw-transport-webusb': { __esModule: true, default: BLE },
      '@ledgerhq/hw-transport-webhid': { __esModule: true, default: BLE },
      rxjs: require('rxjs'), '../../environments/environment': { environment: { desktop: true } }
    }, { navigator });
    assert.equal(identifyLedgerUsbModel({deviceModel: {id: 'nanoSP'}}), 'nanoSPlus');
    assert.equal(identifyLedgerUsbModel({device: {productId: 0x5011}}), 'nanoSPlus');
    assert.equal(identifyLedgerUsbModel({deviceModel: {id: 'nanoX'}}), 'nanoX');
    assert.equal(identifyLedgerUsbModel({device: {productId: 0x4011}}), 'nanoX');
    assert.equal(identifyLedgerUsbModel({device: {productId: 0x0005}}), null);
    assert.equal(identifyLedgerUsbModel(null), null);
  });
  await check('Bluetooth adapter unavailable is not reported as device selection cancelled', async () => {
    const radioError = Error('Bluetooth adapter not available.');
    radioError.name = 'TransportOpenUserCancelled';
    BLE.fail = radioError;
    let status;
    const sub = service.ledgerStatus$.subscribe(value => { status = value; });
    try {
      assert.equal(await service.loadLedger(), false);
      assert.match(status.statusText, /Bluetooth unavailable/);
      assert.match(status.statusText, /Reconnect via USB/);
      assert.doesNotMatch(status.statusText, /selection cancelled/);
    } finally {
      sub.unsubscribe();
      BLE.fail = false;
    }
  });
  await check('setup keeps alternate USB and Bluetooth choices visible when another Ledger is READY', async () => {
    const template = fs.readFileSync(path.join(root,
      'src/app/components/configure-wallet/configure-wallet.component.html'), 'utf8');
    // These must not require NOT_CONNECTED: a Nano S Plus already READY via
    // USB must not hide the option to explicitly import a Nano X via Bluetooth.
    assert.match(template,
      /@if \(selectedImportOption === 'ledger' && !ledgerService\.isAndroidWeb\) \{[\s\S]*?<button[^>]*\(click\)="connectLedgerByUsb\(\)"/);
    assert.match(template,
      /@if \(selectedImportOption === 'ledger'\) \{\s*<button[^>]*\(click\)="connectLedgerByBluetooth\(\)"/);
    assert.match(template,
      /@if \(selectedImportOption === 'ledger' && ledger\.status !== ledgerStatus\.NOT_CONNECTED\) \{\s*<button[^>]*\(click\)="refreshLedgerStatus\(\)"/);
    assert.match(template, /switch-ledger-guide/);
    // A configured but locked software wallet must not be replaced through either transport.
    assert.match(template, /\[disabled\]="ledgerReplacementLocked \|\| ledgerSetupInProgress \|\| !ledgerService\.supportsBluetooth"/);
    assert.match(template, /\[disabled\]="ledgerReplacementLocked \|\| ledgerSetupInProgress \|\| !ledgerService\.supportsUSB"/);
    assert.match(template, /<button[^>]*\[disabled\]="ledgerReplacementLocked \|\| ledgerSetupInProgress"[^>]*\(click\)="refreshLedgerStatus\(\)"/);
    assert.match(template, /@if \(ledgerReplacementLocked\) \{[\s\S]*?'wallet-qr\.unlock-destination'/);
  });

  await check('ChromeOS PWA sidebar offers both reconnect transports without overwriting wallet', async () => {
    const template = fs.readFileSync(path.join(root,
      'src/app/components/wallet-widget/wallet-widget.component.html'), 'utf8');
    const component = fs.readFileSync(path.join(root,
      'src/app/components/wallet-widget/wallet-widget.component.ts'), 'utf8');
    // The diagnostic remains raw for decisions, but the sidebar shows the localized warning.
    assert.match(template, /\{\{ localizedLedgerStatusText \}\}/);
    assert.doesNotMatch(template, /\{\{ ledgerStatus\.statusText \}\}/);
    // A Nano X configured over USB must be reconnectable via Bluetooth on ChromeOS.
    assert.match(template, /@if \(canReconnectUsb\) \{\s*<a \(click\)="reconnectUsb\(\)"/);
    assert.match(template, /@if \(canReconnectBluetooth\) \{\s*<a \(click\)="reconnectBluetooth\(\)"/);
    assert.match(component, /return !this\.ledgerService\.isAndroidWeb && this\.ledgerService\.supportsUSB/);
    assert.match(component, /return this\.ledgerService\.supportsBluetooth/);
    assert.doesNotMatch(component, /async reconnectBluetooth\(\) \{\s*if \(!this\.ledgerService\.isDesktop/);
    assert.doesNotMatch(component, /async reconnectUsb\(\) \{\s*if \(!this\.ledgerService\.isDesktop/);
  });

  await check('wallet widget switches Bluetooth to native USB only on explicit click', async () => {
    const widgetCode = ts.transpileModule(
      fs.readFileSync(path.join(root, 'src/app/components/wallet-widget/wallet-widget.component.ts'), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, experimentalDecorators: true } }
    ).outputText;
    const { WalletWidgetComponent } = load(widgetCode, {
      '../legacy-password.component': { LegacyPassword: class {} },
      '@angular/core': { Component: () => value => value, ChangeDetectionStrategy: { Eager: 1 }, ViewChild: () => () => {}, inject: () => ({ translate: key => key }) },
      '../../services/wallet.service': {},
      '../../services/notification.service': {},
      '../../services/notification-message': notificationMessages,
      '../../services/ledger.service': { LedgerStatus: { READY: 'ready', NOT_CONNECTED: 'not-connected' } },
      '../../services/diagnostic-report': diagnostics,
      '../../services/app-settings.service': {},
      '../../services/pow.service': {},
       '../../services/device-unlock.service': {},
       '@jsverse/transloco': { TranslocoService: class {} }
    });
    const operations = [];
    const ledger = {
      ledger: {status: 'ready'},
      isDesktop: true, isAndroidWeb: false, supportsUSB: true, supportsBluetooth: true, transportMode: 'Bluetooth',
      enableBluetoothMode(enabled) {
        operations.push(['mode', enabled]);
        this.transportMode = enabled ? 'Bluetooth' : 'USB';
      },
      async loadLedger(hide, forceBle) { operations.push(['load', hide, forceBle]); return true; },
      async checkLedgerStatus() { operations.push(['check']); }
    };
    const notifications = {
      sendInfo() {}, removeNotification() {}, sendSuccess() {}
    };
    diagnostics.clearDiagnostics();
    const widget = new WalletWidgetComponent({ wallet: {} }, notifications, ledger, {}, {});
    const raw = 'Ledger Nano X Bluetooth authentication failed. Your device may not be paired correctly. Re-pair it in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.';
    const fr = require(path.join(root, 'src/assets/i18n/fr.json'));
    const en = require(path.join(root, 'src/assets/i18n/en.json'));
    let locale = fr;
    widget.translocoService.translate = key => locale['ui-notifications'][key.split('.').pop()] || key;
    ledger.ledger.status = 'not-connected';
    widget.lastReportedLedgerStatus = { status: 'not-connected', statusText: raw };
    assert.equal(widget.localizedLedgerStatusText, fr['ui-notifications']['ledger-ble-pairing-help']);
    assert.equal(widget.ledgerStatus.statusText, raw);
    widget.lastReportedLedgerStatus.statusText = 'Bluetooth connection failed: Connection already in progress.';
    assert.equal(widget.localizedLedgerStatusText, fr['ui-notifications']['ledger-ble-operation-in-progress']);
    assert.equal(notificationMessages.localizeNotificationMessage(
      'Bluetooth connection failed: Connection already in progress.', key => fr['ui-notifications'][key.split('.').pop()]),
      fr['ui-notifications']['ledger-ble-operation-in-progress']);
    widget.lastReportedLedgerStatus.statusText = raw;
    locale = en;
    assert.equal(widget.localizedLedgerStatusText, en['ui-notifications']['ledger-ble-pairing-help']);
    ledger.ledger.status = 'ready';
    assert.equal(widget.localizedLedgerStatusText, '', 'do not display an old pairing warning after reconnect');
    widget.lastReportedLedgerStatus = { status: 'ready', statusText: '' };
    await widget.reconnectUsb();
    assert.equal(ledger.transportMode, 'USB');
    assert.deepEqual(operations, [['mode', false], ['load', false, false]]);
    operations.length = 0;
    await widget.reloadLedger();
    assert.deepEqual(operations, [['load', false, false]], 'normal USB reconnect must not ask for Bluetooth');
    operations.length = 0;
    await widget.reconnectBluetooth();
    assert.deepEqual(operations, [['mode', true], ['load', false, true]]);
    const beforeReadyCheck = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' }).events;
    operations.length = 0;
    await widget.checkReadyLedger();
    assert.deepEqual(operations, [['check']], 'READY Bluetooth click must never reset transport or open the chooser');
    operations.length = 0;
    ledger.ledger.status = 'not-connected';
    await widget.checkReadyLedger();
    assert.deepEqual(operations, [], 'a stale READY click must not open the picker');
    ledger.signingInProgress = true;
    ledger.ledger.status = 'ready';
    await widget.checkReadyLedger();
    await widget.reconnectBluetooth();
    await widget.reconnectUsb();
    await widget.reloadLedger();
    assert.deepEqual(operations, [], 'status and reconnect controls must not disturb signing');
    assert.deepEqual(diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' }).events,
      beforeReadyCheck, 'read-only and blocked actions are not reconnect attempts');
    ledger.signingInProgress = false;
    // A previous READY state must not turn a failed reconnect into a success.
    ledger.loadLedger = async () => false;
    await widget.reloadLedger();
    const report = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
    assert.equal(Array.from(report.events, event => event.code).join(','),
      'ledger-reconnect-requested,ledger-reconnect-succeeded,ledger-reconnect-requested,ledger-reconnect-succeeded,ledger-reconnect-requested,ledger-reconnect-succeeded,ledger-reconnect-requested,ledger-reconnect-failed');
    diagnostics.clearDiagnostics();
    ledger.lastUsbSelectionCancelled = true;
    await widget.reloadLedger();
    const cancelled = diagnostics.buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
    assert.equal(Array.from(cancelled.events, event => event.code).join(','), 'ledger-reconnect-requested');
    diagnostics.clearDiagnostics();
  });
  await check('native diagnostic handoff is bounded, validated, one-shot and in memory only', async () => {
    const native = require(path.join(root, 'desktop-app/dist/lib/diagnostic-reload.js'));
    assert.deepEqual(native.DIAGNOSTIC_CODES, Array.from(diagnostics.DIAGNOSTIC_CODES));
    const handoff = new native.DiagnosticReloadHandoff();
    const marker = { code: 'ledger-ble-session-reset-requested', elapsedSeconds: 91 };
    assert.equal(handoff.save([{ code: 'private-address', elapsedSeconds: 0 }, marker]), false);
    assert.equal(handoff.save(Array(2001).fill(marker)), false);
    assert.equal(handoff.save([{ code: 'ledger-ble-mtu-timeout', elapsedSeconds: 90, httpStatus: 500 }, marker]), false);
    assert.equal(handoff.save([{ code: 'pow-http-failed', elapsedSeconds: 1, httpStatus: 500, private: 'secret' }, marker]), true);
    assert.deepEqual(handoff.take(), [{ code: 'pow-http-failed', elapsedSeconds: 1, httpStatus: 500 }, marker]);
    assert.equal(handoff.take(), null);
    assert.equal(handoff.save([marker]), true);
    handoff.clear();
    assert.equal(handoff.take(), null);
    const expiring = new native.DiagnosticReloadHandoff(5);
    assert.equal(expiring.save([marker]), true);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(expiring.take(), null);
  });
  await check('Bluetooth session reset is explicit and limited to disconnected MTU failures', async () => {
    let reloads = 0;
    let saved = null;
    let allowSave = true;
    let warnings = 0;
    diagnostics.clearDiagnostics();
    diagnostics.recordDiagnostic('ledger-ble-mtu-timeout');
    const widgetCode = ts.transpileModule(
      fs.readFileSync(path.join(root, 'src/app/components/wallet-widget/wallet-widget.component.ts'), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, experimentalDecorators: true } }
    ).outputText;
    const { WalletWidgetComponent } = load(widgetCode, {
      '../legacy-password.component': { LegacyPassword: class {} },
      '@angular/core': { Component: () => value => value, ChangeDetectionStrategy: { Eager: 1 }, ViewChild: () => () => {}, inject: () => ({ translate: key => key }) },
      '../../services/wallet.service': {},
      '../../services/notification.service': {},
      '../../services/notification-message': notificationMessages,
      '../../services/ledger.service': { LedgerStatus: { READY: 'ready', NOT_CONNECTED: 'not-connected' } },
      '../../services/diagnostic-report': diagnostics,
      '../../services/app-settings.service': {},
      '../../services/pow.service': {},
       '../../services/device-unlock.service': {},
       '@jsverse/transloco': { TranslocoService: class {} }
    }, { window: { naultDesktop: { async saveDiagnosticReload(events) { saved = events; return allowSave; } }, location: { reload() { reloads++; } } } });
    const ledger = { ledger: {status: 'ready'}, isDesktop: true, transportMode: 'Bluetooth' };
    const widget = new WalletWidgetComponent({ wallet: {} }, { sendWarning() { warnings++; } }, ledger, {}, {});
    widget.lastReportedLedgerStatus = { status: 'ready', statusText: 'MTU negotiation timed out' };
    assert.equal(widget.canResetBluetoothSession, false);
    await widget.resetBluetoothSession();
    ledger.transportMode = 'USB';
    ledger.ledger.status = 'not-connected';
    widget.lastReportedLedgerStatus = { status: 'not-connected', statusText: 'MTU negotiation timed out' };
    assert.equal(widget.canResetBluetoothSession, false);
    await widget.resetBluetoothSession();
    ledger.transportMode = 'Bluetooth';
    widget.lastReportedLedgerStatus.statusText = 'Ledger disconnected';
    assert.equal(widget.canResetBluetoothSession, false);
    await widget.resetBluetoothSession();
    assert.equal(reloads, 0);
    widget.lastReportedLedgerStatus.statusText = 'Bluetooth connection failed: Ledger Bluetooth MTU negotiation timed out';
    assert.equal(widget.canResetBluetoothSession, true);
    await widget.resetBluetoothSession();
    assert.equal(reloads, 1);
    assert.equal(Array.from(saved, event => event.code).join(','), 'ledger-ble-mtu-timeout,ledger-ble-session-reset-requested');
    allowSave = false;
    await widget.resetBluetoothSession();
    assert.equal(reloads, 1, 'a failed handoff must leave the current report available');
    assert.equal(warnings, 1);
    allowSave = true;
    widget.lastReportedLedgerStatus.statusText = 'Bluetooth connection failed: Ledger Bluetooth disconnected during MTU negotiation. Click Reconnect.';
    assert.equal(widget.canResetBluetoothSession, true);
    ledger.signingInProgress = true;
    assert.equal(widget.canResetBluetoothSession, false);
    await widget.resetBluetoothSession();
    assert.equal(reloads, 1);
    ledger.signingInProgress = false;
    await widget.resetBluetoothSession();
    assert.equal(reloads, 2);
    assert.equal(Array.from(saved, event => event.code).at(-1), 'ledger-ble-session-reset-requested');
    diagnostics.clearDiagnostics();
  });
  await check('USB mode retains native IPC routing', async () => {
    service.enableBluetoothMode(false); assert.equal(service.usesDesktopUsb, true);
    assert.equal(preferences.ledgerReconnect, 'usb');
    let used = false; service.getLedgerAccountDesktop = async () => { used = true; };
    await service.getLedgerAccount(0); assert(used);
    sends.length = 0;
    const statusRequest = service.loadLedger();
    assert.equal(sends.length, 1);
    assert.equal(sends[0].event, 'get-ledger-status');
    assert.equal(sends[0].data.bluetooth, false, 'USB reconnect must use native HID IPC');
    listener(null, { event: 'ledger-status', data: { status: 'ready', statusText: 'Ledger device ready' } });
    assert.equal(await statusRequest, true);
  });
  console.log(`${passed} Web Bluetooth regression tests passed`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
