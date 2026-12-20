import { recordDiagnostic } from './diagnostic-report';
import { Injectable } from '@angular/core';
import Nano from 'hw-app-nano';
import TransportUSB from '@ledgerhq/hw-transport-webusb';
import TransportHID from '@ledgerhq/hw-transport-webhid';
import TransportBLE from './ledger-web-ble';
import { handleLedgerBleControl } from './ledger-ble-control';
import Transport from '@ledgerhq/hw-transport';
import {Subject} from 'rxjs';
import {ApiService} from './api.service';
import {NotificationService} from './notification.service';
import { environment } from '../../environments/environment';
import {DesktopService} from './desktop.service';
import { AppSettingsService } from './app-settings.service';

export const STATUS_CODES = {
  SECURITY_STATUS_NOT_SATISFIED: 0x6982,
  DEVICE_LOCKED: 0x5515,
  NANO_APP_NOT_OPEN: 0x6e01,
  CONDITIONS_OF_USE_NOT_SATISFIED: 0x6985,
  INVALID_SIGNATURE: 0x6a81,
  CACHE_MISS: 0x6a82
};

export const LedgerStatus = {
  NOT_CONNECTED: 'not-connected',
  LOCKED: 'locked',
  READY: 'ready',
};

// A device's USB descriptor can identify its model *after* the user authorizes
// it. It cannot identify an unselected device, nor prove the Nano account seed.
export type LedgerUsbModel = 'nanoS' | 'nanoSPlus' | 'nanoX';

export function identifyLedgerUsbModel(transport: unknown): LedgerUsbModel | null {
  if (!transport || typeof transport !== 'object') return null;
  const details = transport as {
    deviceModel?: {id?: string} | null;
    device?: {productId?: number} | null;
  };
  const modelId = details.deviceModel?.id;
  if (modelId === 'nanoSP') return 'nanoSPlus';
  if (modelId === 'nanoX') return 'nanoX';
  if (modelId === 'nanoS') return 'nanoS';
  const productId = details.device?.productId;
  if (typeof productId !== 'number') return null;
  // Ledger's WebUSB/WebHID IDs encode the model in the high byte in
  // modern firmware, but some descriptors expose the short model ID.
  const modelCode = productId > 0xff ? ((productId >> 8) & 0xff) : productId;
  if (modelCode === 0x50) return 'nanoSPlus';
  if (modelCode === 0x40) return 'nanoX';
  if (modelCode === 0x10) return 'nanoS';
  return null; // Do not guess capabilities for other Ledger models.
}


// Not a rejected transaction: the device cannot currently sign a receive block.
export class LedgerNotReadyError extends Error {
  constructor() {
    super('Ledger is not ready. Unlock your Ledger, open the Nano app, then click Reconnect.');
    this.name = 'LedgerNotReadyError';
  }
}

// A second user-initiated signing request must not interrupt the first.
export class LedgerSigningBusyError extends Error {
  constructor() {
    super('Ledger signing already in progress');
    this.name = 'LedgerSigningBusyError';
  }
}


export interface LedgerData {
  status: string;
  nano: any|null;
  transport: Transport|null;
}

export interface LedgerLog {
  type: string;
  message?: string;
  data?: any;
  id: string;
  date: Date;
}

// Preserve the legacy Ledger status/error codes while narrowing unknown values
// from native transports and browser APIs. This helper never calls the device.
function ledgerErrorFields(error: unknown): {
  name?: unknown;
  message?: unknown;
  id?: unknown;
  statusCode?: unknown;
  statusText?: unknown;
} {
  return error !== null && typeof error === 'object'
    ? error as {name?: unknown; message?: unknown; id?: unknown; statusCode?: unknown; statusText?: unknown}
    : {};
}

// Only these known APDU responses identify an unavailable device/app.
// Preserve other transport errors, including user-denied signatures, unchanged.
export function getLedgerReadinessIssue(error: unknown): 'locked' | 'app-not-open' | null {
  const detail = ledgerErrorFields(error);
  const message = String(detail.message || '');
  if (detail.statusCode === STATUS_CODES.DEVICE_LOCKED || /0x5515\b/i.test(message)) return 'locked';
  if (detail.statusCode === STATUS_CODES.NANO_APP_NOT_OPEN || /0x6e01\b/i.test(message)) return 'app-not-open';
  return null;
}

// Convert only known connection errors to fixed diagnostic categories.
// A dismissed picker, generic disconnect, or unavailable adapter does not
// prove that no Ledger is present. Never retain the exception itself.
export function recordLedgerConnectionCause(error: unknown): void {
  const detail = ledgerErrorFields(error);
  if (detail.name === 'TransportOpenUserCancelled') return;
  if (getLedgerReadinessIssue(error) === 'app-not-open') {
    recordDiagnostic('ledger-app-not-open');
    return;
  }
  const message = typeof error === 'string' ? error : detail.message;
  if (detail.name === 'NoDevice' || detail.id === 'NoDevice' ||
      (typeof message === 'string' && /^(?:Unable to load Ledger transport: )?NoDevice$/.test(message.trim()))) {
    recordDiagnostic('ledger-device-not-found');
  }
}

// Report only a stable category to the UI. Never expose raw BLE/native errors.
export function getLedgerSigningIssue(error: unknown): 'rejected' | 'busy' | 'not-ready' | 'timed-out' | 'failed' {
  const detail = ledgerErrorFields(error);
  const message = String(detail.message || '');
  if (detail.statusCode === STATUS_CODES.CONDITIONS_OF_USE_NOT_SATISFIED ||
      /0x6985\b/i.test(message) || message === 'Transaction denied on Ledger device') return 'rejected';
  if (error instanceof LedgerNotReadyError || getLedgerReadinessIssue(error)) return 'not-ready';
  if (detail.name === 'LedgerSigningBusyError' ||
      detail.name === 'TransportRaceCondition' || detail.id === 'TransportRaceCondition' ||
      detail.name === 'TransportLocked' || detail.id === 'TransportLocked' ||
      /\b(?:ledger|device|transport) (?:is )?busy\b/i.test(message)) return 'busy';
  if (/^(?:Ledger HID read timed out|Desktop Ledger (?:sign-block|cache-block) response timed out)$/.test(message)) return 'timed-out';
  return 'failed';
}

function ledgerReadinessMessage(issue: 'locked' | 'app-not-open'): string {
  return issue === 'locked'
    ? 'Ledger locked. Unlock your Ledger, open the Nano app, then click Reconnect.'
    : 'Nano app is not open on your Ledger. Open the Nano app, then click Reconnect.';
}

// This app uses Web Bluetooth, rather than experimental WebUSB, on Android browsers.
export function isAndroidBrowser(userAgent: string): boolean {
  return /\bAndroid\b/i.test(userAgent || '');
}

const zeroBlock = '0000000000000000000000000000000000000000000000000000000000000000';

@Injectable()
export class LedgerService {
  walletPrefix = `44'/165'/`;

  waitTimeout = 30000;
  pollInterval = 5000;

  pollingLedger = false;
  // Status probes and cache/sign APDUs must never overlap on a BLE transport.
  private statusCheckInFlight: Promise<void> | null = null;
  private signingSessionActive = false;

  ledger: LedgerData = {
    status: LedgerStatus.NOT_CONNECTED,
    nano: null,
    transport: null,
  };

  private desktopUsbModel: LedgerUsbModel | null = null;

  get connectedDeviceModel(): LedgerUsbModel | null {
    if (this.transportMode === 'Bluetooth') return 'nanoX';
    // Electron's native HID handle lives in a worker, not in ledger.transport.
    if (this.usesDesktopUsb) return this.desktopUsbModel;
    return identifyLedgerUsbModel(this.ledger?.transport);
  }

  // isDesktop = true;
  isDesktop = environment.desktop;
  readonly isAndroidWeb = !this.isDesktop && typeof navigator !== 'undefined' && isAndroidBrowser(navigator.userAgent);
  // WalletService supplies the expected account without injecting it here (avoids a service cycle).
  configuredWalletAccount: (() => { index: number; id: string } | null) | null = null;
  // The wallet layer may remember the model of the device that has *passed*
  // account verification; a different-seed Ledger must never update this hint.
  onVerifiedDeviceModel: ((model: LedgerUsbModel) => void) | null = null;
  // The explicit setup screen may select a different physical device.
  configuringWallet = false;

  async verifyConnectedWallet(): Promise<void> {
    if (this.configuringWallet) return;
    const expected = this.configuredWalletAccount?.();
    if (!expected) return;
    const account = await this.getLedgerAccount(expected.index);
    if (account.address.replace(/^xrb_/, 'nano_') !== expected.id) {
      throw new Error('Ledger does not match the configured wallet.');
    }
    const deviceModel = this.connectedDeviceModel;
    if (deviceModel) this.onVerifiedDeviceModel?.(deviceModel);
  }

  private reportWalletMismatch(): void {
    const message = 'Ledger does not match the configured wallet.';
    this.resetLedger();
    this.ledger.status = LedgerStatus.NOT_CONNECTED;
    this.ledgerStatus$.next({ status: this.ledger.status, statusText: message });
    this.notifications.sendWarning(message, { identifier: 'ledger-wallet-mismatch', length: 10000 });
  }

  // Browser USB/HID selection can be dismissed by the user without a
  // transport error. Setup must not show a misleading connection failure.
  lastUsbSelectionCancelled = false;
  lastBluetoothSelectionCancelled = false;

  queryingDesktopLedger = false;
  private desktopRequestId = 0;
  private bluetoothConnecting = false;
  private bluetoothGeneration = 0;
  // WebUSB/WebHID connects must not overlap, including calls from other views.
  // resetLedger() is synchronous for callers, but its close is asynchronous.
  private usbConnectionInFlight: Promise<any> | null = null;
  private usbClosePending: Promise<void> = Promise.resolve();
  private usbGeneration = 0;
  private pendingReconnectNotified = false;
  // Human-readable pairing advice for the Configure Wallet flow (not a raw native error).
  bluetoothErrorMessage = '';

  // Incoming funds remain pending on the network until the Ledger can sign.
  // Show a single persistent instruction instead of a toast per WebSocket block.
  notifyPendingReconnect(): void {
    if (this.pendingReconnectNotified) return;
    this.pendingReconnectNotified = true;
    this.notifications.sendWarning(
      'Incoming Ӿ is waiting. Unlock your Ledger, open the Nano app, then click Reconnect to receive it.',
      { identifier: 'ledger-pending-reconnect', length: 0 }
    );
  }

  clearPendingReconnect(): void {
    if (!this.pendingReconnectNotified) return;
    this.pendingReconnectNotified = false;
    this.notifications.removeNotification('ledger-pending-reconnect');
  }

  // These errors indicate that the Nano app is unavailable, not a denied payment.
  isUnavailableError(err: any): boolean {
    if (this.ledger.status !== LedgerStatus.READY || err instanceof LedgerNotReadyError) return true;
    const message = String((err && err.message) || err || '');
    return getLedgerReadinessIssue(err) !== null ||
      /Cannot read properties of null \(reading '(?:cacheBlock|signBlock)'\)/i.test(message);
  }

  handleUnavailableReceive(): void {
    if (this.ledger.status === LedgerStatus.READY) {
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
      this.ledgerStatus$.next({
        status: LedgerStatus.NOT_CONNECTED,
        statusText: 'Ledger is not ready. Unlock it, open the Nano app and reconnect.'
      });
    }
    this.notifyPendingReconnect();
  }

  private async requireReadyForSigning(): Promise<void> {
    if (this.configuringWallet) throw new LedgerNotReadyError();
    if (this.ledger.status !== LedgerStatus.READY) {
      await this.loadLedger(true);
    }
    if (this.ledger.status !== LedgerStatus.READY) throw new LedgerNotReadyError();
  }

  get usesMacWebHid(): boolean {
    return this.isDesktop && typeof window !== 'undefined' && window.naultDesktop?.ledgerUsbMode === 'webhid';
  }

  get usesDesktopUsb() {
    return this.isDesktop && !this.usesMacWebHid && this.transportMode !== 'Bluetooth';
  }

  private get usesBrowserUsb(): boolean {
    return !this.usesDesktopUsb && this.transportMode !== 'Bluetooth';
  }

  supportsWebHID = false;
  supportsWebUSB = false;
  supportsBluetooth = false;
  supportsUSB = false;

  transportMode: 'USB' | 'HID' | 'Bluetooth' = 'USB';
  DynamicTransport: typeof TransportUSB | typeof TransportHID | typeof TransportBLE = TransportUSB;

  ledgerStatus$: Subject<{ status: string, statusText: string }> = new Subject();
  desktopMessage$ = new Subject();

  constructor(private api: ApiService,
              private desktop: DesktopService,
              private notifications: NotificationService,
              private appSettings: AppSettingsService) {
    if (this.isDesktop) {
      this.configureDesktop();
    } else {
      this.checkBrowserSupport().then(() => {
        // Android web builds always use Bluetooth when available; never fall back to USB.
        if (this.supportsBluetooth && (this.isAndroidWeb || appSettings.getAppSetting('ledgerReconnect') === 'bluetooth')) {
          this.enableBluetoothMode(true);
        }
      });
    }
  }

  // Scraps binding to any existing transport/nano object
  resetLedger() {
    this.desktopUsbModel = null;
    const transport = this.ledger.transport;
    this.ledger.transport = null;
    this.ledger.nano = null;
    this.pollingLedger = false;
    this.bluetoothGeneration++;
    this.usbGeneration = (this.usbGeneration || 0) + 1;
    if (transport) {
      if (this.usesBrowserUsb || this.usesMacWebHid) {
        // Keep close operations ordered. The next USB open waits for the
        // previous browser interface release instead of racing with it.
        const previousClose = this.usbClosePending || Promise.resolve();
        this.usbClosePending = previousClose.then(() => transport.close()).then(
          () => {}, () => {}
        );
      } else {
        // Preserve the existing immediate close for Bluetooth and Electron.
        Promise.resolve(transport.close()).catch(() => {});
      }
    }
  }

  /**
   * Prepare the main listener for events from the desktop client.
   * Dispatches new messages via the main Observables
   */
  configureDesktop() {
    this.desktop.connect();
    this.desktop.on('ledger', (event, message) => {
      if (!message || !message.event || !this.usesDesktopUsb) return;
      switch (message.event) {
        case 'ledger-status':
          // Trust only known non-secret model values from the main process.
          // Never overwrite the saved wallet until its address has been checked.
          const model: unknown = message.data.deviceModel;
          this.desktopUsbModel = message.data.status === LedgerStatus.READY &&
            (model === 'nanoS' || model === 'nanoSPlus' || model === 'nanoX')
            ? model : null;
          if (message.data.status === LedgerStatus.READY && !this.configuringWallet) {
            // Desktop USB also requires device/account matching before exposing READY.
            this.ledger.status = LedgerStatus.NOT_CONNECTED;
            void this.verifyConnectedWallet().then(() => {
              this.ledger.status = LedgerStatus.READY;
              this.ledgerStatus$.next({ status: LedgerStatus.READY, statusText: message.data.statusText });
            }).catch((error) => {
              if ((error as Error)?.message === 'Ledger does not match the configured wallet.') {
                this.reportWalletMismatch();
              } else {
                this.ledger.status = LedgerStatus.NOT_CONNECTED;
                this.ledgerStatus$.next({ status: this.ledger.status, statusText: String(error) });
              }
            });
          } else {
            this.ledger.status = message.data.status;
            this.ledgerStatus$.next({ status: message.data.status, statusText: message.data.statusText });
          }
          break;

        case 'account-details':
        case 'cache-block':
        case 'sign-block':
          this.desktopMessage$.next(message);
          break;
      }
    });
    if (this.usesMacWebHid) {
      // Only WebHID is permitted on macOS Desktop; never fall back to WebUSB/native.
      this.transportMode = 'HID';
      this.DynamicTransport = TransportHID;
      TransportHID.isSupported().then(supported => {
        this.supportsWebHID = supported;
        this.supportsUSB = supported;
      });
    } else {
      this.supportsUSB = true;
    }
    TransportBLE.isSupported().then(supported => {
      this.supportsBluetooth = supported;
      if (supported && this.appSettings.getAppSetting('ledgerReconnect') === 'bluetooth') {
        this.enableBluetoothMode(true);
      }
    });
  }

  /**
   * Check which transport protocols are supported by the browser
   */
  async checkBrowserSupport() {
    await Promise.all([
      TransportHID.isSupported().then(supported => this.supportsWebHID = supported),
      TransportUSB.isSupported().then(supported => this.supportsWebUSB = supported),
      TransportBLE.isSupported().then(supported => this.supportsBluetooth = supported),
    ]);
    this.supportsUSB = !this.isAndroidWeb && (this.supportsWebHID || this.supportsWebUSB);
  }

  /**
   * Detect the optimal USB transport protocol for the current browser and OS
   */
  detectUsbTransport() {
    if (this.usesMacWebHid) {
      this.transportMode = 'HID';
      this.DynamicTransport = TransportHID;
    } else if (this.supportsWebUSB) {
      // Prefer WebUSB
      this.transportMode = 'USB';
      this.DynamicTransport = TransportUSB;
    } else if (this.supportsWebHID) {
      // Fallback to WebHID
      this.transportMode = 'HID';
      this.DynamicTransport = TransportHID;
    } else {
      // No supported browser USB transport (U2F has been retired).
      // The UI disables USB; loadLedger() must not open the fallback.
      this.transportMode = 'USB';
      this.DynamicTransport = TransportUSB;
    }
  }

  /**
   * Enable or disable bluetooth communication, if supported
   * @param enabled   The bluetooth enabled state
   */
  enableBluetoothMode(enabled: boolean) {
    // Disallow accidental USB selection from old wallet state or indirect UI paths.
    if (this.isAndroidWeb && !enabled) return;
    // A Bluetooth app/pairing error belongs to that transport session only.
    // Never show it after the user explicitly switches back to USB.
    this.bluetoothErrorMessage = '';
    if ((this.transportMode === 'Bluetooth') !== enabled) {
      this.resetLedger();
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
      if (this.isDesktop && !this.usesMacWebHid) this.desktop.send('ledger', { event: 'disconnect' });
    }
    if (this.supportsBluetooth && enabled) {
      this.transportMode = 'Bluetooth';
      this.DynamicTransport = TransportBLE;
      // Remember an explicit Bluetooth selection even if first-time pairing
      // fails. Otherwise restarting Nault silently falls back to native USB,
      // and clicking Reconnect reports the misleading "NoDevice" error.
      if (this.isDesktop) this.appSettings.setAppSetting('ledgerReconnect', 'bluetooth');
    } else {
      this.detectUsbTransport();
      // An explicit switch back to USB must also update the saved mode.
      if (this.isDesktop && !enabled) this.appSettings.setAppSetting('ledgerReconnect', 'usb');
    }
  }

  /**
   * Get the next response coming from the desktop client for a specific event/filter
   * @param eventType
   * @param {any} filterFn
   * @returns {Promise<any>}
   */
  // Correlate replies with commands, not just account indices: background HID
  // polls and late replies from a previous command must never resolve a new one.
  // Unlike account/status probes, hardware confirmations (including address
  // display) wait for explicit device approval/refusal, transport failure or
  // disconnection, without a deadline.
  async getDesktopResponse(eventType: string, requestId: number, showOnScreen = false): Promise<any> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let subscription: { unsubscribe(): void } | null = null;
      // A human may spend minutes reviewing a block or displayed address.
      // Only ordinary background account/status reads retain a 45-second limit.
      // Genuine USB worker failures still report through IPC.
      const awaitingHardwareDecision = eventType === 'sign-block' || eventType === 'cache-block' ||
        (eventType === 'account-details' && showOnScreen);
      const timeout = awaitingHardwareDecision ? null : setTimeout(() => {
        if (settled) return;
        settled = true;
        subscription?.unsubscribe();
        reject(new Error('Desktop Ledger ' + eventType + ' response timed out'));
      }, 45000);
      const clearDeadline = () => {
        if (timeout !== null) clearTimeout(timeout);
      };

      subscription = this.desktopMessage$.subscribe((response: any) => {
        if (settled || response?.event !== eventType ||
            response.data?.requestId !== requestId) return;
        settled = true;
        clearDeadline();
        subscription?.unsubscribe();
        if (response.data.error === true) {
          const error = new Error(String(response.data.errorMessage || 'Ledger command failed')) as Error & { statusCode?: number };
          // Only APDU status codes, never native errors or HID identifiers.
          if (Number.isInteger(response.data.statusCode) &&
              response.data.statusCode >= 0 && response.data.statusCode <= 0xffff) {
            error.statusCode = response.data.statusCode;
          }
          reject(error);
        } else {
          resolve(response.data);
        }
      }, error => {
        if (settled) return;
        settled = true;
        clearDeadline();
        subscription?.unsubscribe();
        reject(error);
      });
    });
  }


  async getLedgerAccountDesktop(accountIndex: number, showOnScreen: boolean) {
    if (this.queryingDesktopLedger) {
      throw new Error(`Already querying desktop device, please wait`);
    }
    this.queryingDesktopLedger = true;

    const requestId = ++this.desktopRequestId;
    try {
      if (!this.desktop.send('ledger', { event: 'account-details', data: { accountIndex, showOnScreen, requestId } })) {
        throw new Error('Electron Ledger IPC is unavailable');
      }
      const details = await this.getDesktopResponse('account-details', requestId, showOnScreen);
      this.queryingDesktopLedger = false;

      return details;
    } catch (err) {
      this.queryingDesktopLedger = false;
      throw err;
    }
  }

  async updateCacheDesktop(accountIndex: number, cacheData: unknown, signature: string) {
    if (this.queryingDesktopLedger) {
      throw new Error(`Already querying desktop device, please wait`);
    }
    this.queryingDesktopLedger = true;

    const requestId = ++this.desktopRequestId;
    try {
      if (!this.desktop.send('ledger', { event: 'cache-block', data: { accountIndex, cacheData, signature, requestId } })) {
        throw new Error('Electron Ledger IPC is unavailable');
      }
      const details = await this.getDesktopResponse('cache-block', requestId);
      this.queryingDesktopLedger = false;

      return details;
    } catch (err) {
      this.queryingDesktopLedger = false;
      throw err; // Preserve the structured APDU refusal classification.
    }
  }

  async signBlockDesktop(accountIndex: number, blockData: unknown) {
    if (this.queryingDesktopLedger) {
      throw new Error(`Already querying desktop device, please wait`);
    }
    this.queryingDesktopLedger = true;

    const requestId = ++this.desktopRequestId;
    try {
      if (!this.desktop.send('ledger', { event: 'sign-block', data: { accountIndex, blockData, requestId } })) {
        throw new Error('Electron Ledger IPC is unavailable');
      }
      const details = await this.getDesktopResponse('sign-block', requestId);
      this.queryingDesktopLedger = false;

      return details;
    } catch (err) {
      this.queryingDesktopLedger = false;
      throw err; // Do not erase statusCode (notably the user's 0x6985 refusal).
    }
  }

  async loadTransport() {
    const browserUsb = this.usesBrowserUsb;
    const generation = this.usbGeneration || 0;
    // A macOS request must start during the user's click; opening the selected
    // device still waits for the previous USB interface to close.
    let selected: Parameters<typeof TransportHID.open>[0] | undefined;
    if (this.usesMacWebHid && browserUsb) {
      const hid = (navigator as Navigator & {
        hid?: { requestDevice(options: { filters: { vendorId: number; usagePage: number }[] }): Promise<Parameters<typeof TransportHID.open>[0][]> };
      }).hid;
      if (!hid) throw new Error('WebHID is unavailable');
      const devices = await hid.requestDevice({ filters: [{ vendorId: 0x2c97, usagePage: 0xffa0 }] });
      if (devices.length !== 1) {
        const error = new Error('Ledger selection cancelled');
        error.name = 'TransportOpenUserCancelled';
        throw error;
      }
      selected = devices[0];
      if (selected.vendorId !== 0x2c97) throw new Error('Unrecognized Ledger device');
    }
    if (browserUsb) {
      await (this.usbClosePending || Promise.resolve());
      if (generation !== (this.usbGeneration || 0) || this.transportMode === 'Bluetooth') {
        throw new Error('USB connection cancelled');
      }
    }
    const trans = selected ? await TransportHID.open(selected) : await this.DynamicTransport.create(3000, this.waitTimeout);
    if (browserUsb && (generation !== (this.usbGeneration || 0) || this.transportMode === 'Bluetooth')) {
      // A reset or transport switch happened while Chromium was opening the
      // interface. Never publish a stale transport as the active wallet.
      const previousClose = this.usbClosePending || Promise.resolve();
      this.usbClosePending = previousClose.then(() => trans.close()).then(() => {}, () => {});
      await this.usbClosePending;
      throw new Error('USB connection cancelled');
    }
    this.ledger.transport = trans;
    this.ledger.nano = new Nano(trans);
    if (this.usesMacWebHid && browserUsb) {
      trans.on('disconnect', () => {
        if (this.ledger.transport !== trans) return;
        this.resetLedger();
        this.ledger.status = LedgerStatus.NOT_CONNECTED;
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: '' });
      });
    }
    return trans;
  }


  /**
   * Main ledger loading function.  Can be called multiple times to attempt a reconnect.
   * @param {boolean} hideNotifications
   * @returns {Promise<any>}
   */
  async loadLedger(hideNotifications = false, forceBluetoothReconnect = false) {
    // Do not close a live Bluetooth transport during signing or confirmation.
    if (forceBluetoothReconnect && this.signingSessionActive) return false;
    // Share one browser USB connection attempt between manual import,
    // reconnect and readiness checks. BLE and native Electron are unaffected.
    if (this.usesBrowserUsb && !this.isAndroidWeb) {
      if (this.usbConnectionInFlight) return this.usbConnectionInFlight;
      const attempt = this.loadLedgerSession(hideNotifications, forceBluetoothReconnect);
      this.usbConnectionInFlight = attempt;
      try {
        return await attempt;
      } finally {
        if (this.usbConnectionInFlight === attempt) this.usbConnectionInFlight = null;
      }
    }
    return this.loadLedgerSession(hideNotifications, forceBluetoothReconnect);
  }

  private async loadLedgerSession(hideNotifications = false, forceBluetoothReconnect = false) {
    this.lastUsbSelectionCancelled = false;
    this.lastBluetoothSelectionCancelled = false;
    if (this.isAndroidWeb && this.transportMode !== 'Bluetooth') {
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
      this.ledgerStatus$.next({
        status: this.ledger.status,
        statusText: 'USB Ledger connection is disabled on Android. Connect via Bluetooth.'
      });
      return false;
    }
    if (this.transportMode === 'Bluetooth') return this.loadWebBluetooth(hideNotifications, forceBluetoothReconnect);
    // Mac USB is deliberately selected by a user action, never on a background
    // readiness check. Release a stale session before choosing a new one.
    if (this.usesMacWebHid && (!this.ledger.transport || this.ledger.status !== LedgerStatus.READY)) {
      const activation = navigator.userActivation;
      if (!activation?.isActive) return false;
      if (this.signingSessionActive) return false;
      if (this.ledger.transport) this.resetLedger();
    }
    return new Promise(async (resolve, reject) => {

      // Only Windows/Linux Desktop use the native HID transport.
      if (this.usesBrowserUsb && !this.supportsWebUSB && !this.supportsWebHID) {
        this.ledger.status = LedgerStatus.NOT_CONNECTED;
        const message = 'USB Ledger connection requires WebUSB or WebHID. Use a supported browser or connect via Bluetooth.';
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: message });
        if (!hideNotifications) this.notifications.sendWarning(message);
        return resolve(false);
      }

      // Desktop is handled completely differently.  Send a message for status instead of setting anything up
      if (this.usesDesktopUsb) {
        if (!this.desktop.send('ledger', { event: 'get-ledger-status', data: { bluetooth: this.transportMode === 'Bluetooth' } })) {
          reject(new Error(`Electron\'s IPC was not loaded`));
        }

        // Any response will be handled by the configureDesktop() function, which pipes responses into this observable
        const sub = this.ledgerStatus$.subscribe(newStatus => {
          if (newStatus.status === LedgerStatus.READY) {
            resolve(true);
          } else if (newStatus.statusText.includes('No compatible USB Bluetooth 4.0 device found') || newStatus.statusText.includes('Could not start scanning')) {
            this.supportsBluetooth = false;
            reject(newStatus.statusText);
          } else {
            reject(new Error(newStatus.statusText || `Unable to load desktop Ledger device`));
          }
          sub.unsubscribe();
        }, reject);
        return;
      }

      if (!this.ledger.transport) {

        // If in USB mode, detect best transport option
        if (this.transportMode !== 'Bluetooth') {
          this.detectUsbTransport();
          this.appSettings.setAppSetting('ledgerReconnect', 'usb');
        } else {
          this.appSettings.setAppSetting('ledgerReconnect', 'bluetooth');
        }

        const openingGeneration = this.usbGeneration;
        try {
          await this.loadTransport();
        } catch (err) {
          if (this.usesMacWebHid && openingGeneration !== this.usbGeneration) return resolve(false);
          const detail = ledgerErrorFields(err);
          // Ledger WebUSB/WebHID wraps a dismissed browser picker in this error.
          this.lastUsbSelectionCancelled = detail.name === 'TransportOpenUserCancelled';
          if (!this.lastUsbSelectionCancelled) {
            recordLedgerConnectionCause(err);
            recordDiagnostic('ledger-transport-failed');
            console.log(`Error loading ${this.transportMode} transport `, err);
            this.ledger.status = LedgerStatus.NOT_CONNECTED;
            this.ledgerStatus$.next({ status: this.ledger.status, statusText: `Unable to load Ledger transport: ${detail.message || err}` });
            if (!hideNotifications) {
              this.notifications.sendWarning(`Ledger connection failed. Make sure your Ledger is unlocked.  Restart the nano app on your Ledger if the error persists`);
            }
          }
          this.resetLedger();
          resolve(false);
        }
      }

      if (!this.ledger.transport || !this.ledger.nano) {
        return resolve(false);
      }

      const usbGeneration = this.usbGeneration;
      const isCurrent = () => !this.usesMacWebHid || usbGeneration === this.usbGeneration;
      let resolved = false;

      // Set up a timeout when things are not ready
      setTimeout(() => {
        if (resolved || !isCurrent()) return;
        if (this.usesMacWebHid) this.resetLedger();
        recordDiagnostic('ledger-timeout');
        console.log(`Timeout expired, sending not connected`);
        this.ledger.status = LedgerStatus.NOT_CONNECTED;
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: `Unable to detect Nano Ledger application (Timeout)` });
        if (!hideNotifications) {
          this.notifications.sendWarning(`Unable to connect to the Ledger device.  Make sure it is unlocked and the nano application is open`);
        }
        resolved = true;
        return resolve(false);
      }, 10000);

      // Try to load the app config
      try {
        const ledgerConfig = await this.ledger.nano.getAppConfiguration();
        if (!isCurrent()) return resolve(false);
        resolved = true;

        if (!ledgerConfig) return resolve(false);
      } catch (err) {
        if (!isCurrent()) return resolve(false);
        const detail = ledgerErrorFields(err);
        recordLedgerConnectionCause(err);
        recordDiagnostic('ledger-app-config-failed');
        console.log(`App config error: `, err);
        this.ledger.status = LedgerStatus.NOT_CONNECTED;
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: `Unable to load Nano App configuration: ${detail.message || err}` });
        if (detail.statusText === 'HALTED') {
          this.resetLedger();
        }
        if (!hideNotifications && !resolved) {
          this.notifications.sendWarning(`Unable to connect to the Ledger device.  Make sure your Ledger is unlocked.  Restart the nano app on your Ledger if the error persists`);
        }
        resolved = true;
        return resolve(false);
      }

      // Attempt to load account 0 - which confirms the app is unlocked and ready
      try {
        const accountDetails = await this.getLedgerAccount(0);
        if (!isCurrent()) return resolve(false);
        await this.verifyConnectedWallet();
        if (!isCurrent()) return resolve(false);
        this.ledger.status = LedgerStatus.READY;
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: `Nano Ledger application connected` });

        if (!this.pollingLedger) {
          this.pollingLedger = true;
          this.pollLedgerStatus();
        }
      } catch (err) {
        if (!isCurrent()) return resolve(false);
        if ((err as Error)?.message === 'Ledger does not match the configured wallet.') {
          this.reportWalletMismatch();
          return resolve(false);
        }
        // Reading the first account is the actual USB readiness check. A
        // failed address read must not resolve successfully or start scanning
        // accounts on a transport that isn't ready yet.
        recordLedgerConnectionCause(err);
        console.log('Error on account details: ', err);
        const readinessIssue = getLedgerReadinessIssue(err);
        this.ledger.status = readinessIssue === 'locked'
          ? LedgerStatus.LOCKED : LedgerStatus.NOT_CONNECTED;
        const message = readinessIssue
          ? ledgerReadinessMessage(readinessIssue)
          : 'Unable to read Ledger account. Check the Nano app and retry the connection.';
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: message });
        if (!hideNotifications) {
          this.notifications.sendWarning(message);
        }
        return resolve(false);
      }

      resolve(true);
    }).catch(err => {
      recordLedgerConnectionCause(err);
      console.log(`error when loading ledger `, err);
      if (!hideNotifications) {
        if (this.isUnavailableError(err)) {
          this.notifications.sendWarning('Ledger unavailable. Unlock your Ledger, open the Nano app, then click Reconnect.', { identifier: 'ledger-connection-help', length: 10000 });
        } else {
          this.notifications.sendWarning(`Error loading Ledger device: ${typeof err === 'string' ? err : err.message}`, { length: 6000 });
        }
      }

      return null;
    });

  }

  private async loadWebBluetooth(hideNotifications: boolean, forceReconnect = false) {
    if (this.bluetoothConnecting || (this.usesMacWebHid && this.usbConnectionInFlight)) return false;
    this.bluetoothErrorMessage = '';
    // Explicit user reconnect always discards the old session, even if Chromium
    // still reports GATT connected after a dropped radio link.
    if (forceReconnect && this.ledger.transport) {
      // Close the previous GATT session before Chromium starts a new one.
      // resetLedger() normally closes in the background; that can race
      // with requestDevice() and the next MTU negotiation.
      const staleTransport = this.ledger.transport;
      this.ledger.transport = null;
      this.ledger.nano = null;
      this.pollingLedger = false;
      this.bluetoothGeneration++;
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
      try {
        await staleTransport.close();
        console.info('[Ledger BLE] previous GATT session closed before reconnect');
      } catch (error) {
        recordDiagnostic('ledger-ble-close-failed');
        console.warn('[Ledger BLE] previous GATT close failed', error);
      }
    }
    // Device selection requires a deliberate click, including after disconnect.
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (!this.ledger.transport && activation && !activation.isActive) {
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
      this.ledgerStatus$.next({ status: this.ledger.status, statusText: 'Click Reconnect to select your Ledger via Bluetooth.' });
      return false;
    }
    // Never reuse a dead GATT session, including when a disconnect event
    // was missed and the UI still reports READY.
    const previous = this.ledger.transport as TransportBLE | null;
    if (previous && (this.ledger.status !== LedgerStatus.READY ||
        !previous.device || !previous.device.gatt || !previous.device.gatt.connected)) {
      this.resetLedger();
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
    }
    this.bluetoothConnecting = true;
    recordDiagnostic('ledger-ble-reconnect-start');
    console.info('[Ledger BLE] reconnect started', { forceReconnect, hadTransport: !!previous });
    const generation = this.bluetoothGeneration;
    const attemptStartedAt = Date.now();
    let timeout;
    let active = true;
    const connect = async () => {
      if (this.usesMacWebHid) {
        await this.usbClosePending;
        if (!active || generation !== this.bluetoothGeneration) throw new Error('Bluetooth connection cancelled');
      }
      if (!this.ledger.transport) {
        console.info('[Ledger BLE] requesting device and opening GATT');
        const transport = await TransportBLE.create(90000, 60000) as TransportBLE;
        recordDiagnostic('ledger-ble-gatt-ready');
        console.info('[Ledger BLE] GATT and MTU ready');
        if (!active || generation !== this.bluetoothGeneration) {
          await transport.close();
          throw new Error('Bluetooth connection cancelled');
        }
        handleLedgerBleControl(transport);
        this.ledger.transport = transport;
        this.ledger.nano = new Nano(transport);
        transport.on('disconnect', () => {
          if (this.ledger.transport !== transport) return;
          this.resetLedger();
          this.ledger.status = LedgerStatus.NOT_CONNECTED;
          this.ledgerStatus$.next({ status: this.ledger.status, statusText: 'Ledger Bluetooth disconnected. Click Reconnect.' });
        });
      }
      console.info('[Ledger BLE] reading Nano app configuration');
      await this.ledger.nano.getAppConfiguration();
      console.info('[Ledger BLE] reading account address');
      await this.ledger.nano.getAddress(this.ledgerPath(0), false);
      await this.verifyConnectedWallet();
      console.info('[Ledger BLE] account address read successfully');
    };
    try {
      await Promise.race([
        connect(),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Bluetooth connection timed out')), 90000); })
      ]);
      if (generation !== this.bluetoothGeneration) return false;
      recordDiagnostic('ledger-ble-reconnect-ok');
      console.info('[Ledger BLE] reconnect successful');
      this.bluetoothErrorMessage = '';
      this.notifications.removeNotification('ledger-connection-help');
      this.appSettings.setAppSetting('ledgerReconnect', 'bluetooth');
      this.ledger.status = LedgerStatus.READY;
      this.ledgerStatus$.next({ status: this.ledger.status, statusText: 'Nano Ledger application connected via Bluetooth' });
      if (!this.pollingLedger) {
        this.pollingLedger = true;
        this.pollLedgerStatus();
      }
      return true;
    } catch (error) {
      recordDiagnostic('ledger-ble-reconnect-failed');
      console.error('[Ledger BLE] reconnect failed', error);
      const failure = ledgerErrorFields(error);
      if (generation !== this.bluetoothGeneration) return false;
      if ((error as Error)?.message === 'Ledger does not match the configured wallet.') {
        this.reportWalletMismatch();
        return false;
      }
      const detail = String(failure.message || error || '');
      const cancelled = failure.name === 'TransportOpenUserCancelled';
      let adapterUnavailable = cancelled &&
        /bluetooth adapter not available|adapter not available|bluetooth unavailable|bluetooth is disabled/i.test(detail);
      // Electron can return the very same cancellation error when its native
      // scan never starts (e.g. the Mac's Bluetooth radio is powered off).
      // Ask the trusted main process whether the user actually chose Cancel.
      // Do this only after requestDevice fails: no awaits before user activation.
      if (cancelled && this.isDesktop && typeof window !== 'undefined' &&
          window.naultDesktop?.takeBluetoothChooserCancellation) {
        try {
          const cancelledAt = await window.naultDesktop.takeBluetoothChooserCancellation();
          // Ignore a stale cancellation from an earlier connection attempt.
          if (typeof cancelledAt !== 'number' || !Number.isFinite(cancelledAt) ||
              cancelledAt < attemptStartedAt || cancelledAt > Date.now()) adapterUnavailable = true;
        } catch {
          // Older/failed IPC must not change the original browser classification.
        }
      }
      if (generation !== this.bluetoothGeneration) return false;
      this.resetLedger();
      const readinessIssue = getLedgerReadinessIssue(error);
      this.ledger.status = readinessIssue === 'locked' ? LedgerStatus.LOCKED : LedgerStatus.NOT_CONNECTED;
      // The PWA has no native chooser report; retain its existing behavior.
      const chooserCancelled = cancelled && !adapterUnavailable;
      if (chooserCancelled) {
        this.lastBluetoothSelectionCancelled = true;
        this.ledgerStatus$.next({ status: this.ledger.status, statusText: '' });
        return false;
      }
      recordLedgerConnectionCause(error);
      const pairingAdvice = 'Ledger Nano X Bluetooth authentication failed. Your device may not be paired correctly. ' +
        'Re-pair it in your computer Bluetooth settings (Linux: bluetoothctl), then click Reconnect.';
      const authenticationFailed = failure.name === 'LedgerBluetoothAuthenticationError' ||
        /pin or key missing|authentication failed/i.test(detail);
      const possiblePairing = failure.name === 'DisconnectedDevice' &&
        /pairing may be missing or invalid/i.test(detail);
      if (readinessIssue) this.bluetoothErrorMessage = ledgerReadinessMessage(readinessIssue);
      else if (authenticationFailed) this.bluetoothErrorMessage = pairingAdvice;
      else if (possiblePairing) this.bluetoothErrorMessage = detail;
      else if (detail === 'Ledger Bluetooth MTU negotiation timed out; reconnect the device' ||
               detail === 'Ledger Bluetooth disconnected during MTU negotiation. Click Reconnect.' ||
               detail === 'Bluetooth connection timed out') {
        // Give the setup panel an actionable timeout message without changing
        // the established no-pairing-advice behavior for a generic disconnect.
        this.bluetoothErrorMessage = `Bluetooth connection failed: ${detail}`;
      }
      if (adapterUnavailable) {
        this.bluetoothErrorMessage = 'Bluetooth unavailable. Check Bluetooth on your computer and Ledger, or choose Reconnect via USB.';
      }
      const message = this.bluetoothErrorMessage || `Bluetooth connection failed: ${detail}`;
      this.ledgerStatus$.next({ status: this.ledger.status, statusText: message });
      if (!hideNotifications) {
        this.notifications.sendWarning(message, readinessIssue
          ? { identifier: 'ledger-connection-help', length: 10000 }
          : undefined);
      }
      return false;
    } finally {
      active = false;
      clearTimeout(timeout);
      this.bluetoothConnecting = false;
    }
  }

  get signingInProgress(): boolean { return this.signingSessionActive; }

  // Reserve the device before awaiting the current status probe. This covers
  // cacheBlock + signBlock as one unit, including failures and user refusal.
  // Never retry a signature or blockchain submission automatically.
  async withSigningSession<T>(operation: () => Promise<T>): Promise<T> {
    if (this.signingSessionActive) throw new LedgerSigningBusyError();
    this.signingSessionActive = true;
    const generation = this.bluetoothGeneration;
    let nativeReserved = false;
    try {
      if (this.statusCheckInFlight) await this.statusCheckInFlight;
      // A disconnect/reconnect while waiting invalidates the pending action.
      if (generation !== this.bluetoothGeneration) throw new LedgerNotReadyError();
      if (this.usesDesktopUsb) {
        await this.desktop.beginLedgerSigning();
        nativeReserved = true;
      }
      if (generation !== this.bluetoothGeneration) throw new LedgerNotReadyError();
      return await operation();
    } finally {
      if (nativeReserved) {
        try { await this.desktop.endLedgerSigning(); } catch (error) {
          console.warn('Unable to release native Ledger signing reservation', error);
        }
      }
      this.signingSessionActive = false;
    }
  }

  async updateCache(accountIndex: number, blockHash: string) {
    await this.requireReadyForSigning();
    const blockResponse = await this.api.blocksInfo([blockHash]);
    const blockData = blockResponse.blocks[blockHash];
    if (!blockData) throw new Error(`Unable to load block data`);
    blockData.contents = JSON.parse(blockData.contents);

    const cacheData = {
      representative: blockData.contents.representative,
      balance: blockData.contents.balance,
      previousBlock: blockData.contents.previous === zeroBlock ? null : blockData.contents.previous,
      sourceBlock: blockData.contents.link,
    };

    if (this.usesDesktopUsb) {
      return await this.updateCacheDesktop(accountIndex, cacheData, blockData.contents.signature);
    } else {
      return await this.ledger.nano.cacheBlock(this.ledgerPath(accountIndex), cacheData, blockData.contents.signature);
    }
  }

  async updateCacheOffline(accountIndex: number, blockData: {representative: string; balance: string; previous: string; link: string; signature: string}) {
    await this.requireReadyForSigning();

    const cacheData = {
      representative: blockData.representative,
      balance: blockData.balance,
      previousBlock: blockData.previous === zeroBlock ? null : blockData.previous,
      sourceBlock: blockData.link,
    };

    if (this.usesDesktopUsb) {
      return await this.updateCacheDesktop(accountIndex, cacheData, blockData.signature);
    } else {
      return await this.ledger.nano.cacheBlock(this.ledgerPath(accountIndex), cacheData, blockData.signature);
    }
  }

  async signBlock(accountIndex: number, blockData: any) {
    await this.requireReadyForSigning();
    if (this.usesDesktopUsb) {
      return await this.signBlockDesktop(accountIndex, blockData);
    } else {
      return await this.ledger.nano.signBlock(this.ledgerPath(accountIndex), blockData);
    }
  }

  ledgerPath(accountIndex: number) {
    return `${this.walletPrefix}${accountIndex}'`;
  }

  async getLedgerAccountWeb(accountIndex: number, showOnScreen = false) {
    try {
      return await this.ledger.nano.getAddress(this.ledgerPath(accountIndex), showOnScreen);
    } catch (err) {
      throw err;
    }
  }

  async getLedgerAccount(accountIndex: number, showOnScreen = false) {
    if (this.usesDesktopUsb) {
      if (showOnScreen) {
        // Address confirmation needs the same exclusive USB/HID reservation as
        // transaction signing: pause renderer + native health probes and keep
        // the worker's HID read alive until the user approves or rejects.
        // A second user action must not replace the pending device request.
        return await this.withSigningSession(() => this.getLedgerAccountDesktop(accountIndex, true));
      }
      return await this.getLedgerAccountDesktop(accountIndex, false);
    } else {
      if (this.usesMacWebHid && this.transportMode !== 'Bluetooth' && showOnScreen) {
        return await this.withSigningSession(() => this.getLedgerAccountWeb(accountIndex, true));
      }
      return await this.getLedgerAccountWeb(accountIndex, showOnScreen);
    }
  }

  pollLedgerStatus() {
    if (!this.pollingLedger) return;
    const generation = this.bluetoothGeneration;
    setTimeout(async () => {
      if (!this.pollingLedger || generation !== this.bluetoothGeneration) return;
      await this.checkLedgerStatus();
      if (generation !== this.bluetoothGeneration) return;
      this.pollLedgerStatus();
    }, this.pollInterval);
  }

  async checkLedgerStatus(): Promise<void> {
    if (this.signingSessionActive || this.ledger.status !== LedgerStatus.READY) return;
    if (this.statusCheckInFlight) return this.statusCheckInFlight;
    const pending = this.checkLedgerStatusOnce();
    this.statusCheckInFlight = pending;
    try {
      await pending;
    } finally {
      if (this.statusCheckInFlight === pending) this.statusCheckInFlight = null;
    }
  }

  private async checkLedgerStatusOnce(): Promise<void> {
    const generation = this.bluetoothGeneration;
    let statusText = '';
    try {
      const accountDetails = await this.getLedgerAccount(0);
      if (this.configuringWallet) return;
      await this.verifyConnectedWallet();
      if (generation !== this.bluetoothGeneration) return;
      this.ledger.status = LedgerStatus.READY;
    } catch (err) {
      if (generation !== this.bluetoothGeneration) return;
      const failure = ledgerErrorFields(err);
      // App methods hold TransportLocked throughout device confirmation;
      // exchange-level contention uses TransportRaceCondition. Neither means
      // the device disconnected: resetting here interrupts the pending signature.
      if (failure.name === 'TransportRaceCondition' || failure.id === 'TransportRaceCondition' ||
          failure.id === 'TransportLocked') return;
      if ((err as Error)?.message === 'Ledger does not match the configured wallet.') {
        this.reportWalletMismatch();
        return;
      }
      recordDiagnostic('ledger-status-failed');
      console.log('Check ledger status failed ', JSON.stringify(err));
      const readinessIssue = getLedgerReadinessIssue(err);
      if (failure.statusCode === STATUS_CODES.SECURITY_STATUS_NOT_SATISFIED || readinessIssue === 'locked') {
        this.ledger.status = LedgerStatus.LOCKED;
      } else {
        this.ledger.status = LedgerStatus.NOT_CONNECTED;
      }
      if (readinessIssue) {
        statusText = ledgerReadinessMessage(readinessIssue);
        this.notifications.sendWarning(statusText, { identifier: 'ledger-connection-help', length: 10000 });
      }
      this.pollingLedger = false;
      this.resetLedger();
    }

    this.ledgerStatus$.next({ status: this.ledger.status, statusText });
  }



}
