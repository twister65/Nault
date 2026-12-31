import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import {ChildActivationEnd, Router} from '@angular/router';
import {Subscription} from 'rxjs';
import {WalletService, WalletAccount, Block} from '../../services/wallet.service';
import {NotificationService} from '../../services/notification.service';
import {AddressBookService} from '../../services/address-book.service';
import {ModalService} from '../../services/modal.service';
import {ApiService} from '../../services/api.service';
import {UtilService} from '../../services/util.service';
import {WorkPoolService} from '../../services/work-pool.service';
import {AppSettingsService} from '../../services/app-settings.service';
import {NanoBlockService} from '../../services/nano-block.service';
import {PriceService} from '../../services/price.service';
import {WebsocketService} from '../../services/websocket.service';
import * as QRCode from 'qrcode';
import BigNumber from 'bignumber.js';
import { TranslocoService } from '@jsverse/transloco';

// Nano's badge generator uses asset filename codes that sometimes differ
// from the BCP 47 locale IDs used by Transloco (notably ko → kr).
// Try documented/observed codes first, then alternate legacy spellings if a
// particular image is missing. Keep every variant on the official Nano host.
const NANO_MERCHANT_BADGE_CODES: Record<string, readonly string[]> = {
  en: ['en'],
  fr: ['fr'],
  es: ['es'],
  de: ['de'],
  'zh-Hant': ['zh-hk'],
  nb: ['no', 'nb'],
  da: ['dk', 'da'],
  nl: ['nl'],
  fi: ['fi'],
  'pt-BR': ['pt-br', 'br'],
  it: ['it'],
  ja: ['jp', 'ja'],
  ko: ['kr', 'ko'],
  'zh-Hans': ['zh-cn', 'cn'],
};

interface ReceivePendingItem {
  hash: string;
  amount: string | BigNumber;
  account: string;
  destination: string;
  source: null;
  addressBookName: string | null;
  destinationAddressBookName: string;
  isReceivable: boolean;
  local_time_string: string;
  loading?: boolean;
  received?: boolean;
}

interface MerchantPrompt {
  moreThanRequested: boolean;
  lessThanRequested: boolean;
  amountRaw: BigNumber;
  amountHiddenRaw: BigNumber;
  transactionHash: string;
}

@Component({
    selector: 'app-receive',
    templateUrl: './receive.component.html',
    styleUrls: ['./receive.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})



export class ReceiveComponent implements OnInit, OnDestroy {
  nano = 1000000000000000000000000;
  accounts = this.walletService.wallet.accounts;

  timeoutIdClearingRecentlyCopiedState: any = null;
  mobileTransactionMenuModal: any = null;
  merchantModeModal: any = null;
  mobileTransactionData: any = null;

  selectedAccountAddressBookName = '';
  pendingAccountModel = '0';
  pendingBlocks: ReceivePendingItem[] = [];
  pendingBlocksForSelectedAccount: ReceivePendingItem[] = [];
  qrCodeUri: string | null = null;
  qrCodeImage: string | null = null;
  qrAccount = '';
  qrAmount: string | null = null;
  recentlyCopiedAccountAddress = false;
  recentlyCopiedPaymentUri = false;
  walletAccount: WalletAccount | null = null;
  selAccountInit = false;
  loadingIncomingTxList = false;
  amountNano = '';
  amountFiat = '';
  validNano = true;
  validFiat = true;
  qrSuccessClass = '';

  inMerchantMode = false;
  inMerchantModeQR = false;
  inMerchantModePaymentComplete = false;
  merchantModeRawRequestedQR: BigNumber | null = null;
  merchantModeRawRequestedTotal: BigNumber | null = null;
  merchantModeRawReceivedTotal: BigNumber | null = null;
  merchantModeRawReceivedTotalHiddenRaw: BigNumber | null = null;
  merchantModeSeenBlockHashes: Record<string, boolean> = {};
  merchantModePrompts: MerchantPrompt[] = [];
  merchantModeTransactionHashes: string[] = [];
  merchantModeAcceptedBadgeLoadFailed = false;
  merchantModeBadgeCandidateIndex = 0;

  // Preserve the existing blue "Accepted here" badge style in merchant mode.
  // A missing remote SVG falls through to another official filename, then to
  // the local Nano symbol and the translated accessible text.
  get merchantModeAcceptedBadgeUrl(): string {
    const badgeCodes = NANO_MERCHANT_BADGE_CODES[this.settings.settings.language] ?? ['en'];
    const badgeCode = badgeCodes[Math.min(this.merchantModeBadgeCandidateIndex, badgeCodes.length - 1)];
    return `https://assets.nano.org/img/badges/blue-${badgeCode}-var1.svg`;
  }

  merchantModeHandleBadgeLoadError(): void {
    const badgeCodes = NANO_MERCHANT_BADGE_CODES[this.settings.settings.language] ?? ['en'];
    if (this.merchantModeBadgeCandidateIndex + 1 < badgeCodes.length) {
      this.merchantModeBadgeCandidateIndex++;
    } else {
      this.merchantModeAcceptedBadgeLoadFailed = true;
    }
  }


  routerSub: Subscription | null = null;

  constructor(
    private route: Router,
    private walletService: WalletService,
    private notificationService: NotificationService,
    private addressBook: AddressBookService,
    public modal: ModalService,
    private api: ApiService,
    private workPool: WorkPoolService,
    public settings: AppSettingsService,
    private nanoBlock: NanoBlockService,
    public price: PriceService,
    private websocket: WebsocketService,
    private util: UtilService,
    private translocoService: TranslocoService) { }

  async ngOnInit() {
    const UIkit = (window as unknown as {
      UIkit: {modal(selector: string): {show(): void; hide(): void}};
    }).UIkit;

    const mobileTransactionMenuModal = UIkit.modal('#mobile-transaction-menu-modal');
    this.mobileTransactionMenuModal = mobileTransactionMenuModal;

    const merchantModeModal = UIkit.modal('#merchant-mode-modal');
    this.merchantModeModal = merchantModeModal;

    this.routerSub = this.route.events.subscribe(event => {
      if (event instanceof ChildActivationEnd) {
        this.mobileTransactionMenuModal.hide();
        this.merchantModeModal.hide();
      }
    });

    // Update selected account if changed in the sidebar
    this.walletService.wallet.selectedAccount$.subscribe(async acc => {
      if (this.selAccountInit) {
        this.pendingAccountModel = acc ? acc.id : '0';
        this.onSelectedAccountChange(this.pendingAccountModel);
      }
      this.selAccountInit = true;
    });

    this.walletService.wallet.pendingBlocksUpdate$.subscribe(async receivableBlockUpdate => {
      if (receivableBlockUpdate === null) {
        return;
      }

      this.updatePendingBlocks();
    });

    await this.updatePendingBlocks();

    if (this.walletService.wallet.selectedAccount !== null) {
      // Set the account selected in the sidebar as default
      this.pendingAccountModel = this.walletService.wallet.selectedAccount.id;
      this.onSelectedAccountChange(this.pendingAccountModel);
    } else if (this.accounts.length === 1) {
      // Auto-select account if it is the only account in the wallet
      this.pendingAccountModel = this.accounts[0].id;
      this.onSelectedAccountChange(this.pendingAccountModel);
    }

    // Listen as new transactions come in. Ignore the latest transaction that is already present on page load.
    const latest = this.websocket.newTransactions$.getValue();
    this.websocket.newTransactions$.subscribe(async (transaction) => {
      if (transaction && latest !== transaction) {
        const rawAmount = new BigNumber(transaction.amount);
        if (transaction.block.link_as_account === this.qrAccount && rawAmount.gte(this.qrAmount || 0)) {
          this.showQrConfirmation();
          setTimeout(() => this.resetAmount(), 500);
        }
        if ( (this.inMerchantModeQR === true) && (transaction.block.link_as_account === this.qrAccount) ) {
          this.onMerchantModeReceiveTransaction(transaction);
        }
      }
    });
  }

  ngOnDestroy() {
    this.mobileTransactionMenuModal?.hide();
    this.merchantModeModal?.hide();
    if (this.routerSub) {
      this.routerSub.unsubscribe();
    }
  }

  async updatePendingBlocks() {
    this.pendingBlocks =
      this.walletService.wallet.pendingBlocks
        .map((pendingBlock): ReceivePendingItem => ({
          ...pendingBlock,
          account: pendingBlock.source,
          destination: pendingBlock.account,
          source: null,
          addressBookName: (
              this.addressBook.getAccountName(pendingBlock.source)
            || this.getAccountLabel(pendingBlock.source, null)
          ),
          destinationAddressBookName: (
              this.addressBook.getAccountName(pendingBlock.account)
            || this.getAccountLabel(pendingBlock.account, 'Account')
            || 'Account'
          ),
          isReceivable: true,
          local_time_string: '',
        }))
        .sort(
          (a, b) =>
            a.destinationAddressBookName.localeCompare(b.destinationAddressBookName)
        );

    this.filterPendingBlocksForDestinationAccount(this.pendingAccountModel);
  }

  filterPendingBlocksForDestinationAccount(selectedAccountID: string) {
    if (selectedAccountID === '0') {
      // Blocks for all accounts
      this.pendingBlocksForSelectedAccount = [...this.pendingBlocks];
      return;
    }

    // Blocks for selected account
    this.pendingBlocksForSelectedAccount =
      this.pendingBlocks.filter(block => (block.destination === selectedAccountID));

    if (this.inMerchantModeQR === true) {
      this.pendingBlocksForSelectedAccount.forEach(
        (pendingBlock) => {
          this.onMerchantModeReceiveTransaction(pendingBlock);
        }
      )
    }
  }

  showMobileMenuForTransaction(transaction: ReceivePendingItem) {
    this.notificationService.removeNotification('success-copied');

    this.mobileTransactionData = transaction;
    this.mobileTransactionMenuModal.show();
  }

  getAccountLabel(accountID: string, defaultLabel: string | null): string | null {
    const walletAccount = this.walletService.wallet.accounts.find(a => a.id === accountID);

    if (walletAccount == null) {
      return defaultLabel;
    }

    return (this.translocoService.translate('general.account') + ' #' + walletAccount.index);
  }

  async getPending() {
    // clear the list of pending blocks. Updated again with reloadBalances()
    this.pendingBlocks = [];
    this.pendingBlocksForSelectedAccount = [];
    this.loadingIncomingTxList = true;
    await this.walletService.reloadBalances();
    this.loadingIncomingTxList = false;
  }

  async nanoAmountChange() {
    if (!this.validateNanoAmount() || Number(this.amountNano) === 0) {
      this.amountFiat = '';
      this.changeQRAmount();
      return;
    }
    const rawAmount = this.util.nano.mnanoToRaw(this.amountNano || 0);

    // This is getting hacky, but if their currency is bitcoin, use 6 decimals, if it is not, use 2
    const precision = this.settings.settings.displayCurrency === 'BTC' ? 1000000 : 100;

    // Determine fiat value of the amount
    const fiatAmount = this.util.nano.rawToMnano(rawAmount).times(this.price.price.lastPrice)
      .times(precision).floor().div(precision).toNumber();

    this.amountFiat = fiatAmount.toString();
    this.changeQRAmount(rawAmount.toFixed());
    this.validateFiatAmount();
  }

  async fiatAmountChange() {
    if (!this.validateFiatAmount() || Number(this.amountFiat) === 0) {
      this.amountNano = '';
      this.changeQRAmount();
      return;
    }
    const rawAmount = this.util.nano.mnanoToRaw(new BigNumber(this.amountFiat).div(this.price.price.lastPrice));
    const nanoVal = this.util.nano.rawToNano(rawAmount).floor();
    const rawRounded = this.util.nano.nanoToRaw(nanoVal);
    const nanoAmount = this.util.nano.rawToMnano(rawRounded);

    this.amountNano = nanoAmount.toFixed();
    this.changeQRAmount(rawRounded.toFixed());
    this.validateNanoAmount();
  }

  validateNanoAmount() {
    if (!this.amountNano) {
      this.validNano = true;
      return true;
    }
    this.validNano = this.amountNano !== '-' && (this.util.account.isValidNanoAmount(this.amountNano) || Number(this.amountNano) === 0);
    return this.validNano;
  }

  validateFiatAmount() {
    if (!this.amountFiat) {
      this.validFiat = true;
      return true;
    }
    this.validFiat = this.util.string.isNumeric(this.amountFiat) && Number(this.amountFiat) >= 0;
    return this.validFiat;
  }

  onSelectedAccountChange(accountID: string) {
    this.selectedAccountAddressBookName = (
        this.addressBook.getAccountName(accountID)
      || this.getAccountLabel(accountID, 'Account')
      || 'Account'
    );

    this.changeQRAccount(accountID);
    this.filterPendingBlocksForDestinationAccount(accountID);
  }

  async changeQRAccount(account: string) {
    this.walletAccount = this.walletService.wallet.accounts.find(a => a.id === account) || null;
    this.qrAccount = '';
    let qrCode: string | null = null;
    if (account.length > 1) {
      this.qrAccount = account;
      this.qrCodeImage = null;
      const uri = `nano:${account}${this.qrAmount ? `?amount=${this.qrAmount.toString()}` : ''}`;
      this.qrCodeUri = uri;
      qrCode = await QRCode.toDataURL(uri, {scale: 7});
    }
    this.qrCodeImage = qrCode;
  }

  async changeQRAmount(raw?: string) {
    this.qrAmount = null;
    let qrCode: string | null = null;
    if (raw) {
      if (this.util.account.isValidAmount(raw)) {
        this.qrAmount = raw;
      }
    }
    if (this.qrAccount.length > 1) {
      this.qrCodeImage = null;
      const uri = `nano:${this.qrAccount}${this.qrAmount ? `?amount=${this.qrAmount.toString()}` : ''}`;
      this.qrCodeUri = uri;
      qrCode = await QRCode.toDataURL(uri, {scale: 7});
      this.qrCodeImage = qrCode;
    }
  }

  showQrConfirmation() {
    this.qrSuccessClass = 'in';
    setTimeout(() => { this.qrSuccessClass = 'out'; }, 7000);
    setTimeout(() => { this.qrSuccessClass = ''; }, 12000);
  }

  resetAmount() {
    this.amountNano = '';
    this.amountFiat = '';
    this.changeQRAmount();
  }

  onReceiveFundsPress(receivableTransaction: ReceivePendingItem) {
    if (receivableTransaction.loading || receivableTransaction.received) {
      return;
    }

    this.receiveReceivableBlock(receivableTransaction);
  }

  async receiveReceivableBlock(receivableBlock: ReceivePendingItem) {
    if (receivableBlock.loading || receivableBlock.received) return;

    const sourceBlock = receivableBlock.hash;
    const walletAccount = this.walletService.wallet.accounts.find(a => a.id === receivableBlock.destination);
    if (!walletAccount) {
      throw new Error(`Unable to find receiving account in wallet`);
    }

    // Reserve before awaiting the unlock dialog. Unlocking a hot wallet also
    // starts automatic reception; it must not race this explicit user action.
    if (!this.walletService.beginManualReceive(walletAccount.id)) return;
    receivableBlock.loading = true;
    let received = false;

    try {
      if (this.walletService.isLocked()) {
        const wasUnlocked = await this.walletService.requestWalletUnlock();
        if (!wasUnlocked) return;
      }

      // An automatic receive may have completed before this click (or during
      // the unlock transition). Do not publish an already received source.
      if (this.walletService.successfulBlocks.includes(sourceBlock)) {
        receivableBlock.received = true;
        this.walletService.removePendingBlock(sourceBlock);
        received = true;
        return;
      }

      let createdReceiveBlockHash: string | null = null;
      let hasShownErrorNotification = false;

      try {
        createdReceiveBlockHash =
          await this.nanoBlock.generateReceive(walletAccount, sourceBlock, this.walletService.isLedgerWallet());
      } catch (err) {
        this.notificationService.sendError(this.translocoService.translate('ui-notifications.receive-failed-detail', { error: err instanceof Error ? err.message : String(err) }));
        hasShownErrorNotification = true;
      }

      if (createdReceiveBlockHash != null) {
        received = true;
        receivableBlock.received = true;
        this.mobileTransactionMenuModal.hide();
        this.notificationService.removeNotification('success-receive');
        this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.receive-success'), { identifier: 'success-receive' });
        // Remove the confirmed source; do not let an automatic refresh pick it again.
        this.walletService.removePendingBlock(sourceBlock);
      } else if (!hasShownErrorNotification && !this.walletService.isLedgerWallet()) {
        this.notificationService.sendError(this.translocoService.translate('ui-notifications.receive-failed'), { length: 10000 });
      }
    } finally {
      receivableBlock.loading = false;
      this.walletService.endManualReceive(walletAccount.id);
      this.updatePendingBlocks();
      // Resume normal auto-receive for other sources on the same account.
      // Never retry this source automatically on manual failure/cancellation.
      if (received) {
        void this.walletService.processPendingBlocks().catch(error => {
          console.warn('Unable to resume automatic receive after manual receive.', error);
        });
      }
    }
  }

  copied() {
    this.notificationService.removeNotification('success-copied');
    this.notificationService.sendSuccess(this.translocoService.translate('ui-notifications.clipboard-copied'), { identifier: 'success-copied' });
  }

  copiedAccountAddress() {
    if (this.timeoutIdClearingRecentlyCopiedState != null) {
      clearTimeout(this.timeoutIdClearingRecentlyCopiedState);
    }
    this.recentlyCopiedAccountAddress = true;
    this.recentlyCopiedPaymentUri = false;
    this.timeoutIdClearingRecentlyCopiedState = setTimeout(
      () => {
        this.recentlyCopiedAccountAddress = false;
      },
      2000
    );
  }

  copiedPaymentUri() {
    if (this.timeoutIdClearingRecentlyCopiedState != null) {
      clearTimeout(this.timeoutIdClearingRecentlyCopiedState);
    }
    this.recentlyCopiedPaymentUri = true;
    this.recentlyCopiedAccountAddress = false;
    this.timeoutIdClearingRecentlyCopiedState = setTimeout(
      () => {
        this.recentlyCopiedPaymentUri = false;
      },
      2000
    );
  }

  toBigNumber(value: string | number | BigNumber) {
    return new BigNumber(value);
  }

  unsetSelectedAccount() {
    this.pendingAccountModel = '0';
    this.onSelectedAccountChange(this.pendingAccountModel);
  }

  getRawAmountWithoutTinyRaws(rawAmountWithTinyRaws: BigNumber): BigNumber {
    const tinyRaws =
      rawAmountWithTinyRaws.mod(this.nano);

    return rawAmountWithTinyRaws.minus(tinyRaws);
  }

  merchantModeResetState() {
    this.merchantModeAcceptedBadgeLoadFailed = false;
    this.merchantModeBadgeCandidateIndex = 0;
    this.unsetSelectedAccount();
    this.resetAmount();

    this.inMerchantModeQR = false;
    this.inMerchantModePaymentComplete = false;
  }

  merchantModeEnable() {
    this.merchantModeResetState();

    this.inMerchantMode = true;
    this.merchantModeModal.show();
  }

  merchantModeDisable() {
    this.inMerchantMode = false;
    this.inMerchantModeQR = false;
    this.inMerchantModePaymentComplete = false;
    this.merchantModeModal.hide();
  }

  merchantModeShowQR() {
    const isRequestingAnyAmount = (this.validNano === false || Number(this.amountNano) === 0);

    if(isRequestingAnyAmount === true) {
      this.resetAmount();
    }

    this.merchantModeRawRequestedTotal =
        (isRequestingAnyAmount === true)
      ? new BigNumber(0)
      : this.util.nano.mnanoToRaw(this.amountNano);

    this.merchantModeRawRequestedQR =
        (isRequestingAnyAmount === true)
      ? new BigNumber(0)
      : this.util.nano.mnanoToRaw(this.amountNano);

    this.merchantModeSeenBlockHashes =
      this.pendingBlocksForSelectedAccount.reduce<Record<string, boolean>>(
        (seenHashes, receivableBlock) => {
          seenHashes[receivableBlock.hash] = true
          return seenHashes
      },
      {}
    );

    this.merchantModeTransactionHashes = [];

    this.inMerchantModeQR = true;
  }

  merchantModeHideQR() {
    this.inMerchantModeQR = false;
  }

  onMerchantModeReceiveTransaction(transaction: Pick<Block, 'hash' | 'amount'>) {
    if (this.merchantModeRawRequestedQR === null || this.merchantModeRawRequestedTotal === null) return;
    if( this.merchantModeSeenBlockHashes[transaction.hash] != null ) {
      return;
    }

    this.merchantModeSeenBlockHashes[transaction.hash] = true;

    const receivedAmountWithTinyRaws = new BigNumber(transaction.amount);

    const receivedAmount =
      this.getRawAmountWithoutTinyRaws(receivedAmountWithTinyRaws);

    const requestedAmount =
      this.getRawAmountWithoutTinyRaws(this.merchantModeRawRequestedQR);

    if( receivedAmount.eq(requestedAmount) ) {
      this.merchantModeTransactionHashes.push(transaction.hash);

      this.merchantModeMarkCompleteWithAmount(this.merchantModeRawRequestedTotal);
    } else {
      const transactionPrompt = {
        moreThanRequested: receivedAmount.gt(requestedAmount),
        lessThanRequested: receivedAmount.lt(requestedAmount),
        amountRaw: receivedAmountWithTinyRaws,
        amountHiddenRaw: receivedAmountWithTinyRaws.mod(this.nano),
        transactionHash: transaction.hash,
      }

      this.merchantModePrompts.push(transactionPrompt);
    }
  }

  merchantModeSubtractAmountFromPrompt(prompt: MerchantPrompt, promptIdx: number) {
    if (this.merchantModeRawRequestedQR === null) return;
    const subtractedRawWithTinyRaws = prompt.amountRaw;

    const subtractedRaw =
      this.getRawAmountWithoutTinyRaws(subtractedRawWithTinyRaws);

    const newAmountRaw =
      this.merchantModeRawRequestedQR.minus(subtractedRaw);

    this.merchantModeRawRequestedQR = newAmountRaw;
    this.changeQRAmount(newAmountRaw.toFixed());

    this.merchantModeTransactionHashes.push(prompt.transactionHash);

    this.merchantModePrompts.splice(promptIdx, 1);
  }

  merchantModeMarkCompleteFromPrompt(prompt: MerchantPrompt) {
    this.merchantModeTransactionHashes.push(prompt.transactionHash);

    this.merchantModeMarkCompleteWithAmount(prompt.amountRaw);
  }

  merchantModeDiscardPrompt(promptIdx: number) {
    this.merchantModePrompts.splice(promptIdx, 1);
  }

  merchantModeMarkCompleteWithAmount(amountRaw: BigNumber) {
    this.merchantModeRawReceivedTotal = amountRaw;
    this.merchantModeRawReceivedTotalHiddenRaw = amountRaw.mod(this.nano);

    this.inMerchantModePaymentComplete = true;
    this.inMerchantModeQR = false;
  }

}
