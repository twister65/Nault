import { BrowserWindow, dialog, HIDDevice, Event, SelectHidDeviceDetails, HidDeviceRemovedDetails, HidDeviceRevokedDetails } from 'electron';
import { desktopLabels } from './desktop-locale';

const ledgerVendor = 0x2c97;
const ledgerUsagePage = 0xffa0;

// Ledger's APDU interface, never a keyboard or other generic HID interface.
function isLedger(device: HIDDevice): boolean {
  return device.vendorId === ledgerVendor && typeof device.deviceId === 'string' &&
    !!device.deviceId && device.collections?.some(collection => collection.usagePage === ledgerUsagePage);
}

export function configureWebHid(
  window: BrowserWindow, enabled: boolean, isTrustedURL: (url: string) => boolean, getLocale: () => string
): void {
  const contents = window.webContents;
  const session = contents.session;
  const trusted = () => !window.isDestroyed() && !contents.isDestroyed() && isTrustedURL(contents.getURL());
  // Electron's device permission callback has only an origin, NOT a frame.
  // Only consent recorded by our exact main-frame chooser can grant access.
  // The separate permission check also verifies the exact local document.
  let approved: Pick<HIDDevice, 'deviceId' | 'guid' | 'productId'> | undefined;
  let cancelPending: (() => void) | undefined;

  session.setDevicePermissionHandler(details => {
    if (!enabled || !trusted() || details.deviceType !== 'hid' || !approved) return false;
    if (details.origin !== 'file://' && details.origin !== 'file:///' && !isTrustedURL(details.origin)) return false;
    const device = details.device as HIDDevice;
    return !!device && device.vendorId === ledgerVendor && device.productId === approved.productId &&
      !!device.collections?.some(collection => collection.usagePage === ledgerUsagePage) &&
      ((!!device.deviceId && device.deviceId === approved.deviceId) ||
       (!!device.guid && device.guid === approved.guid));
  });

  const select = (event: Event, details: SelectHidDeviceDetails, callback: (id?: string | null) => void) => {
    event.preventDefault();
    if (!enabled || !trusted() || details.frame !== contents.mainFrame ||
        !details.frame || !isTrustedURL(details.frame.url) || cancelPending) {
      callback();
      return;
    }
    // Never auto-select a device or persist approval across documents.
    approved = undefined;
    const devices = details.deviceList.filter(isLedger).slice(0, 12);
    if (!devices.length) { callback(); return; }
    const available = new Set(devices.map(device => device.deviceId));
    const abort = new AbortController();
    const removed = (_event: Event, removal: HidDeviceRemovedDetails) => {
      if (removal.frame === details.frame) available.delete(removal.device.deviceId);
    };
    let done = false;
    const finish = (device?: HIDDevice) => {
      if (done) return;
      done = true;
      cancelPending = undefined;
      clearTimeout(timer);
      session.removeListener('hid-device-removed', removed);
      abort.abort();
      if (device && trusted() && details.frame === contents.mainFrame &&
          !!details.frame && isTrustedURL(details.frame.url) && available.has(device.deviceId)) {
        approved = {deviceId: device.deviceId, guid: device.guid, productId: device.productId};
        callback(device.deviceId);
      } else {
        callback();
      }
    };
    const timer = setTimeout(() => finish(), 60000);
    cancelPending = () => finish();
    session.on('hid-device-removed', removed);
    const t = desktopLabels(getLocale());
    const modelName = (device: HIDDevice) => {
      const code = device.productId > 0xff ? device.productId >> 8 : device.productId;
      return code === 0x50 ? 'Ledger Nano S Plus' : code === 0x40 ? 'Ledger Nano X' :
        code === 0x10 ? 'Ledger Nano S' : 'Ledger';
    };
    void dialog.showMessageBox(window, {
      type: 'question', title: 'Nault', message: t.selectLedger,
      buttons: [t.cancel, ...devices.map((device, index) => `${modelName(device)} (${index + 1})`)],
      defaultId: 0, cancelId: 0, noLink: true, signal: abort.signal
    }).then(result => finish(devices[result.response - 1]), () => finish());
  };
  session.on('select-hid-device', select);
  const revoke = () => {
    approved = undefined;
    cancelPending?.();
  };
  contents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) revoke();
  });
  const revoked = (_event: Event, details: HidDeviceRevokedDetails) => {
    if (approved && details.device.deviceId === approved.deviceId) approved = undefined;
  };
  session.on('hid-device-revoked', revoked);
  contents.on('render-process-gone', revoke);
  contents.once('destroyed', () => {
    revoke();
    session.removeListener('select-hid-device', select);
    session.removeListener('hid-device-revoked', revoked);
  });
}
