import { LegacyPassword } from '../legacy-password.component';
import { recordDiagnostic, snapshotForBluetoothReset } from '../../services/diagnostic-report';
import { Component, ElementRef, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import {WalletService} from '../../services/wallet.service';
import {NotificationService} from '../../services/notification.service';
import {localizeNotificationMessage} from '../../services/notification-message';
import {LedgerService, LedgerStatus} from '../../services/ledger.service';
import {AppSettingsService} from '../../services/app-settings.service';
import {PowService} from '../../services/pow.service';
import {DeviceUnlockService} from '../../services/device-unlock.service';

@Component({
    selector: 'app-wallet-widget',
    templateUrl: './wallet-widget.component.html',
    styleUrls: ['./wallet-widget.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class WalletWidgetComponent implements OnInit {
  migration = new LegacyPassword();
  private readonly translocoService = inject(TranslocoService);
  readonly deviceUnlock = inject(DeviceUnlockService);
  deviceUnlockSupported = false;
  deviceUnlockBusy = false;
  passwordUnlockBusy = false;

  wallet = this.walletService.wallet;

  // The service owns the current connection status. The event stream adds
  // diagnostic text, but can lag a synchronous transport reset made by the
  // wallet setup screen; never render a stale READY status from that stream.
  private lastReportedLedgerStatus = {
    status: 'not-connected',
    statusText: '',
  };

  get ledgerStatus(): { status: string; statusText: string } {
    const status = this.ledgerService.ledger.status;
    return {
      status,
      statusText: this.lastReportedLedgerStatus.status === status
        ? this.lastReportedLedgerStatus.statusText
        : '',
    };
  }
  // Keep the raw status text for transport/reset decisions; localize only
  // the warning rendered in the sidebar, just as for setup hints and toasts.
  get localizedLedgerStatusText(): string {
    return localizeNotificationMessage(
      this.ledgerStatus.statusText,
      (key, params) => this.translocoService.translate(key, params)
    );
  }

  powAlert = false;

  unlockPassword = '';

  modal: any = null;
  private unlockModalOpen = false;
  mayAttemptUnlock = true;
  timeoutIdAllowingUnlock: any = null;

  constructor(
    public walletService: WalletService,
    private notificationService: NotificationService,
    public ledgerService: LedgerService,
    public settings: AppSettingsService,
    private powService: PowService) { }

  // The PWA is not Electron: choose its reconnect label from the transport,
  // not from isDesktop. In particular, ChromeOS PWAs can use WebUSB/WebHID
  // with a Nano S Plus, which has no Bluetooth radio.
  get reconnectTransportTranslationKey(): string {
    return this.ledgerService.transportMode === 'Bluetooth'
      ? 'ui-ledger.reconnect-via-bluetooth'
      : 'ui-ledger.reconnect-via-usb';
  }

  @ViewChild('passwordInput') passwordInput!: ElementRef<HTMLInputElement>;

  ngOnInit() {
    void this.deviceUnlock.isSupported().then(supported => this.deviceUnlockSupported = supported);
    const UIkit = (window as any).UIkit;
    const modal = UIkit.modal(document.getElementById('unlock-wallet-modal'));
    UIkit.util.on('#unlock-wallet-modal', 'hide', () => {
      this.migration = new LegacyPassword();
    });
    UIkit.util.on('#unlock-wallet-modal', 'hidden', () => {
      this.onModalHidden();
    });
    this.modal = modal;

    this.ledgerService.ledgerStatus$.subscribe((ledgerStatus) => {
      this.lastReportedLedgerStatus = ledgerStatus;
    });

    // Detect if a PoW is taking too long and alert
    this.powService.powAlert$.subscribe(async shouldAlert => {
      if (shouldAlert) {
        this.powAlert = true;
      } else {
        this.powAlert = false;
      }
    });

    this.walletService.wallet.unlockModalRequested$.subscribe(async wasRequested => {
      if (wasRequested === true) {
        this.showModal();
      }
    });
  }

  showModal() {
    if (this.unlockModalOpen) return;
    this.unlockModalOpen = true;
    // A transient failure at startup must not hide an enrolled wallet forever.
    if (!this.deviceUnlockSupported && this.deviceUnlock.has('wallet')) {
      void this.deviceUnlock.isSupported().then(supported => this.deviceUnlockSupported = supported);
    }
    this.unlockPassword = '';
    this.modal.show();
    // Try the enrolled passkey once per opening, just like startup. Do not
    // wait for a capability probe: unlock() checks support itself.
    if (this.deviceUnlock.has('wallet')) {
      void this.unlockWalletWithDevice();
    }
  }

  onModalHidden() {
    this.unlockModalOpen = false;
    this.migration = new LegacyPassword();
    this.unlockPassword = '';
    this.walletService.wallet.unlockModalRequested$.next(false);
  }

  async lockWallet() {
    if (this.wallet.type === 'ledger') {
      return; // No need to lock a ledger wallet, no password saved
    }
    if (!this.wallet.password) {
      return this.notificationService.sendWarning(this.translocoService.translate('ui-notifications.wallet-password-required'));
    }
    const locked = await this.walletService.lockWallet();
    if (locked) {
      this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.wallet-locked'));
    } else {
      this.notificationService.sendError(this.translocoService.translate('ui-notifications.wallet-lock-failed'));
    }
  }

  // Reconnect the existing wallet using either available transport on Electron
  // or a Chromium PWA. This is not a request to import another hardware wallet.
  get canReconnectUsb(): boolean {
    return !this.ledgerService.isAndroidWeb && this.ledgerService.supportsUSB;
  }

  get canReconnectBluetooth(): boolean {
    // The browser's Bluetooth support does not mean that the saved Ledger has
    // a radio. Unknown/legacy wallet models retain a choice of transports.
    const model = this.walletService.wallet.ledgerDeviceModel;
    return this.ledgerService.supportsBluetooth &&
      model !== 'nanoSPlus' && model !== 'nanoS';
  }

  async reconnectUsb() {
    if (!this.canReconnectUsb || this.ledgerService.signingInProgress) return;
    // Switching transports keeps the current wallet and its account identities.
    this.ledgerService.enableBluetoothMode(false);
    await this.reloadLedger();
  }

  async reconnectBluetooth() {
    if (!this.canReconnectBluetooth || this.ledgerService.signingInProgress) return;
    // The click handler must invoke Web Bluetooth without an intervening await:
    // navigator.bluetooth.requestDevice() requires a user gesture in PWAs.
    this.ledgerService.enableBluetoothMode(true);
    await this.reloadLedger();
  }

  private checkingReadyLedger = false;

  async checkReadyLedger() {
    // A READY click is a read-only health check, not a radio/USB reset.
    if (this.checkingReadyLedger || this.ledgerService.signingInProgress ||
        this.ledgerStatus.status !== LedgerStatus.READY) return;
    this.checkingReadyLedger = true;
    try {
      this.notificationService.sendInfo(this.translocoService.translate('ui-notifications.ledger-checking'), { identifier: 'ledger-status', length: 0 });
      await this.ledgerService.checkLedgerStatus();
      if (this.ledgerStatus.status === LedgerStatus.READY && !this.ledgerService.signingInProgress) {
        this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.ledger-connected'));
      }
    } finally {
      this.checkingReadyLedger = false;
      this.notificationService.removeNotification('ledger-status');
    }
  }

  async reloadLedger() {
    if (this.ledgerService.signingInProgress) return;
    recordDiagnostic('ledger-reconnect-requested');
    this.notificationService.sendInfo(this.translocoService.translate('ui-notifications.ledger-checking'), { identifier: 'ledger-status', length: 0 });
    try {
      // An explicit reconnect from the disconnected/locked UI may replace a stale session.
      const connected = await this.ledgerService.loadLedger(false, this.ledgerService.transportMode === 'Bluetooth');
      if (connected === true && this.ledgerStatus.status === LedgerStatus.READY) {
        recordDiagnostic('ledger-reconnect-succeeded');
      } else if (!this.ledgerService.lastUsbSelectionCancelled && !this.ledgerService.lastBluetoothSelectionCancelled) {
        recordDiagnostic('ledger-reconnect-failed');
      }
      this.notificationService.removeNotification('ledger-status');
      if (this.ledgerStatus.status === LedgerStatus.READY) {
        this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.ledger-connected'));
      }
    } catch (err) {
      recordDiagnostic('ledger-reconnect-failed');
      console.log(`Got error when loading ledger! `, err);
      this.notificationService.removeNotification('ledger-status');
      // this.notificationService.sendError(`Unable to load Ledger Device: ${err.message}`);
    }
  }

  /**
   * Chromium/BlueZ may acknowledge BLE notifications but stop dispatching
   * characteristicvaluechanged after a radio reconnect. Recreating the
   * document gives Web Bluetooth a fresh execution context without restarting
   * the native Electron process. This is an explicit recovery action only.
   */
  get canResetBluetoothSession(): boolean {
    return !this.ledgerService.signingInProgress &&
      this.ledgerService.isDesktop &&
      this.ledgerService.transportMode === 'Bluetooth' &&
      this.ledgerStatus.status === LedgerStatus.NOT_CONNECTED &&
      /MTU negotiation timed out|disconnected during MTU negotiation/.test(this.ledgerStatus.statusText || '');
  }

  private resettingBluetoothSession = false;

  async resetBluetoothSession() {
    if (!this.canResetBluetoothSession || this.resettingBluetoothSession) return;
    this.resettingBluetoothSession = true;
    try {
      // The old renderer is about to disappear. Transfer only validated
      // diagnostic events to the main process RAM before explicit recovery.
      const saved = await window.naultDesktop?.saveDiagnosticReload?.(snapshotForBluetoothReset());
      if (saved !== true) {
        this.notificationService.sendWarning(this.translocoService.translate('diagnostic-report.reset-save-failed'));
        return;
      }
      // No automatic retry of pending Ledger signatures or transfers.
      window.location.reload();
    } catch (_) {
      this.notificationService.sendWarning(this.translocoService.translate('diagnostic-report.reset-save-failed'));
    } finally {
      this.resettingBluetoothSession = false;
    }
  }

  allowUnlock(params: any) {
    this.mayAttemptUnlock = true;
    this.timeoutIdAllowingUnlock = null;
    this.unlockPassword = '';

    if (params.focusInputElement === true) {
      setTimeout(() => { this.passwordInput.nativeElement.focus(); }, 10);
    }
  }

  async unlockWallet() {
    const form = this.migration;
    const legacy = this.walletService.isLegacySoftwareWallet();
    const upgradingDevice = this.walletService.needsWalletKdfUpgrade() && this.deviceUnlock.has('wallet');
    if (this.deviceUnlockBusy || !this.mayAttemptUnlock || (legacy && !form.valid(this.unlockPassword))) {
      return;
    }

    this.mayAttemptUnlock = false;
    this.passwordUnlockBusy = true;

    if (this.timeoutIdAllowingUnlock !== null) {
      clearTimeout(this.timeoutIdAllowingUnlock);
    }

    let unlocked = false;
    try {
      unlocked = await this.walletService.unlockWallet(this.unlockPassword, legacy ? form.password : undefined,
        () => form === this.migration);
    } catch {
      this.notificationService.sendError(this.translocoService.translate('ui-notifications.wallet-encryption-failed'));
      return;
    } finally {
      this.passwordUnlockBusy = false;
      this.timeoutIdAllowingUnlock = setTimeout(() => this.allowUnlock({ focusInputElement: form === this.migration }), 500);
    }
    if (form !== this.migration) return;
    if (unlocked) {
      if (upgradingDevice && !this.walletService.needsWalletKdfUpgrade()) {
        this.notificationService.sendWarning(this.translocoService.translate('wallet-security.kdf-upgrade-device-reset'));
      }
      this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.wallet-unlocked'));
      this.modal.hide();
      if (!legacy && this.unlockPassword.trim().length < 12) {
        // eslint-disable-next-line max-len
        this.notificationService.sendWarning(this.translocoService.translate('ui-notifications.wallet-password-weak'));
      }

      if (this.timeoutIdAllowingUnlock !== null) {
        clearTimeout(this.timeoutIdAllowingUnlock);
        this.timeoutIdAllowingUnlock = null;
      }

      this.allowUnlock({ focusInputElement: false });
    } else {
      this.notificationService.sendError(this.translocoService.translate('ui-notifications.wallet-password-incorrect'));
    }
  }

  async unlockWalletWithDevice(): Promise<void> {
    if (this.deviceUnlockBusy || !this.mayAttemptUnlock || !this.wallet.locked ||
        !this.unlockModalOpen || this.walletService.isLegacySoftwareWallet() || !this.deviceUnlock.has('wallet')) return;
    const form = this.migration;
    const binding = this.walletService.getDeviceUnlockBinding();
    if (!binding) return;
    this.deviceUnlockBusy = true;
    try {
      const password = await this.deviceUnlock.unlock('wallet', binding);
      const stillActive = () => this.unlockModalOpen && form === this.migration &&
        binding === this.walletService.getDeviceUnlockBinding();
      if (!stillActive()) return;
      if (!this.wallet.locked || !await this.walletService.unlockWallet(password, undefined, stillActive, true)) {
        throw new Error('Device unlock did not match the current wallet');
      }
      this.modal.hide();
      if (this.walletService.needsWalletKdfUpgrade()) {
        this.notificationService.sendWarning(this.translocoService.translate('wallet-security.kdf-upgrade-password'));
      }
      this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.wallet-unlocked'));
    } catch {
      // Cancellation or unsupported PRF must never bypass the password dialog.
      if (this.unlockModalOpen && form === this.migration) {
        this.notificationService.sendWarning(this.translocoService.translate('device-unlock.failed'));
      }
    } finally {
      this.deviceUnlockBusy = false;
    }
  }

  cancelPow() {
    this.powService.cancelAllPow(true);
  }

}
