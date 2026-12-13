import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { WalletOverviewRefreshService } from '../../services/wallet-overview-refresh.service';
import {Subject, timer} from 'rxjs';
import {debounce} from 'rxjs/operators';
import {Router} from '@angular/router';
import {
  AppSettingsService,
  LedgerService,
  LedgerStatus,
  ModalService,
  NotificationService,
  RepresentativeService,
  WalletService
} from '../../services';
import { TranslocoService } from '@jsverse/transloco';
import type {WalletAccount} from '../../services/wallet.service';

@Component({
    selector: 'app-accounts',
    templateUrl: './accounts.component.html',
    styleUrls: ['./accounts.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AccountsComponent implements OnInit, OnDestroy {
  readonly overviewRefresh = inject(WalletOverviewRefreshService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private pullStart: { x: number; y: number; atTop: boolean } | null = null;

  onAccountsTouchStart(event: TouchEvent): void {
    this.pullStart = null;
    if (event.touches.length !== 1) return;
    const scroll = (event.currentTarget as HTMLElement).closest('.content-container');
    this.pullStart = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      atTop: !!scroll && scroll.scrollTop <= 3
    };
  }

  onAccountsTouchEnd(event: TouchEvent): void {
    const start = this.pullStart;
    this.pullStart = null;
    if (!start || !start.atTop || event.changedTouches.length !== 1) return;
    const scroll = (event.currentTarget as HTMLElement).closest('.content-container');
    if (!scroll || scroll.scrollTop > 3) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    if (dy > 75 && dy > Math.abs(dx) * 1.5) void this.overviewRefresh.refresh();
  }

  onAccountsTouchCancel(): void {
    this.pullStart = null;
  }
  accounts = this.walletService.wallet.accounts;
  isLedgerWallet = this.walletService.isLedgerWallet();
  isSingleKeyWallet = this.walletService.isSingleKeyWallet();
  viewAdvanced = false;
  newAccountIndex = null;
  confirmingAccountManagement = false;
  receivingAccountId: string | null = null;

  async receiveAccountPending(account: WalletAccount): Promise<void> {
    if (this.receivingAccountId || this.walletService.processingPending || this.ledger.signingInProgress) return;
    this.receivingAccountId = account.id;
    this.changeDetector.markForCheck();
    try {
      const result = await this.walletService.receivePendingForAccount(account);
      if (result.received) {
        this.notificationService.removeNotification('success-receive');
        this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.receive-success'), { identifier: 'success-receive' });
      }
      if (result.failed) this.notificationService.sendError(this.translocoService.translate('ui-notifications.receive-failed'));
      if (result.refreshFailed) this.notificationService.sendWarning(this.translocoService.translate('ui-shell.balance-refresh-failed'));
    } catch (error) {
      this.notificationService.sendError(this.translocoService.translate('ui-notifications.receive-failed-detail', { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      this.receivingAccountId = null;
      // Receipt and balance refresh finish asynchronously. Notify Angular's
      // scheduler explicitly so both responsive button instances update.
      this.changeDetector.markForCheck();
    }
  }

  /**
   * Live WebSocket events may have been missed while managing accounts.
   * Explicit validation restores the simple view and reconciles confirmed
   * receivables through RPC before showing any pending-funds notice.
   */
  async toggleAccountManagementMode(): Promise<void> {
    if (this.confirmingAccountManagement) return;

    this.viewAdvanced = !this.viewAdvanced;
    this.walletService.setAccountManagementMode(this.viewAdvanced);
    if (this.viewAdvanced) return;

    this.newAccountIndex = null; // discard any unsubmitted manual index
    if (!this.walletService.isConfigured()) return;

    this.confirmingAccountManagement = true;
    try {
      await this.walletService.reloadBalances();
      // The same refreshed state drives the Receive menu's NEW badge.
      this.walletService.notifyPendingAfterAccountManagement();
    } catch {
      // An RPC failure is not evidence that the incoming balance is zero.
      this.notificationService.sendWarning(
        this.translocoService.translate('ui-shell.balance-refresh-failed')
      );
    } finally {
      this.confirmingAccountManagement = false;
    }
  }

  ngOnDestroy(): void {
    // Do not leave incoming notices suppressed after navigating away.
    this.walletService.setAccountManagementMode(false);
  }

  // When we change the accounts, redetect changable reps (Debounce by 5 seconds)
  accountsChanged$ = new Subject();
  reloadRepWarning$ = this.accountsChanged$.pipe(debounce(() => timer(5000)));

  constructor(
    private walletService: WalletService,
    private notificationService: NotificationService,
    public modal: ModalService,
    public settings: AppSettingsService,
    private representatives: RepresentativeService,
    private router: Router,
    public ledger: LedgerService,
    private translocoService: TranslocoService) { }

  async ngOnInit() {
    this.reloadRepWarning$.subscribe(a => {
      this.representatives.detectChangeableReps();
    });
    this.sortAccounts();
  }

  async createAccount() {
    if (this.walletService.isLocked()) {
      const wasUnlocked = await this.walletService.requestWalletUnlock();

      if (wasUnlocked === false) {
        return;
      }
    }

    if ((this.isLedgerWallet) && (this.ledger.ledger.status !== LedgerStatus.READY)) {
      return this.notificationService.sendWarning(this.translocoService.translate('accounts.ledger-device-must-be-ready'));
    }
    if (!this.walletService.isConfigured()) return this.notificationService.sendError(this.translocoService.translate('accounts.wallet-is-not-configured'));
    if (this.walletService.wallet.accounts.length >= 20) return this.notificationService.sendWarning(this.translocoService.translate('accounts.you-can-only-track-up-to-x-accounts-at-a-time', { accounts: 20 }));
    // Advanced view, manual account index?
    let accountIndex = null;
    if (this.viewAdvanced && this.newAccountIndex != null) {
      const index = parseInt(this.newAccountIndex, 10);
      if (index < 0) return this.notificationService.sendWarning(this.translocoService.translate('accounts.invalid-account-index-must-be-positive-number'));
      const existingAccount = this.walletService.wallet.accounts.find(a => a.index === index);
      if (existingAccount) {
        return this.notificationService.sendWarning(
          this.translocoService.translate('accounts.the-account-at-this-index-is-already-loaded')
        );
      }
      accountIndex = index;
    }
    try {
      const newAccount = await this.walletService.addWalletAccount(accountIndex);
      this.notificationService.sendSuccess(
        this.translocoService.translate('accounts.successfully-created-new-account', { account: newAccount.id })
      );
      this.newAccountIndex = null;
      this.accountsChanged$.next(newAccount.id);
    } catch (err) {
      this.notificationService.sendError(this.translocoService.translate('accounts.unable-to-add-new-account', { error: err instanceof Error ? err.message : String(err) }));
    }
  }

  sortAccounts() {
    // if (this.walletService.isLocked()) return this.notificationService.sendError(`Wallet is locked.`);
    // if (!this.walletService.isConfigured()) return this.notificationService.sendError(`Wallet is not configured`);
    // if (this.walletService.wallet.accounts.length <= 1) {
      // return this.notificationService.sendWarning(`You need at least 2 accounts to sort them`);
    // }
    if (this.walletService.isLocked() || !this.walletService.isConfigured() ||
      this.walletService.wallet.accounts.length <= 1) return;
    this.walletService.wallet.accounts = this.walletService.wallet.accounts.sort((a, b) => a.index - b.index);
    // this.accounts = this.walletService.wallet.accounts;
    this.walletService.saveWalletExport(); // Save new sorted accounts list
    // this.notificationService.sendSuccess(`Successfully sorted accounts by index!`);
  }

  navigateToAccount(account: WalletAccount) {
    const isSmallViewport = (window.innerWidth < 940);

    if (isSmallViewport === true) {
        this.walletService.wallet.selectedAccountId = account ? account.id : null;
        this.walletService.wallet.selectedAccount = account;
        this.walletService.wallet.selectedAccount$.next(account);
        this.walletService.saveWalletExport();
    }

    this.router.navigate([`account/${account.id}`], { queryParams: {'compact': 1} });
  }

  copied() {
    this.notificationService.removeNotification('success-copied');
    this.notificationService.sendSuccess(this.translocoService.translate('general.successfully-copied-to-clipboard'), { identifier: 'success-copied' });
  }

  async deleteAccount(account: WalletAccount) {
    if (this.walletService.isLocked()) {
      const wasUnlocked = await this.walletService.requestWalletUnlock();

      if (wasUnlocked === false) {
        return;
      }
    }

    try {
      await this.walletService.removeWalletAccount(account.id);
      this.notificationService.sendSuccess(
        this.translocoService.translate('accounts.successfully-removed-account', { account: account.id })
      );
      this.accountsChanged$.next(account.id);
    } catch (err) {
      this.notificationService.sendError(this.translocoService.translate('accounts.unable-to-delete-account', { error: err instanceof Error ? err.message : String(err) }));
    }
  }

  async showLedgerAddress(account: WalletAccount) {
    if (this.ledger.ledger.status !== LedgerStatus.READY) {
      return this.notificationService.sendWarning(this.translocoService.translate('accounts.ledger-device-must-be-ready'));
    }
    this.notificationService.sendInfo(this.translocoService.translate('accounts.confirming-account-address-on-ledger-device'), { identifier: 'ledger-account', length: 0 });
    try {
      await this.ledger.getLedgerAccount(account.index, true);
      this.notificationService.sendSuccess(this.translocoService.translate('accounts.account-address-confirmed-on-ledger'));
    } catch (err) {
      this.notificationService.sendError(this.translocoService.translate('accounts.account-address-denied-if-it-is-wrong-do-not-use-the-wallet'));
    }
    this.notificationService.removeNotification('ledger-account');
  }

}
