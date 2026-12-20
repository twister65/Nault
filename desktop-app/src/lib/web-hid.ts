import { BrowserWindow, dialog, HIDDevice, Event, SelectHidDeviceDetails, HidDeviceAddedDetails, HidDeviceRemovedDetails, HidDeviceRevokedDetails } from 'electron';
import { desktopLabels } from './desktop-locale';

const ledgerVendor = 0x2c97;
const ledgerUsagePage = 0xffa0;

// Ledger's APDU interface, never a keyboard or other generic HID interface.
function hasLedgerUsage(device: Partial<HIDDevice> | undefined): boolean {
  return !!device && device.vendorId === ledgerVendor &&
    !!device.collections?.some(collection => collection.usagePage === ledgerUsagePage);
}

// Electron 45.8.2's chooser converter adds the physical deviceId to
// DeviceInfoToValue(), but the device permission callback receives the original
// dictionary: serialNumber for persistent-capable devices, guid otherwise.
// Never infer authorization from a vendor/product match alone.
type LedgerIdentity = Pick<HIDDevice, 'vendorId' | 'productId' | 'serialNumber' | 'guid'>;
function hasIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
function sameIdentity(selected: LedgerIdentity, device: Partial<HIDDevice>): boolean {
  return selected.vendorId === device.vendorId && selected.productId === device.productId &&
    (hasIdentifier(selected.serialNumber)
      ? selected.serialNumber === device.serialNumber
      : !hasIdentifier(device.serialNumber) && hasIdentifier(selected.guid) && selected.guid === device.guid);
}
function isLedger(device: HIDDevice): boolean {
  return hasLedgerUsage(device) && hasIdentifier(device.deviceId) &&
    (hasIdentifier(device.serialNumber) || hasIdentifier(device.guid));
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
  let approved: LedgerIdentity & Pick<HIDDevice, 'deviceId'> | undefined;
  let cancelPending: (() => void) | undefined;

  session.setDevicePermissionHandler(details => {
    if (!enabled || !trusted() || details.deviceType !== 'hid' || !approved) return false;
    if (details.origin !== 'file://' && details.origin !== 'file:///' && !isTrustedURL(details.origin)) return false;
    const device = details.device as Partial<HIDDevice> | undefined;
    return !!device && hasLedgerUsage(device) && sameIdentity(approved, device);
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
    const candidates = details.deviceList.filter(isLedger);
    // Duplicate permission identities cannot be distinguished by Electron's
    // callback. Fail closed rather than authorize two physical devices.
    const devices = candidates.filter(device => !candidates.some(other =>
      other.deviceId !== device.deviceId && sameIdentity(device, other))).slice(0, 12);
    if (!devices.length) { callback(); return; }
    const available = new Set(devices.map(device => device.deviceId));
    const abort = new AbortController();
    const removed = (_event: Event, removal: HidDeviceRemovedDetails) => {
      if (removal.frame === details.frame) available.delete(removal.device.deviceId);
    };
    const added = (_event: Event, addition: HidDeviceAddedDetails) => {
      if (addition.frame !== details.frame || !isLedger(addition.device)) return;
      for (const candidate of devices) {
        if (candidate.deviceId !== addition.device.deviceId && sameIdentity(candidate, addition.device)) {
          available.delete(candidate.deviceId);
        }
      }
    };
    let done = false;
    const finish = (device?: HIDDevice) => {
      if (done) return;
      done = true;
      cancelPending = undefined;
      clearTimeout(timer);
      session.removeListener('hid-device-removed', removed);
      session.removeListener('hid-device-added', added);
      abort.abort();
      if (device && trusted() && details.frame === contents.mainFrame &&
          !!details.frame && isTrustedURL(details.frame.url) && available.has(device.deviceId)) {
        // Identity is kept only in this main-process closure, never persisted
        // or logged. A replacement chooser or document revokes consent.
        approved = {deviceId: device.deviceId, vendorId: device.vendorId, productId: device.productId,
          serialNumber: device.serialNumber, guid: device.guid};
        callback(device.deviceId);
      } else {
        callback();
      }
    };
    const timer = setTimeout(() => finish(), 60000);
    cancelPending = () => finish();
    session.on('hid-device-removed', removed);
    session.on('hid-device-added', added);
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
    if (approved && (details.device.deviceId === approved.deviceId ||
        sameIdentity(approved, details.device))) approved = undefined;
  };
  session.on('hid-device-revoked', revoked);
  contents.on('render-process-gone', revoke);
  contents.once('destroyed', () => {
    revoke();
    session.removeListener('select-hid-device', select);
    session.removeListener('hid-device-revoked', revoked);
  });
}
