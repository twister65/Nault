import { Component, OnDestroy, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { QrCameraAvailabilityService } from '../../services/qr-camera-availability.service';
import { MIN_WALLET_PASSWORD_LENGTH, isStrongWalletPassword, requireEncryptedWalletCiphertext } from '../../services/wallet-encryption';
import {WalletService, NotificationService, RepresentativeService} from '../../services';
import {ActivatedRoute, Router} from '@angular/router';
import { mnemonicToEntropy, mnemonicToSeedHex, validateMnemonic } from '../../services/bip39-browser';
import {LedgerService, LedgerStatus, getLedgerReadinessIssue} from '../../services/ledger.service';
import {localizeNotificationMessage} from '../../services/notification-message';
import {UtilService} from '../../services/util.service';
import { wallet } from 'nanocurrency-web';
import { encodeWalletQr, parseWalletQr, WALLET_QR_PREFIX } from '../../services/wallet-qr-transfer';
import { TranslocoService } from '@jsverse/transloco';

enum panels {
  'landing',
  'import',
  'password',
  'backup',
  'final',
}

const INDEX_MAX = 4294967295; // seed index
const BIP39_WORD_COUNTS = [12, 15, 18, 21, 24];
type MnemonicStatus = 'idle' | 'pending' | 'invalid' | 'valid';

function normalizeRecoveryMnemonic(value: string, bip39: boolean): string {
  const normalized = value.trim().replace(/\s+/g, ' ');
  return bip39 ? normalized : normalized.toLowerCase();
}

function countMnemonicWords(value: string): number {
  return value ? value.split(' ').length : 0;
}

function validRecoveryHex(value: string, expanded = false): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value) || (expanded && /^[0-9a-fA-F]{128}$/.test(value));
}

@Component({
    selector: 'app-configure-wallet',
    templateUrl: './configure-wallet.component.html',
    styleUrls: ['./configure-wallet.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ConfigureWalletComponent implements OnDestroy {
  private destroyed = false;
  panels = panels;
  activePanel = panels.landing;
  wallet = this.walletService.wallet;
  isConfigured = this.walletService.isConfigured;
  isNewWallet = true;
  hasConfirmedBackup = false;
  importSeed = '';
  isExpanded = false;
  keyString = '';

  encryptedBackup = '';
  backupDownloadStarted = false;
  preparingBackup = false;
  private setupBinding: string | null = null;
  creatingNewWallet = false;
  newPassword = '';
  readonly minimumPasswordLength = MIN_WALLET_PASSWORD_LENGTH;
  importSeedModel = '';
  importPrivateKeyModel = '';
  importExpandedKeyModel = '';
  private nanoMnemonic = '';
  private bip39Mnemonic = '';
  private readonly mnemonicChecks = { nano: 0, bip39: 0 };
  private readonly nanoValidation = signal<MnemonicStatus>('idle');
  private readonly bip39Validation = signal<MnemonicStatus>('idle');
  get importSeedMnemonicModel(): string { return this.nanoMnemonic; }
  set importSeedMnemonicModel(value: string) {
    this.nanoMnemonic = value;
    void this.checkImportMnemonic(value, false);
  }
  get importSeedBip39MnemonicModel(): string { return this.bip39Mnemonic; }
  set importSeedBip39MnemonicModel(value: string) {
    this.bip39Mnemonic = value;
    void this.checkImportMnemonic(value, true);
  }
  get nanoWordCount(): number { return countMnemonicWords(normalizeRecoveryMnemonic(this.nanoMnemonic, false)); }
  get bip39WordCount(): number { return countMnemonicWords(normalizeRecoveryMnemonic(this.bip39Mnemonic, true)); }
  get nanoMnemonicStatus(): MnemonicStatus { return this.nanoValidation(); }
  get bip39MnemonicStatus(): MnemonicStatus { return this.bip39Validation(); }

  private async checkImportMnemonic(value: string, bip39: boolean): Promise<void> {
    const kind = bip39 ? 'bip39' : 'nano';
    const revision = ++this.mnemonicChecks[kind];
    const status = bip39 ? this.bip39Validation : this.nanoValidation;
    const mnemonic = normalizeRecoveryMnemonic(value, bip39);
    const count = countMnemonicWords(mnemonic);
    if (!count) { status.set('idle'); return; }
    if (bip39 ? !BIP39_WORD_COUNTS.includes(count) : count !== 24) {
      status.set('invalid');
      return;
    }
    status.set('pending');
    const valid = await validateMnemonic(mnemonic);
    // Ignore stale checks after any further edit, paste or QR import.
    if (revision === this.mnemonicChecks[kind]) status.set(valid ? 'valid' : 'invalid');
  }

  get seedLength(): number { return this.importSeedModel.trim().length; }
  get seedValid(): boolean { return validRecoveryHex(this.importSeedModel.trim()); }
  get privateKeyLength(): number { return this.importPrivateKeyModel.trim().length; }
  get privateKeyValid(): boolean { return validRecoveryHex(this.importPrivateKeyModel.trim()); }
  get expandedKeyLength(): number { return this.importExpandedKeyModel.trim().length; }
  get expandedKeyValid(): boolean { return validRecoveryHex(this.importExpandedKeyModel.trim(), true); }
  maskMnemonic = true;
  maskSecret = true;
  private readonly qrCamera = inject(QrCameraAvailabilityService);
  walletQrBusy = false;

  get canScanImportQr(): boolean {
    return this.qrCamera.available();
  }

  setMnemonicMask(masked: boolean): void {
    if (masked) {
      this.importSeedMnemonicModel = this.importSeedMnemonicModel.replace(/\s+/g, ' ');
      this.importSeedBip39MnemonicModel = this.importSeedBip39MnemonicModel.replace(/\s+/g, ' ');
    }
    this.maskMnemonic = masked;
  }

  // Password inputs strip line breaks. Preserve interior line breaks as
  // spaces when pasting hexadecimal secrets, so an invalid string is not
  // silently transformed into a different valid seed or key.
  pasteRecoveryHex(event: ClipboardEvent, field: 'importSeedModel' | 'importPrivateKeyModel' | 'importExpandedKeyModel'): void {
    const input = event.target as HTMLInputElement;
    const text = event.clipboardData?.getData('text');
    if (!text) return;
    // Insert the text ourselves before clearing; native paste would still be pending.
    event.preventDefault();
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText(text.replace(/\r\n|\r|\n/g, ' '), start, end, 'end');
    this[field] = input.value;
    if (event.isTrusted) void this.clearRecoveryClipboard();
  }

  // Password inputs strip newlines. Preserve word boundaries when pasting
  // a multiline backup, without storing or logging clipboard data.
  pasteMnemonic(event: ClipboardEvent, bip39 = false): void {
    const input = event.target as HTMLInputElement;
    const text = event.clipboardData?.getData('text');
    if (!text) return;
    event.preventDefault();
    const normalized = text.replace(/\s+/g, ' ');
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText(normalized, start, end, 'end');
    if (bip39) this.importSeedBip39MnemonicModel = input.value;
    else this.importSeedMnemonicModel = input.value;
    if (event.isTrusted) void this.clearRecoveryClipboard();
  }

  // Use only the existing clipboard-write capability. Do not read the system
  // clipboard again, retry later, or pass recovery data to a native bridge.
  private async clearRecoveryClipboard(): Promise<void> {
    try {
      await navigator.clipboard.writeText('');
    } catch {
      if (!this.destroyed) {
        this.notifications.sendWarning(this.translocoService.translate('wallet-security.clipboard-clear-failed'));
      }
    }
  }
  importSeedBip39MnemonicIndexModel = '0';
  importSeedBip39MnemonicPasswordModel = '';
  walletPasswordModel = '';
  walletPasswordConfirmModel = '';
  validIndex = true;
  indexMax = INDEX_MAX;

  selectedImportOption = 'seed';

  ledgerStatus = LedgerStatus;
  ledger = this.ledgerService.ledger;
  ledgerSetupInProgress = false;

  constructor(
    private router: ActivatedRoute,
    public walletService: WalletService,
    private notifications: NotificationService,
    private route: Router,
    private ledgerService: LedgerService,
    private util: UtilService,
    private translocoService: TranslocoService) {
    const navigationState = this.route.getCurrentNavigation()?.extras.state;
    if (navigationState?.walletQrReturn === true) {
      this.setPanel(panels.import);
      this.selectedImportOption = 'file';
    } else if (navigationState?.seed) {
      this.activePanel = panels.import;
      this.importSeedModel = navigationState.seed;
      this.isNewWallet = false;
    } else if (navigationState?.key) {
      this.activePanel = panels.import;
      this.importPrivateKeyModel = navigationState.key;
      this.selectedImportOption = 'privateKey';
      this.isNewWallet = false;
    }
  }

  get ledgerReplacementLocked(): boolean {
    return this.walletService.isLocked();
  }

  private canStartLedgerSetup(): boolean {
    if (this.destroyed || this.ledgerSetupInProgress) return false;
    if (!this.ledgerReplacementLocked) return true;
    this.notifications.sendWarning(this.translocoService.translate('wallet-qr.unlock-destination'));
    return false;
  }

  // "Use Ledger" always configures the attached hardware wallet. Reconnect
  // elsewhere in Nault only validates the identity of the stored wallet.
  async connectLedgerByBluetooth() {
    if (!this.canStartLedgerSetup()) return;
    this.ledgerService.enableBluetoothMode(true); // Keep browser user activation.
    await this.importLedgerWallet();
  }

  async connectLedgerByUsb() {
    if (!this.canStartLedgerSetup()) return;
    if (this.ledgerService.isAndroidWeb) return; // Android web uses Bluetooth only.
    const switchingFromBluetooth = this.ledgerService.transportMode === 'Bluetooth';
    this.ledgerService.enableBluetoothMode(false);
    // Switching modes already discards the previous transport. When already
    // using USB, explicitly release the old session to select a new Ledger.
    // Avoid two consecutive asynchronous closes when switching Bluetooth → USB.
    if (!this.ledgerService.isDesktop || this.ledgerService.usesMacWebHid) {
      if (!switchingFromBluetooth) this.ledgerService.resetLedger();
      this.ledger.status = LedgerStatus.NOT_CONNECTED;
      this.ledgerService.ledgerStatus$.next({ status: LedgerStatus.NOT_CONNECTED, statusText: '' });
    }
    await this.importLedgerWallet();
  }

  get bluetoothConnectionHint(): string {
    return localizeNotificationMessage(
      this.ledgerService.bluetoothErrorMessage,
      key => this.translocoService.translate(key)
    );
  }

  async refreshLedgerStatus() {
    if (!this.canStartLedgerSetup()) return;
    this.notifications.sendInfo(this.translocoService.translate('ui-notifications.ledger-checking'),
      { identifier: 'ledger-status', length: 0 });
    try {
      await this.ledgerService.loadLedger(true, this.ledgerService.transportMode === 'Bluetooth');
    } finally {
      this.notifications.removeNotification('ledger-status');
    }
  }

  async importLedgerWallet() {
    // An explicit setup must be singular: overlapping clicks could otherwise
    // close a transport while it is reading or replace the wallet out of order.
    if (!this.canStartLedgerSetup()) return;
    const destinationUnchanged = this.walletService.captureLedgerReplacementGuard();
    const stillAuthorized = () => {
      if (this.destroyed) return false;
      if (destinationUnchanged()) return true;
      this.notifications.sendWarning(this.translocoService.translate(this.ledgerReplacementLocked
        ? 'wallet-qr.unlock-destination' : 'ui-notifications.ledger-replace-failed'));
      return false;
    };
    if (!stillAuthorized()) return;
    this.ledgerSetupInProgress = true;
    // The old configuration stays untouched until the connected hardware has
    // been read and its account list is ready to save.
    const previouslyConfigured = this.isConfigured();
    const storedWallet = localStorage.getItem(this.walletService.storeKey);
    let activating = false;
    let completed = false;

    this.ledgerService.configuringWallet = true;
    this.notifications.sendInfo(this.translocoService.translate('ui-notifications.ledger-checking'),
      { identifier: 'ledger-status', length: 0 });
    try {
      const connected = await this.ledgerService.loadLedger(true, this.ledgerService.transportMode === 'Bluetooth');
      if (!connected || this.ledger.status !== LedgerStatus.READY) {
        if (!this.ledgerService.lastUsbSelectionCancelled && !this.ledgerService.lastBluetoothSelectionCancelled) {
          // Prefer the actionable, translated Bluetooth hint over the generic
          // USB/Nano-app warning when the wireless adapter cannot be used.
          const hint = this.ledgerService.transportMode === 'Bluetooth' && this.ledgerService.bluetoothErrorMessage
            ? localizeNotificationMessage(this.ledgerService.bluetoothErrorMessage, key => this.translocoService.translate(key))
            : '';
          this.notifications.sendWarning(hint || this.translocoService.translate(
            this.ledger.status === LedgerStatus.LOCKED
              ? 'ui-notifications.ledger-unlock' : 'ui-notifications.ledger-connect-failed'));
        }
        return;
      }

      // Replacing any configured wallet (Ledger or software) requires an
      // explicit confirmation. Keep the Web Bluetooth device chooser before
      // this dialog to preserve the browser user gesture.
      if (!stillAuthorized()) return;
      if (previouslyConfigured && !await this.confirmWalletOverwrite()) return;
      if (!stillAuthorized()) return;

      this.notifications.sendInfo(this.translocoService.translate('ui-notifications.wallet-scanning'),
        { identifier: 'ledger-setup-scan', length: 0 });
      const accounts = await this.walletService.prepareLedgerReplacementAccounts();
      if (!stillAuthorized()) return;
      if (this.ledger.status !== LedgerStatus.READY) throw new Error('Ledger disconnected during setup.');
      activating = true;
      this.walletService.activatePreparedLedgerWallet(accounts, destinationUnchanged);
      completed = true;
      this.notifications.sendSuccess(this.translocoService.translate('ui-notifications.ledger-loaded'));
      await this.route.navigate(['accounts']);
    } catch (error) {
      console.warn('Ledger wallet setup failed', error);
      if (activating && !completed) {
        if (storedWallet === null) localStorage.removeItem(this.walletService.storeKey);
        else localStorage.setItem(this.walletService.storeKey, storedWallet);
        await this.walletService.loadStoredWallet();
      }
      const readinessIssue = getLedgerReadinessIssue(error);
      const key = readinessIssue === 'app-not-open'
        ? 'ui-notifications.ledger-nano-app-not-open'
        : readinessIssue === 'locked'
          ? 'ui-notifications.ledger-locked-reconnect'
          : 'ui-notifications.ledger-replace-failed';
      this.notifications.sendWarning(this.translocoService.translate(key));
    } finally {
      this.ledgerService.configuringWallet = false;
      this.ledgerSetupInProgress = false;
      this.notifications.removeNotification('ledger-status');
      this.notifications.removeNotification('ledger-setup-scan');
      if (!completed) {
        // Never leave the previous wallet marked READY against a failed setup.
        this.ledgerService.resetLedger();
        this.ledger.status = LedgerStatus.NOT_CONNECTED;
        this.ledgerService.ledgerStatus$.next({ status: LedgerStatus.NOT_CONNECTED, statusText: '' });
      }
    }
  }

  // Send a confirmation dialog to the user if they already have a wallet configured
  async confirmWalletOverwrite() {
    if (!this.isConfigured()) return true;

    const UIkit = (window as unknown as { UIkit: { modal: {
      confirm(message: string, options?: { labels: { ok: string; cancel: string } }): Promise<unknown>
    } } }).UIkit;
    try {
      const msg = this.walletService.isLedgerWallet()
        ? '<p class="uk-alert uk-alert-info"><br><span class="uk-flex"><span uk-icon="icon: info; ratio: 3;" class="uk-align-center"></span></span><span style="font-size: 18px;">' + this.translocoService.translate('ui-wallet-setup.overwrite-ledger-before') + ' <b>' + this.translocoService.translate('ui-wallet-setup.overwrite-ledger-strong') + '</b>.</span><br><br>' + this.translocoService.translate('ui-wallet-setup.overwrite-ledger-after') + '</p><br>'
        : '<p class="uk-alert uk-alert-danger"><br><span class="uk-flex"><span uk-icon="icon: warning; ratio: 3;" class="uk-align-center"></span></span><span style="font-size: 18px;">' + this.translocoService.translate('ui-wallet-setup.overwrite-ledger-before') + ' <b>' + this.translocoService.translate('ui-wallet-setup.overwrite-software-strong') + '</b>.</span><br><br><b style="font-size: 18px;">' + this.translocoService.translate('reset-wallet.before-continuing-make-sure-you-have-saved-the-nano-seed') + '</b><br><br><b style="font-size: 18px;">' + this.translocoService.translate('reset-wallet.you-will-not-be-able-to-recover-the-funds-without-a-backup') + '</b></p><br>';
      await UIkit.modal.confirm(msg, {
        labels: {
          ok: this.translocoService.translate('ui-wallet-setup.confirm-overwrite'),
          cancel: this.translocoService.translate('general.cancel'),
        },
      });
      return true;
    } catch (err) {
      if (!this.walletService.isLedgerWallet()) {
        this.notifications.sendInfo(this.translocoService.translate('ui-notifications.wallet-backup-tip'));
      }
      return false;
    }
  }

  async setPasswordInit() {
    // if importing from existing, the format check must be done prior the password page
    if (!this.isNewWallet) {
      if (this.selectedImportOption === 'mnemonic' || this.selectedImportOption === 'seed') {
        if (this.selectedImportOption === 'seed') {
          const existingSeed = this.importSeedModel.trim();
          if (!validRecoveryHex(existingSeed) || !this.util.nano.isValidSeed(existingSeed)) return this.notifications.sendError(this.translocoService.translate('ui-notifications.seed-invalid'));
          this.importSeed = existingSeed;
        } else if (this.selectedImportOption === 'mnemonic') {
          // Preserve word boundaries in pasted multiline recovery phrases.
          const mnemonic = normalizeRecoveryMnemonic(this.importSeedMnemonicModel, false);

          if (countMnemonicWords(mnemonic) !== 24) return this.notifications.sendError(this.translocoService.translate('ui-notifications.mnemonic-invalid'));

          // Try and decode the mnemonic
          try {
            const newSeed = await mnemonicToEntropy(mnemonic);
            if (this.activePanel !== panels.import || this.selectedImportOption !== 'mnemonic' ||
                mnemonic !== normalizeRecoveryMnemonic(this.importSeedMnemonicModel, false)) return;
            if (!newSeed || newSeed.length !== 64 || !this.util.nano.isValidSeed(newSeed)) return this.notifications.sendError(this.translocoService.translate('ui-notifications.mnemonic-invalid'));
            this.importSeed = newSeed.toUpperCase(); // Force uppercase, for consistency
          } catch (err) {
            return this.notifications.sendError(this.translocoService.translate('ui-notifications.mnemonic-decode-failed'));
          }
        } else {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.import-option-invalid'));
        }
      } else if (this.selectedImportOption === 'privateKey' || this.selectedImportOption === 'expandedKey') {
        if (this.selectedImportOption === 'privateKey') {
          this.isExpanded = false;
        } else if (this.selectedImportOption === 'expandedKey') {
          this.isExpanded = true;
        } else {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.import-option-invalid'));
        }

        this.keyString = this.isExpanded ? this.importExpandedKeyModel : this.importPrivateKeyModel;
        this.keyString = this.keyString.trim();
        if (!validRecoveryHex(this.keyString, this.isExpanded)) {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.private-key-invalid'));
        }
        if (this.isExpanded && this.keyString.length === 128) {
          // includes deterministic R value material which we ignore
          this.keyString = this.keyString.substring(0, 64);
          if (!this.util.nano.isValidSeed(this.keyString)) {
            return this.notifications.sendError(this.translocoService.translate('ui-notifications.private-key-invalid'));
          }
        } else if (this.keyString.length !== 64 || !this.util.nano.isValidSeed(this.keyString)) {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.private-key-invalid'));
        }
      } else if (this.selectedImportOption === 'bip39-mnemonic') {
        // If bip39, import wallet as a single private key
        const mnemonic = normalizeRecoveryMnemonic(this.importSeedBip39MnemonicModel, true);
        if (!BIP39_WORD_COUNTS.includes(countMnemonicWords(mnemonic)) || !await validateMnemonic(mnemonic)) {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.mnemonic-invalid'));
        }
        if (this.activePanel !== panels.import || this.selectedImportOption !== 'bip39-mnemonic' ||
            mnemonic !== normalizeRecoveryMnemonic(this.importSeedBip39MnemonicModel, true)) return;
        if (!this.validIndex) {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.account-index-invalid'));
        }
        const index = this.importSeedBip39MnemonicIndexModel;
        const passphrase = this.importSeedBip39MnemonicPasswordModel;

        // Native WebCrypto PBKDF2 retains the previous 2048-round SHA-512 derivation.
        const bip39Seed = await mnemonicToSeedHex(mnemonic, passphrase);
        if (this.activePanel !== panels.import || this.selectedImportOption !== 'bip39-mnemonic' ||
            mnemonic !== normalizeRecoveryMnemonic(this.importSeedBip39MnemonicModel, true) ||
            index !== this.importSeedBip39MnemonicIndexModel ||
            passphrase !== this.importSeedBip39MnemonicPasswordModel) return;

        // derive private key from bip39 seed using the account index provided
        const accounts = wallet.accounts(bip39Seed, Number(index), Number(index));
        this.keyString = accounts[0].privateKey;
        this.isExpanded = false;
      }
    }

    // If a wallet already exists, confirm that the seed is saved
    const confirmed = await this.confirmWalletOverwrite();
    if (!confirmed) { this.clearSetupSecrets(); return; }
    if (this.destroyed) return;
    if (this.isConfigured() && this.walletService.isLocked()) {
      this.clearSetupSecrets();
      return this.notifications.sendWarning(this.translocoService.translate('ui-manage-wallet.unlock-export'));
    }
    this.setupBinding = this.walletService.getDeviceUnlockBinding();
    this.clearImportFields();
    this.activePanel = panels.password;
  }

  async createNewWallet() {
    const seedBytes = this.util.account.generateSeedBytes();
    const seed = this.util.hex.fromUint8(seedBytes);
    seedBytes.fill(0);
    const password = this.walletPasswordModel;
    const backup = await encodeWalletQr(seed, password, 'seed', [0]);
    if (this.destroyed || this.activePanel !== panels.password || password !== this.walletPasswordModel ||
        password !== this.walletPasswordConfirmModel) throw new Error('Setup cancelled');
    this.encryptedBackup = backup;
    this.activePanel = panels.backup;
  }

  downloadEncryptedBackup(): void {
    if (!this.encryptedBackup || this.destroyed || this.creatingNewWallet) return;
    try {
      parseWalletQr(this.encryptedBackup);
      const url = URL.createObjectURL(new Blob([this.encryptedBackup], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'nault-wallet-v1.nault';
      document.body.appendChild(link);
      try { link.click(); this.backupDownloadStarted = true; }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch {
      this.notifications.sendError(this.translocoService.translate('wallet-qr.export-failed'));
    }
  }

  private clearImportFields(): void {
    this.importSeedModel = '';
    this.importPrivateKeyModel = '';
    this.importExpandedKeyModel = '';
    this.importSeedMnemonicModel = '';
    this.importSeedBip39MnemonicModel = '';
    this.importSeedBip39MnemonicPasswordModel = '';
  }

  private clearSetupSecrets() {
    this.encryptedBackup = '';
    this.backupDownloadStarted = false;
    this.newPassword = '';
    this.hasConfirmedBackup = false;
    this.setupBinding = null;
    this.walletPasswordModel = '';
    this.walletPasswordConfirmModel = '';
    this.importSeed = '';
    this.keyString = '';
    this.clearImportFields();
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.clearSetupSecrets();
  }

  async confirmNewSeed() {
    if (this.destroyed || this.creatingNewWallet) return;
    if (!this.hasConfirmedBackup || !this.backupDownloadStarted || !this.encryptedBackup) {
      return this.notifications.sendWarning(this.translocoService.translate('ui-notifications.confirm-wallet-backup'));
    }
    const backup = this.encryptedBackup;
    this.creatingNewWallet = true;
    try {
      await this.walletService.importPortableWalletQr(backup, this.newPassword, true,
        () => !this.destroyed && this.encryptedBackup === backup && this.hasConfirmedBackup && this.backupDownloadStarted &&
          this.walletService.getDeviceUnlockBinding() === this.setupBinding, false);
    } catch {
      this.clearSetupSecrets();
      if (!this.destroyed) {
        this.setPanel(panels.landing);
        this.notifications.sendError(this.translocoService.translate('ui-notifications.wallet-encryption-failed'));
      }
      return;
    } finally {
      this.creatingNewWallet = false;
    }
    const created = this.isNewWallet;
    this.clearSetupSecrets();
    this.activePanel = panels.final;
    if (created) this.saveNewWallet();
    else {
      this.walletService.informNewWallet();
      this.notifications.sendSuccess(this.translocoService.translate('ui-notifications.wallet-imported'));
    }
    void this.walletService.reloadBalances().catch(() => {
      this.notifications.sendWarning('Unable to refresh balances. Check your connection.');
    });
  }

  async saveWalletPassword() {
    if (this.preparingBackup || this.destroyed) return;
    if (this.walletPasswordConfirmModel !== this.walletPasswordModel) {
      return this.notifications.sendError(this.translocoService.translate('ui-notifications.password-confirm-invalid'));
    }
    if (!isStrongWalletPassword(this.walletPasswordModel)) {
      return this.notifications.sendWarning(this.translocoService.translate('ui-notifications.password-minimum'));
    }

    this.preparingBackup = true;
    const password = this.walletPasswordModel;
    try {
      if (this.isNewWallet) {
        await this.createNewWallet();
      } else {
        const kind = this.selectedImportOption === 'seed' || this.selectedImportOption === 'mnemonic'
          ? 'seed' : this.isExpanded ? 'expandedKey' : 'privateKey';
        const backup = await this.walletService.prepareSoftwareMigrationQr(
          kind === 'seed' ? this.importSeed : this.keyString, password, kind);
        if (this.destroyed || this.activePanel !== panels.password || password !== this.walletPasswordModel ||
            password !== this.walletPasswordConfirmModel) throw new Error('Setup cancelled');
        this.encryptedBackup = backup;
        this.activePanel = panels.backup;
      }
      if (this.destroyed) { this.clearSetupSecrets(); return; }
      this.newPassword = password;
      this.walletPasswordModel = '';
      this.walletPasswordConfirmModel = '';
      this.importSeed = '';
      this.keyString = '';
      this.clearImportFields();
    } catch {
      this.clearSetupSecrets();
      if (!this.destroyed) {
        this.setPanel(panels.landing);
        this.notifications.sendError(this.translocoService.translate('ui-notifications.wallet-encryption-failed'));
      }
    } finally { this.preparingBackup = false; }
  }

  saveNewWallet() {
    // The service already committed the encrypted wallet.
    // Avoid a redundant second storage write that could falsely report a
    // failed creation after the first write succeeded.
    this.walletService.informNewWallet();

    this.notifications.sendSuccess(this.translocoService.translate('ui-notifications.wallet-created'));
  }

  setPanel(panel: panels) {
    this.setMnemonicMask(true);
    this.maskSecret = true;
    this.activePanel = panel;
    if (panel === panels.landing) {
      this.clearSetupSecrets();
      this.isNewWallet = true;
    } else if (panel === panels.import) {
      this.isNewWallet = false;
    }
  }

  selectRecoveryOption(option: string): void {
    this.clearImportFields();
    this.selectedImportOption = option;
  }

  importFromFile(files: FileList | null) {
    if (!files?.length) return;

    const file = files[0];
    if (file.size > 1024 * 1024) return this.notifications.sendError(this.translocoService.translate('ui-notifications.import-file-invalid'));
    const reader = new FileReader();
    reader.onload = () => {
      if (this.destroyed || this.activePanel !== panels.import || this.selectedImportOption !== 'file') return;
      const fileData = reader.result;
      if (typeof fileData !== 'string') {
        return this.notifications.sendError(this.translocoService.translate('ui-notifications.import-file-invalid'));
      }
      try {
        if (fileData.startsWith(WALLET_QR_PREFIX)) {
          parseWalletQr(fileData);
          void this.route.navigate(['import-wallet'], { info: { walletQr: fileData, walletImportSource: 'file' } });
          return;
        }
        const importData = JSON.parse(fileData);
        if ((!importData.seed && !importData.privateKey && !importData.expandedKey) ||
        (!importData.hasOwnProperty('accountsIndex') && !importData.hasOwnProperty('indexes'))) {
          return this.notifications.sendError(this.translocoService.translate('ui-notifications.import-data-bad'));
        }

        for (const field of ['seed', 'privateKey', 'expandedKey']) {
          if (Object.prototype.hasOwnProperty.call(importData, field)) requireEncryptedWalletCiphertext(importData[field]);
        }
        const fields = ['seed', 'privateKey', 'expandedKey'].filter(field => Object.prototype.hasOwnProperty.call(importData, field));
        if (fields.length !== 1) throw new Error('Invalid wallet file');
        const field = fields[0];
        const validIndex = (index: unknown) => typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= INDEX_MAX;
        if (importData.indexes !== undefined && (!Array.isArray(importData.indexes) || !importData.indexes.every(validIndex))) throw new Error('Invalid indexes');
        if (importData.accountsIndex !== undefined && !validIndex(importData.accountsIndex)) throw new Error('Invalid index');
        const walletEncrypted = btoa(JSON.stringify({ [field]: importData[field], indexes: importData.indexes, accountsIndex: importData.accountsIndex }));
        this.route.navigate(['import-wallet'], { fragment: walletEncrypted });
      } catch (err) {
        this.notifications.sendError(this.translocoService.translate('ui-notifications.import-file-invalid'));
      }
    };

    reader.readAsText(file);
  }

  // Reuse the routed scanner: no nested modal or blocking backdrop.
  async openWalletQr(): Promise<void> {
    if (!this.canScanImportQr || this.walletQrBusy ||
        this.activePanel !== panels.import || this.selectedImportOption !== 'file') return;
    this.walletQrBusy = true;
    try {
      await this.route.navigate(['qr-scan', 'wallet']);
    } catch { /* navigation cancelled */ }
    finally { this.walletQrBusy = false; }
  }

  accountIndexChange(index: string) {
    let invalid = false;
    if (this.util.string.isNumeric(index) && Number(index) % 1 === 0) {
      const parsedIndex = parseInt(index, 10);
      if (!this.util.nano.isValidIndex(parsedIndex)) {
        invalid = true;
      }
      if (parsedIndex > INDEX_MAX) {
        invalid = true;
      }
    } else {
      invalid = true;
    }
    this.validIndex = !invalid;
  }

}
