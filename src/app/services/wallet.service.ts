import { Injectable } from '@angular/core';
import {BehaviorSubject, Subject, Subscription} from 'rxjs';
import {UtilService} from './util.service';
import {ApiService, PublishedBalanceBlock} from './api.service';
import {BigNumber} from 'bignumber.js';
import {AddressBookService} from './address-book.service';
import { isStrongWalletPassword, decryptWalletSecret, encryptWalletSecret, isLegacyWalletCiphertext, isModernWalletCiphertext, isV2WalletCiphertext, requireEncryptedWalletCiphertext } from './wallet-encryption';
import {WorkPoolService} from './work-pool.service';
import {WebsocketService, NanoConfirmation} from './websocket.service';
import {NanoBlockService} from './nano-block.service';
import {NotificationService} from './notification.service';
import {AppSettingsService} from './app-settings.service';
import {PriceService} from './price.service';
import {LedgerService, LedgerStatus, LedgerUsbModel} from './ledger.service';
import { NoPaddingZerosPipe } from 'app/pipes/no-padding-zeros.pipe';
import { LedgerAppAccessService } from './ledger-app-access.service';
import { DeviceUnlockService } from './device-unlock.service';
import { encodeWalletQr, decryptWalletQr, MAX_WALLET_QR_ACCOUNTS } from './wallet-qr-transfer';

class WalletMigrationError extends Error {}

export type WalletType = 'seed' | 'ledger' | 'privateKey' | 'expandedKey';

export interface WalletAccount {
  id: string;
  frontier: string|null;
  secret: any;
  keyPair: any;
  index: number;
  balance: BigNumber;
  pending: BigNumber;
  balanceRaw: BigNumber;
  pendingRaw: BigNumber;
  balanceFiat: number;
  pendingFiat: number;
  addressBookName: string|null;
  receivePow: boolean;
}

export interface Block {
  account: string;
  hash: string;
  amount: string | BigNumber;
  source: string;
}

export interface ReceivableBlockUpdate {
  account: string;
  sourceHash: string;
  destinationHash: string|null;
  hasBeenReceived: boolean;
}

export interface FullWallet {
  type: WalletType;
  // Optional non-secret model hint; does not replace account/seed verification.
  ledgerDeviceModel: LedgerUsbModel | null;
  seedBytes: any;
  seed: string|null;
  balance: BigNumber;
  pending: BigNumber;
  balanceRaw: BigNumber;
  pendingRaw: BigNumber;
  balanceFiat: number;
  pendingFiat: number;
  hasPending: boolean;
  updatingBalance: boolean;
  balanceInitialized: boolean;
  accounts: WalletAccount[];
  selectedAccountId: string|null;
  selectedAccount: WalletAccount|null;
  selectedAccount$: BehaviorSubject<WalletAccount|null>;
  locked: boolean;
  locked$: BehaviorSubject<boolean|false>;
  unlockModalRequested$: BehaviorSubject<boolean|false>;
  password: string;
  pendingBlocks: Block[];
  pendingBlocksUpdate$: BehaviorSubject<ReceivableBlockUpdate|null>;
  newWallet$: BehaviorSubject<boolean|false>;
  refresh$: BehaviorSubject<boolean|false>;
}

export interface BaseApiAccount {
  account_version: string;
  balance: string;
  block_count: string;
  frontier: string;
  modified_timestamp: string;
  open_block: string;
  pending: string;
  representative: string;
  representative_block: string;
  weight: string;
}

export interface WalletApiAccount extends BaseApiAccount {
  addressBookName?: string|null;
  id?: string;
}

@Injectable()
export class WalletService {
  nano = 1000000000000000000000000;
  storeKey = `nanovault-wallet`;
  // Contains only ciphertext. Never serialize the unlocked software seed.
  private walletCiphertext: string | null = null;
  private walletSecurityRevision = 0;
  private passwordWriteInProgress = false;

  // Route guards wait until the app has restored any persisted wallet.
  readonly walletLoaded$ = new BehaviorSubject<boolean>(false);

  wallet: FullWallet = {
    type: 'seed',
    ledgerDeviceModel: null,
    seedBytes: null,
    seed: '',
    balance: new BigNumber(0),
    pending: new BigNumber(0),
    balanceRaw: new BigNumber(0),
    pendingRaw: new BigNumber(0),
    balanceFiat: 0,
    pendingFiat: 0,
    hasPending: false,
    updatingBalance: false,
    balanceInitialized: false,
    accounts: [],
    selectedAccountId: null,
    selectedAccount: null,
    selectedAccount$: new BehaviorSubject<WalletAccount | null>(null),
    locked: false,
    locked$: new BehaviorSubject(false),
    unlockModalRequested$: new BehaviorSubject(false),
    password: '',
    pendingBlocks: [],
    pendingBlocksUpdate$: new BehaviorSubject<ReceivableBlockUpdate | null>(null),
    newWallet$: new BehaviorSubject(false),
    refresh$: new BehaviorSubject(false),
  };

  // Account management intentionally defers incoming notices until validation.
  // RPC reconciliation on validation restores the pending balance and menu badge.
  private accountManagementActive = false;

  setAccountManagementMode(active: boolean): void {
    this.accountManagementActive = active;
    if (active) this.notifications.removeNotification('pending-locked');
  }

  notifyPendingAfterAccountManagement(): void {
    if (this.accountManagementActive || !this.isConfigured() || !this.hasPendingTransactions()) return;
    if (this.appSettings.settings.pendingOption === 'manual') {
      this.notifications.sendWarning('Incoming transaction(s) found - Set to be received manually', {
        identifier: 'pending-locked', length: 10000
      });
    } else {
      this.showLockedReceiveNotice('New incoming transaction(s) - Unlock the wallet to receive');
    }
  }

  // The existing wallet widget owns the password and device-unlock UI.
  // Offer its modal on an explicit user click; never unlock or receive automatically.
  showLockedReceiveNotice(message: string): void {
    if (this.accountManagementActive || !this.isConfigured() ||
        !this.wallet.locked || this.isLedgerWallet()) return;
    this.notifications.sendWarning(message, {
      length: 10000,
      identifier: 'pending-locked',
      action: {labelKey: 'ui-notifications.unlock-wallet-action',
        run: () => this.requestPendingWalletUnlock()}
    });
  }

  requestPendingWalletUnlock(): void {
    // Avoid a stale toast opening a modal after unlock or a wallet switch.
    if (!this.isConfigured() || !this.wallet.locked || this.isLedgerWallet()) return;
    this.notifications.removeNotification('pending-locked');
    this.wallet.unlockModalRequested$.next(true);
  }

  // Reflect account additions, removals and wallet replacement in Web Push enrollment.
  readonly accountsChanged$ = new Subject<void>();
  processingPending = false;
  private reconcilingReceive = false;
  // A manual receive may be waiting for wallet unlock. Reserve its account
  // before showing the unlock dialog so unlockWallet() cannot concurrently
  // auto-receive from that account. Other accounts may still auto-receive.
  private readonly manualReceiveAccounts = new Set<string>();

  beginManualReceive(accountId: string): boolean {
    if (this.manualReceiveAccounts.has(accountId)) return false;
    this.manualReceiveAccounts.add(accountId);
    return true;
  }

  endManualReceive(accountId: string): void {
    this.manualReceiveAccounts.delete(accountId);
  }

  // Session-local, non-persistent safety guard. An explicit Ledger refusal must
  // not be overridden by periodic balance reloads, WS events or reconnection.
  // Manual receive remains available via Account Details.
  private readonly rejectedAutoReceiveHashes = new Set<string>();
  successfulBlocks: string[] = [];
  trackedHashes: string[] = [];
  // Coalesce confirmations arriving while a previous balance RPC is still running.
  private balanceRefreshQueued = false;
  private balanceRefreshPromise: Promise<void> | null = null;
  private readonly balanceReconciliations = new Map<WalletAccount, PublishedBalanceBlock>();

  constructor(
    private util: UtilService,
    private api: ApiService,
    private appSettings: AppSettingsService,
    private addressBook: AddressBookService,
    private price: PriceService,
    private workPool: WorkPoolService,
    private websocket: WebsocketService,
    private nanoBlock: NanoBlockService,
    private ledgerService: LedgerService,
    private noZerosPipe: NoPaddingZerosPipe,
    private notifications: NotificationService) {
    // A reconnect must verify the actual Ledger against this wallet, even
    // after restart or when switching between USB and Bluetooth.
    this.ledgerService.configuredWalletAccount = () => {
      if (!this.isLedgerWallet()) return null;
      const account = this.wallet.accounts[0];
      return account ? { index: account.index, id: account.id } : null;
    };
    // A different device can share the same recovery seed. If it passes the
    // account check, update the capability hint for the last verified model.
    this.ledgerService.onVerifiedDeviceModel = (model: LedgerUsbModel) => {
      if (!this.isLedgerWallet() || !this.wallet.accounts.length ||
          this.wallet.ledgerDeviceModel === model) return;
      this.wallet.ledgerDeviceModel = model;
      this.saveWalletExport();
      console.info('[Ledger USB] verified model saved', { model });
    };
    this.nanoBlock?.ledgerReceiveRejected$?.subscribe(({ account, sourceBlock }) => {
      if (this.isLedgerWallet() && this.wallet.accounts.some(a => a.id === account)) {
        this.rejectedAutoReceiveHashes.add(sourceBlock);
      }
    });
    // All local publication paths (including signed offline blocks) share
    // ApiService.process. Balance reconciliation must not depend on Ledger
    // availability or on the WebSocket delivering the block confirmation.
    this.api?.balanceBlockPublished$?.subscribe(block => {
      const account = this.wallet.accounts.find(a => a.id === block.account);
      if (account) {
        if (block.receivedSource) this.rememberReceivedSource(block.receivedSource);
        void this.reconcilePublishedBalanceBlock(account, block);
      }
    });
    this.websocket.newTransactions$.subscribe(async (transaction) => {
      if (!transaction) return; // Not really a new transaction
      console.log('New Transaction', transaction);
      let shouldNotify = false;
      if (this.appSettings.settings.minimumReceive) {
        const minAmount = this.util.nano.mnanoToRaw(this.appSettings.settings.minimumReceive);
        if ((new BigNumber(transaction.amount)).gte(minAmount)) {
          shouldNotify = true;
        }
      } else {
        shouldNotify = true;
      }

      const walletAccountIDs = this.wallet.accounts.map(a => a.id);

      const isConfirmedIncomingTransactionForOwnWalletAccount = (
          (transaction.block.type === 'state')
        && (transaction.block.subtype === 'send')
        && ( walletAccountIDs.includes(transaction.block.link_as_account) === true )
      );

      const isConfirmedSendTransactionFromOwnWalletAccount = (
          (transaction.block.type === 'state')
        && (transaction.block.subtype === 'send')
        && ( walletAccountIDs.includes(transaction.block.account) === true )
      );

      const isConfirmedReceiveTransactionFromOwnWalletAccount = (
          (transaction.block.type === 'state')
        && (transaction.block.subtype === 'receive')
        && ( walletAccountIDs.includes(transaction.block.account) === true )
      );

      if (isConfirmedIncomingTransactionForOwnWalletAccount === true) {
        if (shouldNotify === true) {
          // Account Add / Hide is a temporary management view. Keep the
          // receive state updated but defer the notice until explicit Validate.
          if (this.accountManagementActive) {
            // A fresh RPC snapshot below still records the incoming block.
          } else if (this.wallet.locked && this.appSettings.settings.pendingOption !== 'manual') {
            this.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
          } else if (this.appSettings.settings.pendingOption === 'manual') {
            this.notifications.sendWarning(`New incoming transaction - Set to be received manually`, { length: 10000, identifier: 'pending-locked' });
          }
        } else {
          console.log(
            `Found new incoming block that was below minimum receive amount: `,
            transaction.amount,
            this.appSettings.settings.minimumReceive
          );
        }
        await this.processStateBlock(transaction);
      } else if (isConfirmedSendTransactionFromOwnWalletAccount === true) {
        shouldNotify = true;
        await this.processStateBlock(transaction);
      } else if (isConfirmedReceiveTransactionFromOwnWalletAccount === true) {
        shouldNotify = true;
      }

      // Find if the source or destination is a tracked address in the address book
      // This is a send transaction (to tracked account or from tracked account)
      if (((walletAccountIDs.indexOf(transaction.block.link_as_account) === -1 &&
          transaction.block.type === 'state' &&
          (transaction.block.subtype === 'send' || transaction.block.subtype === 'receive')) ||
          transaction.block.subtype === 'change') &&
          (this.addressBook.getTransactionTrackingById(transaction.block.link_as_account) ||
           this.addressBook.getTransactionTrackingById(transaction.block.account))) {
        // Deduplicate notifications only; duplicate confirmations must still
        // reach balance reconciliation, particularly after a stale RPC read.
        if ((shouldNotify || transaction.block.subtype === 'change') &&
            !this.trackedHashes.includes(transaction.hash)) {
          const trackedAmount = this.util.nano.rawToMnano(transaction.amount);
          this.trackedHashes.push(transaction.hash);
          const addressLink = transaction.block.link_as_account;
          const address = transaction.block.account;
          const rep = transaction.block.representative;
          const accountHrefLink = `<a href="/account/${addressLink}">${this.addressBook.getAccountName(addressLink)}</a>`;
          const accountHref = `<a href="/account/${address}">${this.addressBook.getAccountName(address)}</a>`;

          if (transaction.block.subtype === 'send') {
            // Incoming transaction
            if (this.addressBook.getTransactionTrackingById(addressLink)) {
              this.notifications.sendInfo(`Tracked address ${accountHrefLink} can now receive ${trackedAmount} Ӿ`, { length: 10000 });
              console.log(`Tracked incoming block to: ${addressLink} - Ӿ${trackedAmount}`);
            }
            // Outgoing transaction
            if (this.addressBook.getTransactionTrackingById(address)) {
              this.notifications.sendInfo(`Tracked address ${accountHref} sent ${trackedAmount} Ӿ`, { length: 10000 });
              console.log(`Tracked send block from: ${address} - Ӿ${trackedAmount}`);
            }
          } else if (transaction.block.subtype === 'receive' && this.addressBook.getTransactionTrackingById(address)) {
            // Receive transaction
            this.notifications.sendInfo(`Tracked address ${accountHref} received incoming ${trackedAmount} Ӿ`, { length: 10000 });
            console.log(`Tracked receive block to: ${address} - Ӿ${trackedAmount}`);
          } else if (transaction.block.subtype === 'change' && this.addressBook.getTransactionTrackingById(address)) {
            // Change transaction
            this.notifications.sendInfo(`Tracked address ${accountHref} changed its representative to ${rep}`, { length: 10000 });
            console.log(`Tracked change block of: ${address} - Rep: ${rep}`);
          }
        } else if (!shouldNotify && transaction.block.subtype !== 'change') {
          console.log(
            `Found new transaction on watch-only account that was below minimum receive amount: `,
            transaction.amount,
            this.appSettings.settings.minimumReceive
          );
        }
      }

      // TODO: We don't really need to call to update balances, we should be able to balance on our own from here
      // I'm not sure about that because what happens if the websocket is disconnected and misses a transaction?
      // won't the balance be incorrect if relying only on the websocket? / Json

      const shouldReloadBalances = (
          (shouldNotify === true)
        && (
            (isConfirmedIncomingTransactionForOwnWalletAccount === true)
          || (isConfirmedSendTransactionFromOwnWalletAccount === true)
          || (isConfirmedReceiveTransactionFromOwnWalletAccount === true)
        )
      );

      if (shouldReloadBalances === true) {
        await this.reloadBalances().catch(() => {
          this.notifications.sendWarning('Unable to refresh balances. Check your connection.');
        });
      }
    });

    // Subscriptions only deliver future WebSocket confirmations. A confirmation
    // missed during a network outage must be recovered from the RPC node.
    this.websocket.connected$.subscribe(() => {
      if (!this.wallet.accounts.length) return;
      this.reloadBalances().catch(() => {
        this.notifications.sendWarning('Unable to refresh balances. Check your connection.');
      });
    });

    this.ledgerService.ledgerStatus$.subscribe(({ status }) => {
      if (status !== LedgerStatus.READY || this.ledgerService.configuringWallet) return;
      this.ledgerService.clearPendingReconnect();
      if (this.isLedgerWallet() && this.wallet.pendingBlocks.length) {
        this.processPendingBlocks();
      }
    });

    this.addressBook.addressBook$.subscribe(newAddressBook => {
      this.reloadAddressBook();
    });
  }

  async processStateBlock(transaction: NanoConfirmation) {
    // If we have a minimum receive,  once we know the account... add the amount to wallet pending? set pending to true
    if (transaction.block.subtype === 'send' && transaction.block.link_as_account) {
      // This is an incoming send block, we want to perform a receive
      const walletAccount = this.wallet.accounts.find(a => a.id === transaction.block.link_as_account);
      if (!walletAccount) return; // Not for our wallet?

      const txAmount = new BigNumber(transaction.amount);
      let aboveMinimumReceive = true;

      if (this.appSettings.settings.minimumReceive) {
        const minAmount = this.util.nano.mnanoToRaw(this.appSettings.settings.minimumReceive);
        aboveMinimumReceive = txAmount.gte(minAmount);
      }

      if (aboveMinimumReceive === true) {
        const isNewBlock = this.addPendingBlock(walletAccount.id, transaction.hash, txAmount, transaction.account);

        if (isNewBlock === true) {
          this.wallet.pending = this.wallet.pending.plus(txAmount);
          this.wallet.pendingRaw = this.wallet.pendingRaw.plus(txAmount.mod(this.nano));
          this.wallet.pendingFiat += this.util.nano.rawToMnano(txAmount).times(this.price.price.lastPrice).toNumber();
          this.wallet.hasPending = true;
        }
      }

      await this.processPendingBlocks();
    } else {
      // Not a send to us, which means it was a block posted by us.  We shouldnt need to do anything...
      const walletAccount = this.wallet.accounts.find(a => a.id === transaction.block.link_as_account);
      if (!walletAccount) return; // Not for our wallet?
    }
  }

  reloadAddressBook() {
    this.wallet.accounts.forEach(account => {
      account.addressBookName = this.addressBook.getAccountName(account.id);
    });
  }

  getWalletAccount(accountID: string): WalletAccount | undefined {
    return this.wallet.accounts.find(a => a.id === accountID);
  }


  async patchOldSavedData() {
    // Look for saved accounts using an xrb_ prefix
    const walletData = localStorage.getItem(this.storeKey);
    if (!walletData) return;

    const walletJson = JSON.parse(walletData);

    if (walletJson.accounts) {
      const newAccounts = walletJson.accounts.map((account: { id: string; index: number }) => {
        if (account.id.indexOf('xrb_') !== -1) {
          account.id = account.id.replace('xrb_', 'nano_');
        }
        return account;
      });

      walletJson.accounts = newAccounts;
    }

    localStorage.setItem(this.storeKey, JSON.stringify(walletJson));

    return;
  }

  async loadStoredWallet() {
    this.resetWallet();

    const walletData = localStorage.getItem(this.storeKey);
    if (!walletData) return this.wallet;

    const walletJson = JSON.parse(walletData);
    const walletType = walletJson.type || 'seed';
    this.wallet.type = walletType;
    if (walletType === 'seed' || walletType === 'privateKey' || walletType === 'expandedKey') {
      // v2 writes explicitly label ciphertext; v1 stored the ciphertext under 'seed'.
      const storedCiphertext = requireEncryptedWalletCiphertext(walletJson.ciphertext || walletJson.seed);
      this.wallet.seed = storedCiphertext;
      this.wallet.seedBytes = null;
      this.walletCiphertext = storedCiphertext;
      this.wallet.locked = true;
      this.wallet.locked$.next(true);
    }
    if (walletType === 'ledger') {
      // Old wallet exports have no model metadata: do not assume a Nano S Plus.
      const model: unknown = walletJson.ledgerDeviceModel;
      this.wallet.ledgerDeviceModel =
        model === 'nanoS' || model === 'nanoSPlus' || model === 'nanoX' ? model : null;
    }

    if (walletJson.accounts && walletJson.accounts.length) {
      walletJson.accounts.forEach((account: { id: string; index: number }) => this.loadWalletAccount(account.index, account.id));
    }

    this.wallet.selectedAccountId = walletJson.selectedAccountId || null;
    this.accountsChanged$?.next();

    return this.wallet;
  }

  // Using full list of indexes is the latest standard with back compatability with accountsIndex
  async loadImportedWallet(seed: string, password: string, accountsIndex: number, indexes: Array<number>, walletType: WalletType,
    importedCiphertext?: string, replacement?: string, stillActive = () => true) {
    if (walletType === 'ledger') return false;
    const revision = this.walletSecurityRevision;
    const binding = this.walletCiphertext;
    if (importedCiphertext && await decryptWalletSecret(importedCiphertext, password, walletType) !== seed) {
      throw new Error('Imported wallet ciphertext does not match its secret');
    }
    const legacy = !!importedCiphertext && isLegacyWalletCiphertext(importedCiphertext);
    if (legacy && (!replacement || replacement === password || !isStrongWalletPassword(replacement))) return false;
    const nextPassword = legacy ? replacement! : password;
    if (!isStrongWalletPassword(nextPassword)) return false;
    // Stage both modern and historical imports, including v2 -> v3. Never
    // replace the live wallet on validation, derivation or persistence failure.
    if (accountsIndex > 0 && (!Number.isSafeInteger(accountsIndex) || accountsIndex > 10000)) return false;
    const ids = walletType !== 'seed' ? [0] : accountsIndex > 0
      ? Array.from({ length: accountsIndex }, (_, i) => i) : indexes;
    if (!Array.isArray(ids) || !ids.length || ids.length > 10000 ||
        new Set(ids).size !== ids.length || ids.some(i => !Number.isInteger(i) || i < 0 || i > 0xffffffff)) return false;
    await this.installSoftwareWallet(seed, nextPassword, {kind: walletType, indexes: ids},
      () => stillActive() && revision === this.walletSecurityRevision && binding === this.walletCiphertext);
    return true;
  }

  /** Encrypt or explicitly re-encrypt an unlocked software wallet before persisting it. */
  async setSoftwareWalletPassword(password: string): Promise<void> {
    if (this.wallet.type === 'ledger' || this.wallet.locked || !this.wallet.seed) {
      throw new Error('An unlocked software wallet is required');
    }
    if (this.passwordWriteInProgress) throw new Error('Wallet password write already in progress');

    const revision = this.walletSecurityRevision;
    const secret = this.wallet.seed;
    const kind = this.wallet.type;
    const previousEncrypted = this.walletCiphertext;
    const previousPassword = this.wallet.password;
    this.passwordWriteInProgress = true;
    try {
      // Do not touch the previous backup until authenticated encryption succeeds.
      const encrypted = await encryptWalletSecret(secret, password, kind);
      // A lock/reset (even followed by an unlock) invalidates the pending write.
      if (revision !== this.walletSecurityRevision || this.wallet.locked ||
          this.wallet.seed !== secret || this.wallet.type !== kind ||
          this.walletCiphertext !== previousEncrypted || this.wallet.password !== previousPassword) {
        throw new Error('Wallet changed during password encryption');
      }
      this.walletCiphertext = encrypted;
      this.wallet.password = password;
      try {
        this.saveWalletExport();
      } catch (err) {
        this.walletCiphertext = previousEncrypted;
        this.wallet.password = previousPassword;
        throw err;
      }
      // Only a committed password rotation invalidates the old device wrapper.
      DeviceUnlockService.removeStored('wallet');
    } finally {
      this.passwordWriteInProgress = false;
    }
  }

  canExportPortableWalletQr(): boolean {
    return this.wallet.type !== 'ledger' && !this.wallet.locked && !!this.wallet.seed &&
      isModernWalletCiphertext(this.walletCiphertext || '') &&
      isStrongWalletPassword(this.wallet.password) &&
      this.wallet.accounts.length > 0 && this.wallet.accounts.length <= MAX_WALLET_QR_ACCOUNTS;
  }

  async generatePortableWalletQr(): Promise<string> {
    const { seed, password, type } = this.wallet;
    if (!seed || type === 'ledger' || !this.canExportPortableWalletQr() || this.passwordWriteInProgress) {
      throw new Error('Unlocked modern wallet required');
    }
    const revision = this.walletSecurityRevision;
    const binding = this.walletCiphertext;
    const indexes = this.wallet.accounts.map(a => a.index);
    const code = await encodeWalletQr(seed, password, type, indexes);
    if (revision !== this.walletSecurityRevision || this.wallet.locked ||
        this.wallet.seed !== seed || this.wallet.password !== password || this.wallet.type !== type ||
        this.passwordWriteInProgress || binding !== this.walletCiphertext ||
        JSON.stringify(indexes) !== JSON.stringify(this.wallet.accounts.map(a => a.index))) {
      throw new Error('Wallet changed during QR export');
    }
    return code;
  }

  /** Discover accounts and stage a portable encrypted backup without altering the live wallet. */
  async prepareSoftwareMigrationQr(secret: string, password: string, kind: Exclude<WalletType, 'ledger'>): Promise<string> {
    const indexes: number[] = [];
    if (kind === 'seed') {
      const bytes = this.util.hex.toUint8(secret);
      try {
        for (let offset = 0; offset < 20; offset += 10) {
          const accounts = new Map<string, { index: number; publicKey: string }>();
          for (let index = offset; index < offset + 10; index++) {
            const accountSecret = this.util.account.generateAccountSecretKeyBytes(bytes, index);
            const pair = this.util.account.generateAccountKeyPair(accountSecret);
            const address = this.util.account.getPublicAccountID(pair.publicKey);
            accounts.set(address, { index, publicKey: this.util.uint8.toHex(pair.publicKey).toUpperCase() });
            accountSecret.fill(0);
            pair.secretKey.fill(0);
          }
          const response = await this.api.accountsFrontiers([...accounts.keys()]).catch(() => null);
          for (const [address, frontier] of Object.entries(response?.frontiers || {})) {
            const account = accounts.get(address);
            if (account && typeof frontier === 'string' && this.util.nano.isValidHash(frontier) && frontier !== account.publicKey) indexes.push(account.index);
          }
        }
      } finally { bytes.fill(0); }
    }
    return encodeWalletQr(secret, password, kind, indexes.length ? indexes : [0]);
  }

  /** Stage all cryptography and account derivation before touching the destination. */
  async importPortableWalletQr(code: string, password: string, replaceConfirmed: boolean,
      stillActive: () => boolean, refresh = true): Promise<void> {
    const canReplace = () => !this.isConfigured() || (replaceConfirmed && !this.isLocked());
    if (!canReplace() || this.passwordWriteInProgress || !stillActive()) throw new Error('Wallet replacement not authorized');
    const revision = this.walletSecurityRevision;
    const binding = this.walletCiphertext;
    const { transfer, secret } = await decryptWalletQr(code, password);
    // Transfer AAD is domain-separated; the stored wallet uses normal v2 AAD.
    await this.installSoftwareWallet(secret, password, transfer, () =>
      stillActive() && canReplace() && revision === this.walletSecurityRevision && binding === this.walletCiphertext, refresh);
  }

  private commitSoftwareBackup(backup: { type: WalletType; accounts: { id: string; index: number }[];
      selectedAccountId: string | null; ciphertext: string; locked: true }) {
    if (this.appSettings.settings.walletStore === 'none') this.removeWalletData();
    else localStorage.setItem(this.storeKey, JSON.stringify(backup));
  }

  private async installSoftwareWallet(secret: string, password: string,
      transfer: { kind: Exclude<WalletType, 'ledger'>; indexes: number[] }, stillActive: () => boolean, refresh = true) {
    const seedBytes = this.util.hex.toUint8(secret);
    const accounts = transfer.indexes.map(index => {
      const accountBytes = transfer.kind === 'seed'
        ? this.util.account.generateAccountSecretKeyBytes(seedBytes, index) : seedBytes;
      const keyPair = this.util.account.generateAccountKeyPair(accountBytes, transfer.kind === 'expandedKey');
      return this.createKeyedAccount(index, accountBytes, keyPair);
    });
    const ciphertext = await encryptWalletSecret(secret, password, transfer.kind);
    if (!stillActive() || this.passwordWriteInProgress) throw new Error('Wallet changed during setup');
    // A storage error must happen before the current wallet is reset.
    this.commitSoftwareBackup({
      type: transfer.kind, accounts: accounts.map(a => ({ id: a.id, index: a.index })),
      selectedAccountId: null, ciphertext, locked: true,
    });
    const previousIds = this.wallet.accounts.map(a => a.id);
    this.resetWallet(false);
    this.walletCiphertext = ciphertext;
    this.wallet.type = transfer.kind;
    this.wallet.seed = secret;
    this.wallet.seedBytes = seedBytes;
    this.wallet.password = password;
    this.wallet.accounts = accounts;
    // The previous device binding no longer matches even if removing it fails.
    try { DeviceUnlockService.removeStored('wallet'); } catch { /* storage unavailable */ }
    try {
      if (previousIds.length) this.websocket.unsubscribeAccounts(previousIds);
      this.websocket.subscribeAccounts(accounts.map(a => a.id));
    } catch { /* transport failure cannot undo the committed local wallet */ }
    this.accountsChanged$?.next();
    if (refresh) void this.reloadBalances().catch(() => { /* offline import remains successful */ });
  }

  /** Binds device unlock to the actual encrypted wallet, never to a seed or a Ledger. */
  getDeviceUnlockBinding(): string | null {
    return this.wallet.type !== 'ledger' && this.walletCiphertext
      ? this.wallet.type + ':' + this.walletCiphertext : null;
  }

  needsWalletKdfUpgrade(): boolean {
    return this.wallet.type !== 'ledger' && isV2WalletCiphertext(this.walletCiphertext || '');
  }

  isLegacySoftwareWallet(): boolean {
    return this.wallet.type !== 'ledger' && isLegacyWalletCiphertext(this.walletCiphertext || '');
  }

  generateExportData() {
    const exportData: any = { indexes: this.wallet.accounts.map(a => a.index) };
    if (this.wallet.type !== 'ledger') {
      const ciphertext = this.walletCiphertext;
      if (!ciphertext || !(isModernWalletCiphertext(ciphertext) || isLegacyWalletCiphertext(ciphertext))) {
        throw new Error('Wallet has not been securely encrypted for export');
      }
      if (this.wallet.type === 'seed') exportData.seed = ciphertext;
      if (this.wallet.type === 'privateKey') exportData.privateKey = ciphertext;
      if (this.wallet.type === 'expandedKey') exportData.expandedKey = ciphertext;
    }
    return exportData;
  }

  /**
   * A v2 backup must open in the same HTTPS Nault deployment that generated it.
   * The upstream nault.cc instance is not guaranteed to understand our v2 format.
   * Desktop and localhost builds have no portable QR import origin: use JSON.
   */
  canExportWalletQr(): boolean {
    if (this.wallet.type === 'ledger' || isLegacyWalletCiphertext(this.walletCiphertext || '')) return true;
    return isModernWalletCiphertext(this.walletCiphertext || '') &&
      window.location.protocol === 'https:' &&
      !!window.location.hostname &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';
  }

  generateExportUrl() {
    if (!this.canExportWalletQr()) {
      throw new Error('A v2 wallet QR requires a public HTTPS origin; export JSON instead');
    }
    const exportData = this.generateExportData();
    const base64Data = btoa(JSON.stringify(exportData));
    const base = this.wallet.type !== 'ledger' && isModernWalletCiphertext(this.walletCiphertext || '')
      ? window.location.origin : 'https://nault.cc';
    return base + '/import-wallet#' + base64Data;
  }

  lockWallet() {
    if (!this.wallet.seed || !this.wallet.password || !this.walletCiphertext || this.wallet.locked) return false;
    this.walletSecurityRevision = (this.walletSecurityRevision ?? 0) + 1;
    this.wallet.seed = this.walletCiphertext;
    this.wallet.seedBytes = null;
    this.wallet.accounts.forEach(a => { a.keyPair = null; a.secret = null; });
    this.wallet.locked = true;
    this.wallet.locked$.next(true);
    this.wallet.password = '';
    this.saveWalletExport();
    return true;
  }

  async unlockWallet(password: string, replacement?: string, stillActive = () => true, viaDevice = false): Promise<boolean> {
    if (this.wallet.seed === null || !this.wallet.locked || this.wallet.type === 'ledger') return false;
    try {
      const revision = this.walletSecurityRevision;
      const legacy = this.isLegacySoftwareWallet();
      if (legacy && (!replacement || replacement === password || !isStrongWalletPassword(replacement))) return false;
      const ciphertext = this.wallet.seed;
      // Do not invalidate the only usable device credential: a v2 wallet
      // opened via PRF/Touch ID is migrated on the next manual password unlock.
      // Password unlock proves the recovery credential is known to the user.
      const upgrade = legacy || (isV2WalletCiphertext(ciphertext) && !viaDevice);
      const nextPassword = legacy ? replacement! : password;
      const secret = await decryptWalletSecret(ciphertext, password, this.wallet.type);
      const seedBytes = this.util.hex.toUint8(secret);
      const accountKeys = this.wallet.accounts.map(account => {
        const key = this.wallet.type === 'seed'
          ? this.util.account.generateAccountSecretKeyBytes(seedBytes, account.index)
          : seedBytes;
        return { key, keyPair: this.util.account.generateAccountKeyPair(key, this.wallet.type === 'expandedKey') };
      });
      let next = ciphertext;
      if (upgrade) {
        try {
          next = await encryptWalletSecret(secret, nextPassword, this.wallet.type);
          if (await decryptWalletSecret(next, nextPassword, this.wallet.type) !== secret) throw new Error();
        }
        catch { throw new WalletMigrationError(); }
      }
      if (!stillActive() || !this.wallet.locked || revision !== this.walletSecurityRevision ||
          ciphertext !== this.walletCiphertext || ciphertext !== this.wallet.seed) return false;
      if (upgrade) {
        // Commit while still locked. A failed write must never publish an unlocked session.
        const backup = this.generateWalletExport();
        backup.ciphertext = next;
        backup.selectedAccountId = this.wallet.selectedAccountId || backup.selectedAccountId;
        try {
          this.commitSoftwareBackup(backup);
        } catch { throw new WalletMigrationError(); }
        this.walletCiphertext = next;
        try { DeviceUnlockService.removeStored('wallet'); } catch { /* old binding is invalid */ }
      }
      this.wallet.seed = secret;
      this.wallet.seedBytes = seedBytes;
      this.wallet.accounts.forEach((account, i) => {
        account.secret = accountKeys[i].key;
        account.keyPair = accountKeys[i].keyPair;
      });
      this.wallet.password = nextPassword;
      this.wallet.locked = false;
      this.wallet.locked$.next(false);
      this.notifications.removeNotification('pending-locked');
      this.processPendingBlocks();
      if (!upgrade) this.saveWalletExport();
      return true;
    } catch (error) {
      if (error instanceof WalletMigrationError) throw error;
      return false;
    }
  }

  async createWalletFromSeed(seed: string) {
    this.resetWallet();

    this.wallet.seed = seed;
    this.wallet.seedBytes = this.util.hex.toUint8(seed);

    await this.scanAccounts();
  }

  async scanAccounts() {
    const usedIndices = [];

    const NAULT_ACCOUNTS_LIMIT = 20;
    const ACCOUNTS_PER_API_REQUEST = 10;

    const batchesCount = NAULT_ACCOUNTS_LIMIT / ACCOUNTS_PER_API_REQUEST;

    // Getting accounts...
    for (let batchIdx = 0; batchIdx < batchesCount; batchIdx++) {
      const batchAccounts: Record<string, {index: number; publicKey: string}> = {};
      const batchAccountsArray = [];
      for (let i = 0; i < ACCOUNTS_PER_API_REQUEST; i++) {
        const index = batchIdx * ACCOUNTS_PER_API_REQUEST + i;

        let accountAddress = '';
        let accountPublicKey = '';

        if (this.wallet.type === 'seed') {
          const accountBytes = this.util.account.generateAccountSecretKeyBytes(this.wallet.seedBytes, index);
          const accountKeyPair = this.util.account.generateAccountKeyPair(accountBytes);
          accountPublicKey = this.util.uint8.toHex(accountKeyPair.publicKey).toUpperCase();
          accountAddress = this.util.account.getPublicAccountID(accountKeyPair.publicKey);

        } else if (this.wallet.type === 'ledger') {
          const account: any = await this.ledgerService.getLedgerAccount(index);
          accountAddress = account.address.replace('xrb_', 'nano_');
          accountPublicKey = account.publicKey.toUpperCase();

        } else {
          return false;
        }

        batchAccounts[accountAddress] = {
          index: index,
          publicKey: accountPublicKey,
        };
        batchAccountsArray.push(accountAddress);
      }

      // Checking frontiers...
      const batchResponse = await this.api.accountsFrontiers(batchAccountsArray);
      if (batchResponse) {
        for (const accountID in batchResponse.frontiers) {
          if (batchResponse.frontiers.hasOwnProperty(accountID)) {
            const frontier = batchResponse.frontiers[accountID];
            const frontierIsValidHash = this.util.nano.isValidHash(frontier);

            if (frontierIsValidHash === true) {
              if (frontier !== batchAccounts[accountID].publicKey) {
                usedIndices.push(batchAccounts[accountID].index);
              }
            }
          }
        }
      }
    }

    // Add accounts
    if (usedIndices.length > 0) {
      for (const index of usedIndices) {
        await this.addWalletAccount(index, false);
      }
    } else {
      await this.addWalletAccount(0, false);
    }

    // Reload balances for all accounts
    this.reloadBalances().catch(() => this.notifications.sendWarning('Unable to refresh balances. Check your connection.'));
  }

  async createNewWallet(seed: string, password: string, stillActive = () => true): Promise<void> {
    const revision = this.walletSecurityRevision;
    const binding = this.walletCiphertext;
    if (this.passwordWriteInProgress) throw new Error('Wallet is busy');
    // Keep the live wallet and subscriptions intact until the first encrypted write succeeds.
    // The setup screen handles the separate, non-blocking balance refresh after success.
    await this.installSoftwareWallet(seed, password, { kind: 'seed', indexes: [0] }, () =>
      stillActive() && this.walletSecurityRevision === revision && this.walletCiphertext === binding, false);
  }

  /**
   * Discover accounts on a newly connected Ledger without touching the
   * currently configured wallet. Switching USB/Bluetooth is NOT a wallet
   * replacement, and failed discovery must leave the old wallet intact.
   */
  async prepareLedgerReplacementAccounts(): Promise<WalletAccount[]> {
    const usedIndices: number[] = [];
    const accountIds = new Map<number, string>();
    let scanOnline = true;
    const accountsPerRequest = 10;
    const accountsLimit = 20;

    for (let offset = 0; offset < accountsLimit; offset += accountsPerRequest) {
      const accountMetadata: Record<string, {index: number; publicKey: string}> = {};
      const accountAddresses: string[] = [];
      for (let index = offset; index < offset + accountsPerRequest; index++) {
        const account = await this.ledgerService.getLedgerAccount(index);
        const address: string = account.address.replace('xrb_', 'nano_');
        accountMetadata[address] = { index, publicKey: account.publicKey.toUpperCase() };
        accountIds.set(index, address);
        accountAddresses.push(address);
      }

      // Hardware account #0 is available offline. RPC is only necessary to
      // discover which *additional* indices have been used previously.
      const result = await this.api.accountsFrontiers(accountAddresses).catch(() => null);
      if (!result || !result.frontiers) {
        scanOnline = false;
        break;
      }
      for (const [address, frontier] of Object.entries(result.frontiers)) {
        const metadata = accountMetadata[address];
        if (metadata && typeof frontier === 'string' && this.util.nano.isValidHash(frontier) &&
            frontier !== metadata.publicKey) {
          usedIndices.push(metadata.index);
        }
      }
    }

    // A hardware swap during the 20-index scan must never create a mixed wallet.
    const deviceCheck = await this.ledgerService.getLedgerAccount(0);
    if (deviceCheck.address.replace('xrb_', 'nano_') !== accountIds.get(0)) {
      throw new Error('Ledger changed during account discovery. Please retry.');
    }

    // Without RPC, show only the device's real account #0; never reuse
    // addresses belonging to a previously stored hardware wallet.
    const indices = scanOnline && usedIndices.length ? usedIndices : [0];
    const candidates: WalletAccount[] = [];
    for (const index of indices) {
      const account = await this.createLedgerAccount(index);
      // Reject a device swap halfway through the scan.
      if (account.id !== accountIds.get(index)) throw new Error('Ledger changed during account discovery. Please retry.');
      candidates.push(account);
    }
    return candidates;
  }

  /** Refuse a stale setup if the destination wallet is locked or changed during discovery. */
  captureLedgerReplacementGuard(): () => boolean {
    const revision = this.walletSecurityRevision;
    const binding = this.walletCiphertext;
    const initiallyAuthorized = !this.isLocked() && !this.passwordWriteInProgress;
    return () => initiallyAuthorized && !this.isLocked() && !this.passwordWriteInProgress &&
      revision === this.walletSecurityRevision && binding === this.walletCiphertext;
  }

  /** Activate the hardware accounts prepared by the explicit setup flow. */
  activatePreparedLedgerWallet(accounts: WalletAccount[], destinationUnchanged: () => boolean): void {
    if (this.isLocked() || this.passwordWriteInProgress || !destinationUnchanged()) {
      throw new Error('Wallet replacement not authorized');
    }
    if (!accounts.length) throw new Error('Ledger account list is empty.');
    this.resetWallet();
    this.wallet.type = 'ledger';
    // Save only the model that was actually read from the connected hardware.
    // The cryptographic account check remains independent of this hint.
    this.wallet.ledgerDeviceModel = this.ledgerService.connectedDeviceModel;
    this.wallet.accounts = accounts;
    this.websocket.subscribeAccounts(accounts.map(account => account.id));
    this.saveWalletExport();
    this.accountsChanged$?.next();
    this.informNewWallet();
    void this.reloadBalances().catch(() =>
      this.notifications.sendWarning('Unable to refresh balances. Check your connection.'));
  }

  async createLedgerWallet() {
    // this.resetWallet(); Now done earlier to ensure user not sending to wrong account

    this.wallet.type = 'ledger';
    this.wallet.ledgerDeviceModel = this.ledgerService.connectedDeviceModel;

    await this.scanAccounts();

    return this.wallet;
  }

  async createWalletFromSingleKey(key: string, expanded: boolean) {
    this.resetWallet();

    this.wallet.type = expanded ? 'expandedKey' : 'privateKey';
    this.wallet.seed = key;
    this.wallet.seedBytes = this.util.hex.toUint8(key);

    this.wallet.accounts.push(this.createSingleKeyAccount(expanded));
    await this.reloadBalances();
    this.saveWalletExport();
  }

  async createLedgerAccount(index: number): Promise<WalletAccount> {
    const account: any = await this.ledgerService.getLedgerAccount(index);

    const accountID = account.address;
    const nanoAccountID = accountID.replace('xrb_', 'nano_');
    const addressBookName = this.addressBook.getAccountName(nanoAccountID);

    const newAccount: WalletAccount = {
      id: nanoAccountID,
      frontier: null,
      secret: null,
      keyPair: null,
      balance: new BigNumber(0),
      pending: new BigNumber(0),
      balanceRaw: new BigNumber(0),
      pendingRaw: new BigNumber(0),
      balanceFiat: 0,
      pendingFiat: 0,
      index: index,
      addressBookName,
      receivePow: false,
    };

    return newAccount;
  }

  createKeyedAccount(index: number, accountBytes: Uint8Array, accountKeyPair: {publicKey: Uint8Array; secretKey: Uint8Array}): WalletAccount {
    const accountName = this.util.account.getPublicAccountID(accountKeyPair.publicKey);
    const addressBookName = this.addressBook.getAccountName(accountName);

    const newAccount: WalletAccount = {
      id: accountName,
      frontier: null,
      secret: accountBytes,
      keyPair: accountKeyPair,
      balance: new BigNumber(0),
      pending: new BigNumber(0),
      balanceRaw: new BigNumber(0),
      pendingRaw: new BigNumber(0),
      balanceFiat: 0,
      pendingFiat: 0,
      index: index,
      addressBookName,
      receivePow: false,
    };

    return newAccount;
  }

  async createSeedAccount(index: number): Promise<WalletAccount> {
    const accountBytes = this.util.account.generateAccountSecretKeyBytes(this.wallet.seedBytes, index);
    const accountKeyPair = this.util.account.generateAccountKeyPair(accountBytes);
    return this.createKeyedAccount(index, accountBytes, accountKeyPair);
  }

  createSingleKeyAccount(expanded: boolean) {
    const accountBytes = this.wallet.seedBytes;
    const accountKeyPair = this.util.account.generateAccountKeyPair(accountBytes, expanded);
    return this.createKeyedAccount(0, accountBytes, accountKeyPair);
  }

  /**
   * Reset wallet to a base state, without changing reference to the main object
   */
  resetWallet(unsubscribe = true) {
    this.walletSecurityRevision = (this.walletSecurityRevision ?? 0) + 1;
    if (unsubscribe && this.wallet.accounts.length) {
      this.websocket.unsubscribeAccounts(this.wallet.accounts.map(a => a.id)); // Unsubscribe from old accounts
    }
    this.wallet.type = 'seed';
    this.wallet.ledgerDeviceModel = null;
    this.wallet.password = '';
    this.walletCiphertext = null;
    this.wallet.locked = false;
    this.wallet.locked$.next(false);
    this.wallet.seed = '';
    this.wallet.seedBytes = null;
    this.wallet.accounts = [];
    this.wallet.balance = new BigNumber(0);
    this.wallet.pending = new BigNumber(0);
    this.wallet.balanceRaw = new BigNumber(0);
    this.wallet.pendingRaw = new BigNumber(0);
    this.wallet.balanceFiat = 0;
    this.wallet.pendingFiat = 0;
    this.wallet.hasPending = false;
    this.wallet.selectedAccountId = null;
    this.wallet.selectedAccount = null;
    this.wallet.selectedAccount$.next(null);
    this.wallet.pendingBlocks = [];
    this.rejectedAutoReceiveHashes.clear();
    this.manualReceiveAccounts.clear();
  }

  isConfigured() {
    switch (this.wallet.type) {
      case 'privateKey':
      case 'expandedKey':
      case 'seed': return !!this.wallet.seed;
      case 'ledger': return true;
    }
  }

  isLocked() {
    switch (this.wallet.type) {
      case 'privateKey':
      case 'expandedKey':
      case 'seed': return this.wallet.locked;
      case 'ledger': return false;
    }
  }

  isLedgerWallet() {
    return this.wallet.type === 'ledger';
  }

  isSingleKeyWallet() {
    return (this.wallet.type === 'privateKey' || this.wallet.type === 'expandedKey');
  }

  hasPendingTransactions() {
    return this.wallet.hasPending;
    // if (this.appSettings.settings.minimumReceive) {
    //   return this.wallet.hasPending;
    // } else {
    //   return this.wallet.pendingRaw.gt(0);
    // }
  }

  reloadFiatBalances() {
    const fiatPrice = this.price.price.lastPrice;

    this.wallet.accounts.forEach(account => {
      account.balanceFiat = this.util.nano.rawToMnano(account.balance).times(fiatPrice).toNumber();
      account.pendingFiat = this.util.nano.rawToMnano(account.pending).times(fiatPrice).toNumber();
    });

    this.wallet.balanceFiat = this.util.nano.rawToMnano(this.wallet.balance).times(fiatPrice).toNumber();
    this.wallet.pendingFiat = this.util.nano.rawToMnano(this.wallet.pending).times(fiatPrice).toNumber();
  }

  resetBalances() {
    this.wallet.balance = new BigNumber(0);
    this.wallet.pending = new BigNumber(0);
    this.wallet.balanceRaw = new BigNumber(0);
    this.wallet.pendingRaw = new BigNumber(0);
    this.wallet.balanceFiat = 0;
    this.wallet.pendingFiat = 0;
    this.wallet.hasPending = false;
  }

  private async reconcilePublishedBalanceBlock(account: WalletAccount, block: PublishedBalanceBlock): Promise<void> {
    // A newer local block supersedes earlier retries for this account.
    // Object identity also prevents retrying against a removed/replaced wallet.
    this.balanceReconciliations.set(account, block);
    const isCurrent = () => this.balanceReconciliations.get(account) === block &&
      this.wallet.accounts.includes(account);
    let lastRefreshSucceeded = false;
    try {
      // Only read RPC state. A process response does not imply cementing, and
      // balances/frontiers may briefly disagree. Never overwrite the balance
      // with the signed block's amount or submit the signed block again.
      for (const delay of [0, 750, 2000, 5000]) {
        if (delay) await new Promise<void>(resolve => setTimeout(resolve, delay));
        if (!isCurrent()) return;
        try {
          await this.reloadBalances();
          lastRefreshSucceeded = true;
        } catch {
          lastRefreshSucceeded = false;
        }
        if (!isCurrent()) return;
        if (lastRefreshSucceeded && account.frontier?.toUpperCase() === block.hash &&
            account.balance.eq(block.balance)) return;
      }

      // A different frontier can be a subsequent valid transaction (e.g. an
      // automatic receive). Keep the RPC snapshot instead of forcing the
      // expected block balance. Warn if reads failed or the snapshot is still
      // demonstrably the previous block or inconsistent with the published block.
      const frontier = account.frontier?.toUpperCase();
      if (!lastRefreshSucceeded || !frontier || frontier === block.previous ||
          (frontier === block.hash && !account.balance.eq(block.balance))) {
        this.notifications.sendWarning('Unable to refresh balances. Check your connection.');
      }
    } finally {
      if (this.balanceReconciliations.get(account) === block) {
        this.balanceReconciliations.delete(account);
      }
    }
  }

  reloadBalances(): Promise<void> {
    // All callers must wait for a real RPC refresh, even if one is in flight.
    // Queue one follow-up refresh for WebSocket events or network recovery.
    if (this.balanceRefreshPromise) {
      this.balanceRefreshQueued = true;
      return this.balanceRefreshPromise;
    }

    this.wallet.updatingBalance = true;
    // Start the RPC attempt synchronously so an immediate second caller cannot
    // have its queued refresh cleared before the first request has started.
    this.balanceRefreshPromise = (async () => {
      try {
        do {
          this.balanceRefreshQueued = false;
          try {
            await this.refreshBalances();
          } catch (error) {
            // The network may have returned during a failed in-flight request.
            // Retry only if another caller requested a fresh snapshot.
            if (!this.balanceRefreshQueued) throw error;
          }
          if (this.balanceRefreshQueued) {
            await new Promise<void>(resolve => setTimeout(resolve, 350));
          }
        } while (this.balanceRefreshQueued);
      } finally {
        this.wallet.updatingBalance = false;
        this.balanceRefreshPromise = null;
      }
    })();
    return this.balanceRefreshPromise;
  }

  private async refreshBalances() {
    const accountIDs = this.wallet.accounts.map(a => a.id);
    if (accountIDs.length === 0) {
      // An empty wallet needs no RPC request. Public proxies may reject an
      // empty accounts list, which would incorrectly mark a healthy node offline.
      this.resetBalances();
      this.wallet.balanceInitialized = true;
      return;
    }

    const fiatPrice = this.price.price.lastPrice;
    const endpoint = this.appSettings.settings.serverAPI;
    const serverChanged = (): boolean => {
      if (this.appSettings.settings.serverAPI === endpoint) return false;
      this.balanceRefreshQueued = true;
      return true;
    };
    const accounts = await this.api.accountsBalances(accountIDs);
    if (serverChanged()) return;
    // A public gateway can answer HTTP 200 with { error: "..." }. Treat
    // invalid account snapshots as failed reads, never as zero-balance
    // wallets; retain the last known balance and pending state unchanged.
    if (!accounts || 'error' in accounts || !accounts.balances ||
        typeof accounts.balances !== 'object' || Array.isArray(accounts.balances)) {
      throw new Error('Invalid accounts_balances RPC response');
    }
    const frontiers = await this.api.accountsFrontiers(accountIDs);
    if (serverChanged()) return;
    if (!frontiers || 'error' in frontiers || !frontiers.frontiers ||
        typeof frontiers.frontiers !== 'object' || Array.isArray(frontiers.frontiers)) {
      throw new Error('Invalid accounts_frontiers RPC response');
    }
    // const allFrontiers = [];
    // for (const account in frontiers.frontiers) {
    //   allFrontiers.push({ account, frontier: frontiers.frontiers[account] });
    // }
    // const frontierBlocks = await this.api.blocksInfo(allFrontiers.map(f => f.frontier));

    let walletBalance = new BigNumber(0);
    let walletPendingAboveThresholdConfirmed = new BigNumber(0);

    // Obtain a valid receivable snapshot before changing the previous state.
    // A gateway may omit an account with no remaining receivables, even when
    // accounts_balances still reported a pending amount moments earlier.
    const walletPendingInclUnconfirmed = accountIDs.reduce(
      (total, id) => total.plus(accounts.balances[id]?.pending ?? accounts.balances[id]?.receivable ?? 0),
      new BigNumber(0)
    );
    let pendingBlocks: Record<string, any> = {};
    try {
      if (walletPendingInclUnconfirmed.gt(0)) {
        const pending = this.appSettings.settings.minimumReceive
        ? await this.api.accountsPendingLimitSorted(
            accountIDs, this.util.nano.mnanoToRaw(this.appSettings.settings.minimumReceive).toString(10))
        : await this.api.accountsPendingSorted(accountIDs);
        if (serverChanged()) return;

        if (!pending || 'error' in pending || !pending.blocks ||
            typeof pending.blocks !== 'object' || Array.isArray(pending.blocks)) {
          throw new Error('Invalid accounts_receivable RPC response');
        }
        pendingBlocks = pending.blocks;
        for (const id of accountIDs) {
          const blocks = pendingBlocks[id];
          if (blocks === undefined || blocks === '' || blocks === null) continue;
          if (typeof blocks !== 'object' || Array.isArray(blocks) ||
              Object.values(blocks).some((block: any) => !block || typeof block.amount !== 'string' ||
                !/^\d+$/.test(block.amount))) {
            throw new Error('Invalid accounts_receivable RPC response');
          }
        }
      }
    } catch (error) {
      if (serverChanged()) return;
      // Balances/frontiers are valid independently of the receivable list.
      // Publish confirmed balances while retaining all previous pending state.
      // Do not emit the full-refresh event or schedule auto-receive on failure.
      if (!(error as any)?.isStaleFailover &&
          accountIDs.every(id => typeof accounts.balances[id]?.balance === 'string' &&
            /^\d+$/.test(accounts.balances[id].balance)) &&
          this.wallet.accounts.length === accountIDs.length &&
          this.wallet.accounts.every(account => accountIDs.includes(account.id))) {
        let confirmed = new BigNumber(0);
        for (const account of this.wallet.accounts) {
          account.balance = new BigNumber(accounts.balances[account.id].balance);
          account.balanceRaw = account.balance.mod(this.nano);
          account.balanceFiat = this.util.nano.rawToMnano(account.balance).times(fiatPrice).toNumber();
          const frontier = frontiers.frontiers[account.id];
          account.frontier = this.util.nano.isValidHash(frontier) ? frontier : null;
          confirmed = confirmed.plus(account.balance);
        }
        this.wallet.balance = confirmed;
        this.wallet.balanceRaw = confirmed.mod(this.nano);
        this.wallet.balanceFiat = this.util.nano.rawToMnano(confirmed).times(fiatPrice).toNumber();
        this.wallet.balanceInitialized = true;
      }
      throw error;
    }

    this.clearPendingBlocks();

    for (const walletAccount of this.wallet.accounts) {
      const accountID = walletAccount.id;
      if (!accountIDs.includes(accountID)) continue;
      const accountBalance = accounts.balances[accountID];
      if (accountBalance) {
        walletAccount.balance = new BigNumber(accountBalance.balance || 0);
        walletAccount.balanceRaw = walletAccount.balance.mod(this.nano);
        walletAccount.balanceFiat = this.util.nano.rawToMnano(walletAccount.balance).times(fiatPrice).toNumber();

        const frontier = frontiers.frontiers[accountID];
        walletAccount.frontier = this.util.nano.isValidHash(frontier) ? frontier : null;
        walletBalance = walletBalance.plus(walletAccount.balance);
      } else {
        // Do not replace a previously known balance with zero on an omitted
        // account entry.
        walletBalance = walletBalance.plus(walletAccount.balance);
      }

      // Rebuild pending values for EVERY requested account, including those
      // absent from a successful receivable response.
      let accountPending = new BigNumber(0);
      const blocks = pendingBlocks[accountID];
      if (blocks && typeof blocks === 'object') {
        for (const hash of Object.keys(blocks)) {
          const block = blocks[hash];
          if (this.addPendingBlock(accountID, hash, block.amount, block.source)) {
            accountPending = accountPending.plus(block.amount);
          }
        }
      }

      walletAccount.pending = accountPending;
      walletAccount.pendingRaw = accountPending.mod(this.nano);
      walletAccount.pendingFiat = this.util.nano.rawToMnano(accountPending).times(fiatPrice).toNumber();
      walletPendingAboveThresholdConfirmed = walletPendingAboveThresholdConfirmed.plus(accountPending);
      walletAccount.receivePow = accountPending.gt(0);
      if (walletAccount.receivePow) {
        const hash = walletAccount.frontier || this.util.account.getAccountPublicKey(accountID);
        this.workPool.addWorkToCache(hash, 1 / 64);
      }
    }

    // Make sure any frontiers are in the work pool
    // If they have no frontier, we want to use their pub key?
    const hashes = this.wallet.accounts.filter(account => (account.receivePow === false)).
      map(account => account.frontier || this.util.account.getAccountPublicKey(account.id));
    console.log('Adding non-pending frontiers to work cache');
    hashes.forEach(hash => this.workPool.addWorkToCache(hash, 1)); // use high pow here since we don't know what tx type will be next

    this.wallet.balance = walletBalance;
    this.wallet.pending = walletPendingAboveThresholdConfirmed;

    this.wallet.balanceRaw = new BigNumber(walletBalance).mod(this.nano);
    this.wallet.pendingRaw = new BigNumber(walletPendingAboveThresholdConfirmed).mod(this.nano);

    this.wallet.balanceFiat = this.util.nano.rawToMnano(walletBalance).times(fiatPrice).toNumber();
    this.wallet.pendingFiat = this.util.nano.rawToMnano(walletPendingAboveThresholdConfirmed).times(fiatPrice).toNumber();

    // eslint-disable-next-line
    this.wallet.hasPending = walletPendingAboveThresholdConfirmed.gt(0);

    // A confirmed/received block eventually disappears from a successful RPC
    // receivable snapshot. Drop obsolete refusals, retaining active ones.
    const stillPending = new Set(this.wallet.pendingBlocks.map(block => block.hash));
    for (const hash of this.rejectedAutoReceiveHashes) {
      if (!stillPending.has(hash)) this.rejectedAutoReceiveHashes.delete(hash);
    }

    this.wallet.balanceInitialized = true;

    // A verification refresh must not schedule another attempt at the same source.
    if (this.wallet.pendingBlocks.length && !this.reconcilingReceive) {
      // Receiving a block calls reloadBalances(): do not await it from inside
      // the current balance-refresh promise (that would deadlock).
      setTimeout(() => {
        void this.processPendingBlocks().catch(error => {
          console.warn('Unable to process pending blocks after balance refresh.', error);
        });
      }, 0);
    }
    this.informBalanceRefresh();
  }

  async loadWalletAccount(accountIndex: number, accountID: string): Promise<WalletAccount> {
    const index = accountIndex;
    const addressBookName = this.addressBook.getAccountName(accountID);

    const newAccount: WalletAccount = {
      id: accountID,
      frontier: null,
      secret: null,
      keyPair: null,
      balance: new BigNumber(0),
      pending: new BigNumber(0),
      balanceRaw: new BigNumber(0),
      pendingRaw: new BigNumber(0),
      balanceFiat: 0,
      pendingFiat: 0,
      index: index,
      addressBookName,
      receivePow: false,
    };

    this.wallet.accounts.push(newAccount);
    this.websocket.subscribeAccounts([accountID]);

    return newAccount;
  }

  async addWalletAccount(accountIndex: number|null = null, reloadBalances: boolean = true) {
    // if (!this.wallet.seedBytes) return;
    let index = accountIndex;
    if (index === null) {
      index = 0; // Use the existing number, then increment it

      // Make sure the index is not being used (ie. if you delete acct 3/5, then press add twice, it goes 3, 6, 7)
      while (this.wallet.accounts.find(a => a.index === index)) index++;
    }

    let newAccount: WalletAccount;

    if (this.isSingleKeyWallet()) {
      throw new Error(`Wallet consists of a single private key.`);
    } else if (this.wallet.type === 'seed') {
      newAccount = await this.createSeedAccount(index);
    } else if (this.isLedgerWallet()) {
      try {
        newAccount = await this.createLedgerAccount(index);
      } catch (err) {
        // this.notifications.sendWarning(`Unable to load account from ledger.  Make sure it is connected`);
        throw err;
      }
    } else {
      throw new Error('Unsupported wallet type for adding another account.');
    }

    this.wallet.accounts.push(newAccount);

    if (reloadBalances) await this.reloadBalances();

    this.websocket.subscribeAccounts([newAccount.id]);

    this.saveWalletExport();
    this.accountsChanged$?.next();

    return newAccount;
  }

  async removeWalletAccount(accountID: string) {
    const walletAccount = this.getWalletAccount(accountID);
    if (!walletAccount) throw new Error(`Account is not in wallet`);

    const walletAccountIndex = this.wallet.accounts.findIndex(a => a.id === accountID);
    if (walletAccountIndex === -1) throw new Error(`Account is not in wallet`);

    this.wallet.accounts.splice(walletAccountIndex, 1);

    this.websocket.unsubscribeAccounts([accountID]);

    // Reload the balances, save new wallet state
    await this.reloadBalances();
    this.saveWalletExport();
    this.accountsChanged$?.next();

    return true;
  }

  async trackAddress(address: string) {
    this.websocket.subscribeAccounts([address]);
    console.log('Tracking transactions on ' + address);
  }

  async untrackAddress(address: string) {
    this.websocket.unsubscribeAccounts([address]);
    console.log('Stopped tracking transactions on ' + address);
  }

  // A stale receivable snapshot must not trigger another receive.
  private rememberReceivedSource(source: string): void {
    if (this.successfulBlocks.includes(source)) return;
    if (this.successfulBlocks.length >= 15) this.successfulBlocks.shift();
    this.successfulBlocks.push(source);
  }

  addPendingBlock(accountID: string, blockHash: string, amount: string | BigNumber, source: string): boolean {
    if (this.successfulBlocks.indexOf(blockHash) !== -1) return false; // Already successful with this block

    const existingHash = this.wallet.pendingBlocks.find(b => b.hash === blockHash);

    if (existingHash) return false; // Already added

    this.wallet.pendingBlocks.push({ account: accountID, hash: blockHash, amount: amount, source: source });
    this.wallet.pendingBlocksUpdate$.next({
      account: accountID,
      sourceHash: blockHash,
      destinationHash: null,
      hasBeenReceived: false,
    });
    this.wallet.pendingBlocksUpdate$.next(null);
    return true;
  }

  // Remove a pending account from the pending list
  async removePendingBlock(blockHash: string) {
    const index = this.wallet.pendingBlocks.findIndex(b => b.hash === blockHash);
    if (index >= 0) this.wallet.pendingBlocks.splice(index, 1);
  }

  // Clear the list of pending blocks
  async clearPendingBlocks() {
    this.wallet.pendingBlocks.splice(0, this.wallet.pendingBlocks.length);
  }

  sortByAmount(a: Block, b: Block): number {
    const x = new BigNumber(a.amount);
    const y = new BigNumber(b.amount);
    return y.comparedTo(x) ?? 0;
  }

  // Explicit account-level receive. Reserve before the unlock dialog and hold
  // the existing automatic-receive guard for the entire sequential batch.
  async receivePendingForAccount(account: WalletAccount): Promise<{received: number; failed: boolean; refreshFailed: boolean}> {
    const result = { received: 0, failed: false, refreshFailed: false };
    if (this.processingPending || this.manualReceiveAccounts.size ||
        this.getWalletAccount(account.id) !== account || !this.beginManualReceive(account.id)) return result;

    this.processingPending = true;
    const ledger = this.isLedgerWallet();
    let attempted = false;
    try {
      // Only accept the sources visible when the user clicked; do not extend
      // the batch with new incoming transactions while a Ledger prompt is open.
      const sources = [...new Set(this.wallet.pendingBlocks
        .filter(block => block.account === account.id).map(block => block.hash))];
      if (!sources.length) return result;
      if (this.isLocked() && !(await this.requestWalletUnlock())) return result;
      // Reconcile the pending list before creating any receive block.
      await this.reloadBalances();
      for (const source of sources) {
        if (this.getWalletAccount(account.id) !== account || this.isLocked()) break;
        if (this.successfulBlocks.includes(source) ||
            !this.wallet.pendingBlocks.some(block => block.account === account.id && block.hash === source)) continue;
        attempted = true;
        let hash: string | null;
        try {
          hash = await this.nanoBlock.generateReceive(account, source, ledger);
        } catch {
          // A later failure must not hide earlier successful publications.
          // Leave the failed source pending for reconciliation, never retry here.
          result.failed = true;
          break;
        }
        if (!hash) {
          // A Ledger refusal or disconnect is already handled by NanoBlockService.
          result.failed = !ledger;
          break;
        }
        result.received++;
        if (this.getWalletAccount(account.id) !== account) break;
        this.rememberReceivedSource(source);
        await this.removePendingBlock(source);
        this.wallet.pendingBlocksUpdate$.next({
          account: account.id, sourceHash: source, destinationHash: hash, hasBeenReceived: true
        });
        this.wallet.pendingBlocksUpdate$.next(null);
      }
    } finally {
      // Keep the reservation until the authoritative balance refresh ends.
      // A refresh failure cannot turn a successfully published block into a
      // failed publication or cause a second manual attempt.
      try {
        if (attempted && this.getWalletAccount(account.id) === account) {
          await this.reloadBalances();
        }
      } catch {
        result.refreshFailed = true;
      } finally {
        this.endManualReceive(account.id);
        this.processingPending = false;
      }
    }
    return result;
  }

  private async confirmedReceive(account: string, source: string): Promise<string | null> {
    this.reconcilingReceive = true;
    try {
      await this.reloadBalances().catch(() => this.notifications.sendWarning('Unable to refresh balances. Check your connection.'));
      // A stale or incomplete receivable list alone cannot prove receipt.
      const { history } = await this.api.accountHistory(account, 25, true);
      if (!Array.isArray(history)) return null;
      const match = history.find(block =>
        block?.type === 'state' && (block.subtype === 'receive' || block.subtype === 'open') &&
        (block.confirmed === true || block.confirmed === 'true') &&
        typeof block.link === 'string' && block.link.toUpperCase() === source.toUpperCase() &&
        typeof block.hash === 'string' && /^[a-f0-9]{64}$/i.test(block.hash)
      );
      return match?.hash ?? null;
    } catch {
      return null;
    } finally {
      this.reconcilingReceive = false;
    }
  }

  async processPendingBlocks() {
    if (this.processingPending || this.wallet.locked || !this.wallet.pendingBlocks.length || this.appSettings.settings.pendingOption === 'manual') return;
    if (this.isLedgerWallet() && this.ledgerService.ledger.status !== LedgerStatus.READY) {
      this.ledgerService.notifyPendingReconnect();
      return;
    }


    // Sort pending by amount
    if (this.appSettings.settings.pendingOption === 'amount') {
      this.wallet.pendingBlocks.sort(this.sortByAmount);
    }

    // A rejected source remains receivable and visible but cannot be presented
    // on the Ledger again by any automatic trigger. Other pending sources may
    // still be processed; explicit manual receive bypasses this queue.
    const nextBlock = this.wallet.pendingBlocks.find(
      block => !this.successfulBlocks.includes(block.hash) &&
        !this.rejectedAutoReceiveHashes.has(block.hash) &&
        !this.manualReceiveAccounts?.has(block.account)
    );
    if (!nextBlock) return;

    const walletAccount = this.getWalletAccount(nextBlock.account);
    if (!walletAccount) return;

    this.processingPending = true;
    try {
      const ledger = this.isLedgerWallet();
      let newHash: string | null;
      try {
        newHash = await this.nanoBlock.generateReceive(walletAccount, nextBlock.hash, ledger);
      } catch (error) {
        if (ledger) throw error;
        newHash = null;
      }

      const needsVerification = !newHash;
      if (needsVerification) {
        if (ledger) return null; // Preserve Ledger cancellation.
        newHash = await this.confirmedReceive(nextBlock.account, nextBlock.hash);
        if (this.getWalletAccount(nextBlock.account) !== walletAccount) return;
        if (!newHash) {
          return this.notifications.sendError(`There was a problem receiving the transaction, try manually!`, {length: 10000});
        }
      }

      this.rememberReceivedSource(nextBlock.hash);

      const receiveAmount = this.util.nano.rawToMnano(nextBlock.amount);
      this.notifications.removeNotification('success-receive');
      this.notifications.sendSuccess(`Successfully received ${receiveAmount.isZero() ? '' : this.noZerosPipe.transform(receiveAmount.toFixed(6)) } Ӿ!`, { identifier: 'success-receive' });

      // remove after processing
      // list also updated with reloadBalances but not if called too fast
      this.removePendingBlock(nextBlock.hash);
      if (!needsVerification) await this.reloadBalances();
      this.wallet.pendingBlocksUpdate$.next({
        account: nextBlock.account,
        sourceHash: nextBlock.hash,
        destinationHash: newHash,
        hasBeenReceived: true,
      });
      this.wallet.pendingBlocksUpdate$.next(null);
    } finally {
      this.processingPending = false;
    }

    setTimeout(() => this.processPendingBlocks(), 1500);
  }

  saveWalletExport() {
    // New software wallets are initially held in memory only, until their
    // password-based encryption succeeds. Do not write a plaintext fallback.
    if (this.wallet.type !== 'ledger' && !this.walletCiphertext) return;
    const exportData = this.generateWalletExport();

    switch (this.appSettings.settings.walletStore) {
      case 'none':
        this.removeWalletData();
        break;
      default:
      case 'localStorage':
        localStorage.setItem(this.storeKey, JSON.stringify(exportData));
        break;
    }
  }

  removeWalletData() {
    localStorage.removeItem(this.storeKey);
    DeviceUnlockService.removeStored('wallet');
    LedgerAppAccessService.removeStored();
  }

  generateWalletExport() {
    const data: any = {
      type: this.wallet.type,
      accounts: this.wallet.accounts.map(a => ({ id: a.id, index: a.index })),
      selectedAccountId: this.wallet.selectedAccount ? this.wallet.selectedAccount.id : this.wallet.selectedAccountId || null,
    };

    if (this.wallet.type === 'ledger') {
      if (this.wallet.ledgerDeviceModel) data.ledgerDeviceModel = this.wallet.ledgerDeviceModel;
    } else {
      // This export depends only on an independently authenticated ciphertext cache,
      // never on the wallet.seed field (which contains plaintext while unlocked).
      // Persisting plaintext or encrypting with an empty-password fallback is forbidden.
      const ciphertext = this.walletCiphertext;
      if (!ciphertext || !(isModernWalletCiphertext(ciphertext) || isLegacyWalletCiphertext(ciphertext))) {
        throw new Error('Wallet has not been securely encrypted for storage');
      }
      data.ciphertext = requireEncryptedWalletCiphertext(ciphertext);
      data.locked = true;
    }

    return data;
  }

  // Run an accountInfo call for each account in the wallet to get their representatives
  async getAccountsDetails(): Promise<WalletApiAccount[]> {
    return await Promise.all(
      this.wallet.accounts.map(account =>
        this.api.accountInfo(account.id)
          .then(res => {
            try {
              res.id = account.id;
              res.addressBookName = account.addressBookName;
            } catch {return null; }

            return res;
          })
      )
    );
  }

  // Subscribable event when a new wallet is created
  informNewWallet() {
    this.wallet.newWallet$.next(true);
    this.wallet.newWallet$.next(false);
  }

  // Subscribable event when balances has been refreshed
  informBalanceRefresh() {
    this.wallet.refresh$.next(true);
    this.wallet.refresh$.next(false);
  }

  requestWalletUnlock() {
    this.wallet.unlockModalRequested$.next(true);

    return new Promise<boolean>(
      (resolve, reject) => {
        let subscriptionForUnlock: Subscription | undefined;
        let subscriptionForCancel: Subscription | undefined;

        const removeSubscriptions = () => {
          if (subscriptionForUnlock != null) {
            subscriptionForUnlock.unsubscribe();
          }

          if (subscriptionForCancel != null) {
            subscriptionForCancel.unsubscribe();
          }
        };

        subscriptionForUnlock =
          this.wallet.locked$.subscribe(async isLocked => {
            if (isLocked === false) {
              removeSubscriptions();

              const wasUnlocked = true;
              resolve(wasUnlocked);
            }
          });

        subscriptionForCancel =
          this.wallet.unlockModalRequested$.subscribe(async wasRequested => {
            if (wasRequested === false) {
              removeSubscriptions();

              const wasUnlocked = false;
              resolve(wasUnlocked);
            }
          });
      }
    );
  }
}
