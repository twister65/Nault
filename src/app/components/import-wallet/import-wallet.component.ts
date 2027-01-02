import { LegacyPassword } from '../legacy-password.component';
import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import {ActivatedRoute, Router} from '@angular/router';
import {NotificationService} from '../../services/notification.service';
import { isLegacyWalletCiphertext, decryptWalletSecret, requireEncryptedWalletCiphertext } from '../../services/wallet-encryption';
import {WalletService, WalletType} from '../../services/wallet.service';
import {UtilService} from '../../services/util.service';
import { parseWalletQr } from '../../services/wallet-qr-transfer';

@Component({
    selector: 'app-import-wallet',
    templateUrl: './import-wallet.component.html',
    styleUrls: ['./import-wallet.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ImportWalletComponent implements OnInit, OnDestroy {
  migration = new LegacyPassword();
  private readonly translocoService = inject(TranslocoService);

  activePanel = 'error';

  walletPassword = '';
  validImportData = false;
  importData: any = null;
  hostname = '';
  private walletQr: string | null = null;
  private walletImportSource: 'file' | 'qr' = 'qr';
  replaceConfirmed = false;
  importBusy = false;
  private destroyed = false;
  get portableImport(): boolean { return this.walletQr !== null; }
  get legacy(): boolean {
    const data = this.importData;
    return !!data && isLegacyWalletCiphertext(data.seed || data.privateKey || data.expandedKey);
  }
  get canImport(): boolean {
    return (!this.legacy || this.migration.valid(this.walletPassword)) && this.validImportData && !this.importBusy && !!this.walletPassword &&
      (!this.walletService.isConfigured() || (this.replaceConfirmed && !this.walletService.isLocked()));
  }

  constructor(private route: ActivatedRoute, private notifications: NotificationService, public walletService: WalletService,
    private router: Router, private util: UtilService) {
    const info = this.router.getCurrentNavigation()?.extras.info as { walletQr?: unknown; walletImportSource?: unknown } | undefined;
    if (typeof info?.walletQr === 'string') {
      this.walletQr = info.walletQr;
      if (info.walletImportSource === 'file') this.walletImportSource = 'file';
    }
  }

  ngOnInit() {
    if (this.walletQr !== null) {
      try {
        parseWalletQr(this.walletQr);
        this.validImportData = true;
        this.activePanel = 'import';
      } catch { this.importDataError(this.translocoService.translate('ui-notifications.import-data-bad')); }
      return;
    }
    const importData = this.route.snapshot.fragment;
    const queryData = this.route.snapshot.queryParams;
    if (!importData || !importData.length) {
      return this.importDataError(this.translocoService.translate('ui-notifications.import-data-missing'));
    }

    if ('hostname' in queryData) this.hostname = queryData.hostname;
    try {
      const decodedData = atob(importData);
      const importBlob = JSON.parse(decodedData);
      if (!importBlob || (!importBlob.seed && !importBlob.privateKey && !importBlob.expandedKey)) {
        return this.importDataError(this.translocoService.translate('ui-notifications.import-data-link-bad'));
      }
      const fields = ['seed', 'privateKey', 'expandedKey'].filter(field => Object.prototype.hasOwnProperty.call(importBlob, field));
      if (fields.length !== 1) throw new Error('Invalid encrypted wallet');
      requireEncryptedWalletCiphertext(importBlob[fields[0]]);
      this.validImportData = true;
      this.importData = importBlob;
      this.activePanel = 'import';
    } catch (err) {
      return this.importDataError(this.translocoService.translate('ui-notifications.import-data-decode'));
    }
  }

  importDataError(message: string) {
    this.activePanel = 'error';
    return this.notifications.sendError(message);
  }

  async decryptWallet() {
    if (!this.canImport || this.destroyed) return;
    if (this.walletQr !== null) {
      this.importBusy = true;
      try {
        const code = this.walletQr;
        await this.walletService.importPortableWalletQr(code, this.walletPassword, this.replaceConfirmed, () => !this.destroyed && this.walletQr === code);
        this.walletPassword = '';
        this.walletQr = null;
        this.validImportData = false;
        this.walletService.informNewWallet();
        await this.router.navigate(['accounts']);
        this.notifications.sendSuccess(this.translocoService.translate('ui-notifications.wallet-imported'));
      } catch {
        this.walletPassword = '';
        if (!this.destroyed) this.notifications.sendError(this.translocoService.translate(
          this.walletImportSource === 'file' ? 'wallet-qr.file-import-failed' : 'wallet-qr.import-failed'));
      } finally { this.importBusy = false; }
      return;
    }
    this.importBusy = true;
    const current = this.walletPassword;
    const replacement = this.migration.password;
    let saving = false;
    try {
      await new Promise(resolve => setTimeout(resolve, 500)); // brute force delay
      if (this.destroyed) return;
      let walletType: WalletType | null = null;
      let secret = '';
      if (this.importData.seed) {
        secret = this.importData.seed;
        walletType = 'seed';
      } else if (this.importData.privateKey) {
        secret = this.importData.privateKey;
        walletType = 'privateKey';
      } else if (this.importData.expandedKey) {
        secret = this.importData.expandedKey;
        walletType = 'expandedKey';
      }
      if (walletType === null) {
        return this.importDataError(this.translocoService.translate('ui-notifications.import-data-link-bad'));
      }
      const decryptedSecret = await decryptWalletSecret(secret, current, walletType);
      if (!decryptedSecret || decryptedSecret.length !== 64) {
        this.walletPassword = '';
        return this.notifications.sendError(this.translocoService.translate('ui-notifications.password-invalid'));
      }
      if (!this.util.nano.isValidSeed(decryptedSecret)) {
        this.walletPassword = '';
        return this.notifications.sendError(this.translocoService.translate('ui-notifications.import-seed-invalid'));
      }

      this.notifications.sendInfo(this.translocoService.translate('ui-notifications.wallet-loading'));
      saving = true;
      const imported = await this.walletService.loadImportedWallet(decryptedSecret, current,
        this.importData.accountsIndex || 0, this.importData.indexes || null, walletType, secret, replacement, () => !this.destroyed &&
          (!this.walletService.isConfigured() || (this.replaceConfirmed && !this.walletService.isLocked())));
      if (!imported) {
        return this.notifications.sendError(this.translocoService.translate('ui-notifications.wallet-import-failed'));
      }

      // Notify the account view only after the imported accounts exist.
      // Navigating before the asynchronous import completes leaves the installed
      // Android PWA showing an empty account list until it is restarted.
      this.walletService.informNewWallet();
      await this.router.navigate(['accounts']);
      this.notifications.sendSuccess(this.translocoService.translate('ui-notifications.wallet-imported'), {length: 10000});

    } catch (err) {
      this.walletPassword = '';
      return this.notifications.sendError(this.translocoService.translate(
        saving ? 'ui-notifications.wallet-import-failed' : 'ui-notifications.password-invalid'));
    } finally { this.importBusy = false; }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.migration = new LegacyPassword();
    this.walletQr = null;
    this.walletPassword = '';
    this.importData = null;
  }
}
