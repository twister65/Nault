import { BigNumber } from 'bignumber.js';
import { of, Subject, BehaviorSubject } from 'rxjs';
import { LedgerStatus } from './ledger.service';
import { WalletService } from './wallet.service';
import { PublishedSend } from './api.service';
import { fakeAsync, tick, flushMicrotasks } from '@angular/core/testing';

describe('WalletService rejected Ledger auto-receive (0x6985)', () => {
  function setup() {
    const rejected$ = new Subject<{account: string; sourceBlock: string}>();
    const nanoBlock: any = {
      ledgerReceiveRejected$: rejected$,
      generateReceive: jasmine.createSpy('generateReceive').and.resolveTo(null)
    };
    const ledger: any = {
      ledgerStatus$: new Subject(),
      ledger: { status: LedgerStatus.READY },
      clearPendingReconnect: jasmine.createSpy('clearPendingReconnect')
    };
    const settings: any = { settings: { pendingOption: 'amount' } };
    const service = new WalletService(
      null as any, null as any, settings,
      { addressBook$: of(null) } as any,
      null as any, null as any,
      { newTransactions$: of(null), connected$: new Subject<void>() } as any,
      nanoBlock, ledger, null as any, null as any
    );
    service.wallet.type = 'ledger';
    service.wallet.locked = false;
    service.wallet.accounts = [{id: 'nano_account', index: 0}] as any;
    service.wallet.pendingBlocks = [
      {account: 'nano_account', hash: 'receive-one', amount: '1', source: 'sender'}
    ];
    return {service, rejected$, nanoBlock};
  }

  it('does not automatically re-prompt the same pending receive after explicit rejection', async () => {
    const {service, rejected$, nanoBlock} = setup();
    nanoBlock.generateReceive.and.callFake(async () => {
      rejected$.next({account: 'nano_account', sourceBlock: 'receive-one'});
      return null;
    });
    await service.processPendingBlocks();
    await service.processPendingBlocks(); // e.g. another balance refresh or reconnect
    expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
    expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['receive-one']);
    // The user's later explicit Account Details receive does not use this queue.
    await nanoBlock.generateReceive(service.wallet.accounts[0], 'receive-one', true);
    expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(2);
  });

  it('suppresses only refused hashes, permits other pending receives and clears on wallet reset', async () => {
    const {service, rejected$, nanoBlock} = setup();
    rejected$.next({account: 'nano_account', sourceBlock: 'receive-one'});
    service.wallet.pendingBlocks.push({
      account: 'nano_account', hash: 'receive-two', amount: '2', source: 'sender'
    });
    await service.processPendingBlocks();
    expect(nanoBlock.generateReceive).toHaveBeenCalledOnceWith(
      service.wallet.accounts[0], 'receive-two', true
    );
    service.resetWallet = service.resetWallet.bind(service);
    (service as any).websocket = {unsubscribeAccounts: jasmine.createSpy('unsubscribeAccounts')};
    service.resetWallet();
    service.wallet.type = 'ledger';
    service.wallet.accounts = [{id: 'nano_account', index: 0}] as any;
    service.wallet.pendingBlocks = [{account: 'nano_account', hash: 'receive-one', amount: '1', source: 'sender'}];
    await service.processPendingBlocks();
    expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(2);
    expect(nanoBlock.generateReceive.calls.mostRecent().args[1]).toBe('receive-one');
  });

  it('reserves a manual receive before unlocking and excludes its account from automatic reception', async () => {
    const {service, nanoBlock} = setup();
    service.wallet.type = 'seed'; // Hot wallet, not a Ledger.
    expect(service.beginManualReceive('nano_account')).toBe(true);
    expect(service.beginManualReceive('nano_account')).toBe(false);

    // unlockWallet() invokes this automatically when the locked$ stream opens.
    await service.processPendingBlocks();
    expect(nanoBlock.generateReceive).not.toHaveBeenCalled();
    expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['receive-one']);

    service.endManualReceive('nano_account');
    expect(service.beginManualReceive('nano_account')).toBe(true);
    service.endManualReceive('nano_account');
  });

  it('receives only the clicked account sources sequentially, even in manual mode', async () => {
    const {service, nanoBlock} = setup();
    (service as any).appSettings.settings.pendingOption = 'manual';
    const account = service.wallet.accounts[0];
    service.wallet.pendingBlocks.push(
      {account: 'nano_other', hash: 'other', amount: '3', source: 'sender'},
      {account: account.id, hash: 'receive-two', amount: '2', source: 'sender'}
    );
    spyOn(service, 'reloadBalances').and.resolveTo();
    nanoBlock.generateReceive.and.callFake(async (_account: unknown, source: string) => {
      expect(service.processingPending).toBeTrue();
      if (source === 'receive-one') {
        service.wallet.pendingBlocks.push({account: account.id, hash: 'later', amount: '4', source: 'sender'});
      }
      return 'new-' + source;
    });
    const result = await service.receivePendingForAccount(account);
    expect(result.received).toBe(2);
    expect(nanoBlock.generateReceive.calls.allArgs().map((args: any[]) => args[1])).toEqual(['receive-one', 'receive-two']);
    expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['other', 'later']);
    expect(service.reloadBalances).toHaveBeenCalledTimes(2);
    expect(service.processingPending).toBeFalse();
    expect(service.beginManualReceive(account.id)).toBeTrue();
    service.endManualReceive(account.id);
  });

  it('stops the batch after Ledger refusal without touching remaining sources', async () => {
    const {service, nanoBlock} = setup();
    service.wallet.pendingBlocks.push({account: 'nano_account', hash: 'receive-two', amount: '2', source: 'sender'});
    spyOn(service, 'reloadBalances').and.resolveTo();
    const result = await service.receivePendingForAccount(service.wallet.accounts[0]);
    expect(result.received).toBe(0);
    expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
    expect(service.wallet.pendingBlocks.length).toBe(2);
    expect(service.processingPending).toBeFalse();
  });

  it('reserves before unlock, rejects a second click and stops after unlock cancellation', async () => {
    const {service, nanoBlock} = setup();
    service.wallet.type = 'seed';
    service.wallet.locked = true;
    let cancel!: (value: boolean) => void;
    const unlock = spyOn(service, 'requestWalletUnlock').and.returnValue(new Promise<boolean>(resolve => { cancel = resolve; }));
    const first = service.receivePendingForAccount(service.wallet.accounts[0]);
    expect(service.processingPending).toBeTrue();
    await service.receivePendingForAccount(service.wallet.accounts[0]);
    expect(unlock).toHaveBeenCalledTimes(1);
    cancel(false);
    await first;
    expect(nanoBlock.generateReceive).not.toHaveBeenCalled();
    expect(service.processingPending).toBeFalse();
  });

  it('does not remove an unrelated pending block when a received source already disappeared', async () => {
    const {service} = setup();
    await service.removePendingBlock('missing');
    expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['receive-one']);
  });

  it('never signs if the initial authoritative balance refresh fails', async () => {
    const {service, nanoBlock} = setup();
    spyOn(service, 'reloadBalances').and.rejectWith(new Error('RPC offline'));
    await expectAsync(service.receivePendingForAccount(service.wallet.accounts[0])).toBeRejected();
    expect(nanoBlock.generateReceive).not.toHaveBeenCalled();
    expect(service.wallet.pendingBlocks.length).toBe(1);
    expect(service.processingPending).toBeFalse();
    expect(service.beginManualReceive('nano_account')).toBeTrue();
    service.endManualReceive('nano_account');
  });

  it('preserves a successful receipt when the final balance refresh fails', async () => {
    const {service, nanoBlock} = setup();
    spyOn(service, 'reloadBalances').and.returnValues(
      Promise.resolve(), Promise.reject(new Error('RPC offline'))
    );
    nanoBlock.generateReceive.and.resolveTo('published-receive');
    const result = await service.receivePendingForAccount(service.wallet.accounts[0]);
    expect(result).toEqual({ received: 1, failed: false, refreshFailed: true });
    expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
    expect(service.wallet.pendingBlocks.length).toBe(0);
    expect(service.processingPending).toBeFalse();
  });

  it('keeps already published sources successful if a later source fails', async () => {
    const {service, nanoBlock} = setup();
    service.wallet.pendingBlocks.push({account: 'nano_account', hash: 'receive-two', amount: '2', source: 'sender'});
    spyOn(service, 'reloadBalances').and.resolveTo();
    nanoBlock.generateReceive.and.callFake(async (_account: unknown, source: string) => {
      if (source === 'receive-one') return 'published-receive';
      throw new Error('RPC offline');
    });
    const result = await service.receivePendingForAccount(service.wallet.accounts[0]);
    expect(result).toEqual({ received: 1, failed: true, refreshFailed: false });
    expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['receive-two']);
    expect(service.processingPending).toBeFalse();
  });

  it('ignores refusal notifications for addresses outside the active wallet', async () => {
    const {service, rejected$, nanoBlock} = setup();
    rejected$.next({account: 'nano_other', sourceBlock: 'receive-one'});
    await service.processPendingBlocks();
    expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
  });
});

describe('WalletService', () => {
  it('initializes with isolated websocket and address-book event streams', () => {
    // Constructor smoke test: no real RPC connection, Ledger or wallet secrets.
    const service = new WalletService(
      null as any, null as any, null as any,
      { addressBook$: of(null) } as any,
      null as any, null as any,
      { newTransactions$: of(null), connected$: new Subject<void>() } as any,
      null as any, { ledgerStatus$: new Subject() } as any, null as any, null as any
    );
    expect(service.wallet.accounts).toEqual([]);
    expect(service.wallet.updatingBalance).toBe(false);
  });
});


describe('WalletService verified hardware model updates', () => {
  it('updates the saved model when a Nano X with the same seed is verified after Nano S Plus', () => {
    const ledgerService: any = { ledgerStatus$: new Subject() };
    const service = new WalletService(
      null as any, null as any, null as any,
      { addressBook$: of(null) } as any,
      null as any, null as any,
      { newTransactions$: of(null), connected$: new Subject<void>() } as any,
      null as any, ledgerService, null as any, null as any
    );
    service.wallet.type = 'ledger';
    service.wallet.accounts = [{id: 'nano_same', index: 0}] as any;
    service.wallet.ledgerDeviceModel = 'nanoSPlus';
    const saved = spyOn(service, 'saveWalletExport');
    expect(ledgerService.onVerifiedDeviceModel).toEqual(jasmine.any(Function));
    ledgerService.onVerifiedDeviceModel('nanoX');
    expect(service.wallet.ledgerDeviceModel).toBe('nanoX');
    expect(saved).toHaveBeenCalledTimes(1);
    ledgerService.onVerifiedDeviceModel('nanoX');
    expect(saved).toHaveBeenCalledTimes(1);
  });
});

describe('WalletService saved Ledger device transport capability', () => {
  it('exports the detected Ledger model as non-secret metadata and restores it', async () => {
    const service = Object.create(WalletService.prototype) as any;
    service.storeKey = 'nault-model-test-wallet';
    service.wallet = {
      type: 'ledger', accounts: [{id: 'nano_account', index: 0}],
      selectedAccount: null, selectedAccountId: null,
      ledgerDeviceModel: 'nanoSPlus'
    };
    const exported = service.generateWalletExport();
    expect(exported.ledgerDeviceModel).toBe('nanoSPlus');
    expect(exported.accounts).toEqual([{id:'nano_account', index:0}]);
    const prev = localStorage.getItem(service.storeKey);
    try {
      localStorage.setItem(service.storeKey, JSON.stringify(exported));
      service.resetWallet = jasmine.createSpy('resetWallet').and.callFake(() => {
        service.wallet = {type: 'seed', accounts: [], ledgerDeviceModel: null};
      });
      service.loadWalletAccount = jasmine.createSpy('loadWalletAccount')
        .and.callFake((index: number, id: string) => service.wallet.accounts.push({index, id}));
      await service.loadStoredWallet();
      expect(service.wallet.ledgerDeviceModel).toBe('nanoSPlus');
      expect(service.wallet.accounts).toEqual([{index: 0, id: 'nano_account'}]);
    } finally {
      if (prev === null) localStorage.removeItem(service.storeKey);
      else localStorage.setItem(service.storeKey, prev);
    }
  });

  it('does not infer a hardware model from old or untrusted wallet exports', async () => {
    const service = Object.create(WalletService.prototype) as any;
    service.storeKey = 'nault-model-legacy-test';
    service.resetWallet = jasmine.createSpy('resetWallet').and.callFake(() => {
      service.wallet = {type: 'seed', accounts: [], ledgerDeviceModel: null};
    });
    service.loadWalletAccount = jasmine.createSpy('loadWalletAccount');
    const prior = localStorage.getItem(service.storeKey);
    try {
      for (const value of [undefined, 'custom-invented', 'nanoX']) {
        const data = {type: 'ledger', ...(value ? {ledgerDeviceModel: value} : {})};
        localStorage.setItem(service.storeKey, JSON.stringify(data));
        await service.loadStoredWallet();
        expect(service.wallet.ledgerDeviceModel).toBe(value === 'nanoX' ? 'nanoX' : null);
      }
    } finally {
      if (prior === null) localStorage.removeItem(service.storeKey);
      else localStorage.setItem(service.storeKey, prior);
    }
  });
});

describe('WalletService.reloadBalances with no configured accounts', () => {
  it('resets balances locally without sending empty-account RPC requests', async () => {
    const service = Object.create(WalletService.prototype) as any;
    service.wallet = {
      accounts: [],
      balance: 123,
      pending: 456,
      updatingBalance: false,
      balanceInitialized: false
    };
    service.api = {
      accountsBalances: jasmine.createSpy('accountsBalances'),
      accountsFrontiers: jasmine.createSpy('accountsFrontiers')
    };

    await service.reloadBalances();

    expect(service.api.accountsBalances).not.toHaveBeenCalled();
    expect(service.api.accountsFrontiers).not.toHaveBeenCalled();
    expect(service.wallet.balance.toString()).toBe('0');
    expect(service.wallet.pending.toString()).toBe('0');
    expect(service.wallet.balanceInitialized).toBe(true);
    expect(service.wallet.updatingBalance).toBe(false);
  });
});

describe('WalletService.reloadBalances errors', () => {
  it('clears the loading indicator if the RPC refresh rejects', async () => {
    // Avoid unrelated Angular dependencies: exercise the error boundary directly.
    const service = Object.create(WalletService.prototype) as WalletService;
    service.wallet = { updatingBalance: false } as any;
    spyOn<any>(service, 'refreshBalances').and.returnValue(Promise.reject(new Error('RPC unavailable')));

    let caughtError: any;
    try {
      await service.reloadBalances();
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toEqual(jasmine.any(Error));
    expect(caughtError.message).toBe('RPC unavailable');
    expect(service.wallet.updatingBalance).toBe(false);
  });
});

describe('WalletService.reloadBalances when confirmations overlap', () => {
  it('waits for the in-flight refresh and coalesces simultaneous confirmations into one follow-up', async () => {
    const service = Object.create(WalletService.prototype) as WalletService;
    service.wallet = { updatingBalance: false } as any;

    let finishFirst!: () => void;
    const firstRpc = new Promise<void>(resolve => { finishFirst = resolve; });
    let callCount = 0;
    spyOn<any>(service, 'refreshBalances').and.callFake(async () => {
      callCount++;
      if (callCount === 1) await firstRpc;
    });

    const initialRefresh = service.reloadBalances();
    const overlappingRefresh = service.reloadBalances();
    const anotherConfirmation = service.reloadBalances();
    expect(overlappingRefresh).toBe(initialRefresh);
    expect(anotherConfirmation).toBe(initialRefresh);
    await Promise.resolve(); // Let the first RPC start.
    expect(callCount).toBe(1);
    expect(service.wallet.updatingBalance).toBe(true);

    finishFirst();
    await Promise.all([initialRefresh, overlappingRefresh, anotherConfirmation]);
    expect(callCount).toBe(2);
    expect(service.wallet.updatingBalance).toBe(false);
  });
});

describe('WalletService reconciling missed confirmations after reconnect', () => {
  it('refreshes balances and pending blocks via RPC after the WebSocket connects', async () => {
    const connected$ = new Subject<void>();
    const notifications = { sendWarning: jasmine.createSpy('sendWarning') };
    const service = new WalletService(
      null as any, null as any, null as any,
      { addressBook$: of(null) } as any,
      null as any, null as any,
      { newTransactions$: of(null), connected$ } as any,
      null as any, { ledgerStatus$: new Subject() } as any, null as any, notifications as any
    );
    const refresh = spyOn(service, 'reloadBalances').and.returnValue(Promise.resolve());

    connected$.next(); // No wallet configured: avoid unnecessary RPC calls.
    expect(refresh).not.toHaveBeenCalled();

    service.wallet.accounts = [{ id: 'nano_test' }] as any;
    connected$.next(); // The confirmation could have occurred while offline.
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(notifications.sendWarning).not.toHaveBeenCalled();
  });

  it('handles RPC failures after reconnect without unhandled rejections', async () => {
    const connected$ = new Subject<void>();
    const notifications = { sendWarning: jasmine.createSpy('sendWarning') };
    const service = new WalletService(
      null as any, null as any, null as any,
      { addressBook$: of(null) } as any,
      null as any, null as any,
      { newTransactions$: of(null), connected$ } as any,
      null as any, { ledgerStatus$: new Subject() } as any, null as any, notifications as any
    );
    service.wallet.accounts = [{ id: 'nano_test' }] as any;
    spyOn(service, 'reloadBalances').and.returnValue(Promise.reject(new Error('RPC offline')));

    connected$.next();
    await Promise.resolve();
    await Promise.resolve();
    expect(notifications.sendWarning).toHaveBeenCalled();
  });
});

describe('WalletService Ledger receive scheduling', () => {
  function setup(status: string) {
    const service = Object.create(WalletService.prototype) as any;
    const notifyPendingReconnect = jasmine.createSpy('notifyPendingReconnect');
    service.wallet = {
      type: 'ledger', locked: false,
      pendingBlocks: [{ account: 'nano_test', hash: 'hash', amount: '1' }]
    };
    service.appSettings = { settings: { pendingOption: 'automatic' } };
    service.ledgerService = {
      ledger: { status },
      notifyPendingReconnect
    };
    return { service, notifyPendingReconnect };
  }

  it('leaves pending incoming funds untouched when the Ledger is disconnected', async () => {
    const { service, notifyPendingReconnect } = setup(LedgerStatus.NOT_CONNECTED);
    await service.processPendingBlocks();
    expect(notifyPendingReconnect).toHaveBeenCalledTimes(1);
    expect(service.processingPending).toBeFalsy();
    expect(service.wallet.pendingBlocks.length).toBe(1);
  });

  it('leaves pending incoming funds untouched when the Ledger is locked', async () => {
    const { service, notifyPendingReconnect } = setup(LedgerStatus.LOCKED);
    await service.processPendingBlocks();
    expect(notifyPendingReconnect).toHaveBeenCalledTimes(1);
    expect(service.wallet.pendingBlocks.length).toBe(1);
  });

  it('does not start an automatic receive when the wallet uses manual mode', async () => {
    const { service, notifyPendingReconnect } = setup(LedgerStatus.NOT_CONNECTED);
    service.appSettings.settings.pendingOption = 'manual';
    await service.processPendingBlocks();
    expect(notifyPendingReconnect).not.toHaveBeenCalled();
    expect(service.wallet.pendingBlocks.length).toBe(1);
  });
});

describe('WalletService successful incoming-block coalescing', () => {
  it('does not retry a previously successful receivable block', async () => {
    // The successful-block cache stores hashes, never objects. Repeated
    // confirmations must not trigger another Ledger or PoW transaction.
    const service = Object.create(WalletService.prototype) as any;
    const generateReceive = jasmine.createSpy('generateReceive');
    service.wallet = {
      type: 'seed', locked: false,
      pendingBlocks: [{ account: 'nano_test', hash: 'already-received', amount: '1', source: 'nano_sender' }]
    };
    service.appSettings = { settings: { pendingOption: 'automatic' } };
    service.nanoBlock = { generateReceive };
    service.successfulBlocks = ['already-received'];
    service.processingPending = false;
    // Object.create bypasses class field initializers (the real service initializes this Set).
    service.rejectedAutoReceiveHashes = new Set<string>();

    jasmine.clock().install();
    try {
      await service.processPendingBlocks();
      expect(generateReceive).not.toHaveBeenCalled();
      expect(service.wallet.pendingBlocks.length).toBe(1);
    } finally {
      jasmine.clock().uninstall();
    }
  });
});


describe('WalletService staged Ledger replacement', () => {
  it('derives only Ledger account zero without RPC and does not reuse old wallet accounts', async () => {
    const service = Object.create(WalletService.prototype) as any;
    const previous = [{ id: 'nano_old', index: 0 }];
    service.wallet = { type: 'ledger', accounts: previous };
    service.ledgerService = {
      getLedgerAccount: jasmine.createSpy('getLedgerAccount')
        .and.callFake(async (index: number) => ({ address: 'nano_' + index, publicKey: 'A' }))
    };
    service.api = { accountsFrontiers: jasmine.createSpy('accountsFrontiers')
      .and.returnValue(Promise.reject(new Error('RPC offline'))) };
    spyOn(service, 'createLedgerAccount').and.callFake(async (index: number) =>
      ({ id: 'nano_' + index, index }) as any);
    const reset = spyOn(service, 'resetWallet').and.stub();

    const prepared = await service.prepareLedgerReplacementAccounts();

    expect(prepared).toEqual([{ id: 'nano_0', index: 0 }] as any);
    expect(service.wallet.accounts).toBe(previous);
    expect(reset).not.toHaveBeenCalled();
  });

  it('returns a prepared list without modifying the existing wallet', async () => {
    const service = Object.create(WalletService.prototype) as any;
    const previous = [{ id: 'nano_old', index: 0 }];
    service.wallet = { type: 'ledger', accounts: previous };
    service.ledgerService = {
      getLedgerAccount: jasmine.createSpy('getLedgerAccount')
        .and.callFake(async (index: number) => ({ address: 'nano_' + index, publicKey: 'AAAA' }))
    };
    service.api = { accountsFrontiers: jasmine.createSpy('accountsFrontiers')
      .and.callFake(async () => ({ frontiers: { nano_2: 'BBBB' } })) };
    service.util = { nano: { isValidHash: () => true } };
    spyOn(service, 'createLedgerAccount')
      .and.callFake(async (index: number) => ({ id: 'nano_' + index, index }));
    const reset = spyOn(service, 'resetWallet').and.stub();

    const prepared = await service.prepareLedgerReplacementAccounts();

    expect(prepared).toEqual([{ id: 'nano_2', index: 2 }]);
    expect(service.wallet.accounts).toBe(previous);
    expect(reset).not.toHaveBeenCalled();
  });

  it('refuses to mix accounts if the connected Ledger changes during discovery', async () => {
    const service = Object.create(WalletService.prototype) as any;
    const previous = [{ id: 'nano_old', index: 0 }];
    service.wallet = { type: 'ledger', accounts: previous };
    let firstAccountReads = 0;
    service.ledgerService = {
      getLedgerAccount: jasmine.createSpy('getLedgerAccount').and.callFake(async (index: number) => {
        if (index === 0 && ++firstAccountReads > 1) return { address: 'nano_swapped', publicKey: 'AAAA' };
        return { address: 'nano_' + index, publicKey: 'AAAA' };
      })
    };
    service.api = { accountsFrontiers: jasmine.createSpy('accountsFrontiers')
      .and.callFake(async () => ({ frontiers: {} })) };
    service.util = { nano: { isValidHash: () => true } };

    await expectAsync(service.prepareLedgerReplacementAccounts())
      .toBeRejectedWithError('Ledger changed during account discovery. Please retry.');
    expect(service.wallet.accounts).toBe(previous);
  });

  it('publishes new accounts only after an explicit activation', () => {
    const service = Object.create(WalletService.prototype) as any;
    service.wallet = {
      type: 'ledger', accounts: [{ id: 'nano_old', index: 0 }],
      ledgerDeviceModel: 'nanoX'
    };
    // Activation reads the model from the detected transport. Model it in
    // this isolated fixture instead of changing production behavior.
    service.ledgerService = { connectedDeviceModel: 'nanoSPlus' };
    service.resetWallet = jasmine.createSpy('resetWallet').and.callFake(() => {
      service.wallet.accounts = [];
      service.wallet.type = 'seed';
      service.wallet.ledgerDeviceModel = null;
    });
    service.websocket = { subscribeAccounts: jasmine.createSpy('subscribeAccounts') };
    service.saveWalletExport = jasmine.createSpy('saveWalletExport');
    service.informNewWallet = jasmine.createSpy('informNewWallet');
    service.reloadBalances = jasmine.createSpy('reloadBalances').and.resolveTo();

    service.activatePreparedLedgerWallet([{ id: 'nano_new', index: 0 }]);

    expect(service.resetWallet).toHaveBeenCalled();
    expect(service.wallet.type).toBe('ledger');
    expect(service.wallet.ledgerDeviceModel).toBe('nanoSPlus');
    expect(service.wallet.accounts).toEqual([{ id: 'nano_new', index: 0 }]);
    expect(service.websocket.subscribeAccounts).toHaveBeenCalledWith(['nano_new']);
    expect(service.saveWalletExport).toHaveBeenCalled();
  });
});

describe('WalletService invalid RPC response protection', () => {
  function setup() {
    const service = Object.create(WalletService.prototype) as any;
    const balance = { toString: () => '1000000000000000000000000000000' };
    service.wallet = {
      accounts: [{ id: 'nano_test' }], balance, pending: '100',
      updatingBalance: false, balanceInitialized: true
    };
    service.price = { price: { lastPrice: 0.30 } };
    // refreshBalances snapshots the selected endpoint to reject mixed-node data.
    service.appSettings = { settings: { serverAPI: 'https://a.invalid/rpc' } };
    service.api = {
      accountsBalances: jasmine.createSpy('accountsBalances'),
      accountsFrontiers: jasmine.createSpy('accountsFrontiers')
    };
    return { service, balance };
  }
  it('keeps known balances when Nano.to returns an HTTP-200 JSON error', async () => {
    const { service, balance } = setup();
    service.api.accountsBalances.and.resolveTo({ error: 'Rate limit exceeded' });
    service.api.accountsFrontiers.and.resolveTo({ frontiers: {} });
    await expectAsync(service.reloadBalances())
      .toBeRejectedWithError('Invalid accounts_balances RPC response');
    expect(service.wallet.balance).toBe(balance);
    expect(service.wallet.pending).toBe('100');
    expect(service.wallet.balanceInitialized).toBeTrue();
    expect(service.wallet.updatingBalance).toBeFalse();
  });
  it('keeps known balances when a gateway omits the accounts_balances map', async () => {
    const { service, balance } = setup();
    service.api.accountsBalances.and.resolveTo({ status: 'success' });
    await expectAsync(service.reloadBalances())
      .toBeRejectedWithError('Invalid accounts_balances RPC response');
    expect(service.api.accountsFrontiers).not.toHaveBeenCalled();
    expect(service.wallet.balance).toBe(balance);
  });
  it('rejects invalid accounts_frontiers before changing the wallet balance', async () => {
    const { service, balance } = setup();
    service.api.accountsBalances.and.resolveTo({ balances: {} });
    service.api.accountsFrontiers.and.resolveTo({ error: 'Unsupported action' });
    await expectAsync(service.reloadBalances())
      .toBeRejectedWithError('Invalid accounts_frontiers RPC response');
    expect(service.wallet.balance).toBe(balance);
    expect(service.wallet.pending).toBe('100');
  });
});

describe('WalletService pending receive unlock action', () => {
  function setup(type: 'seed' | 'ledger' = 'seed', locked = true) {
    const service = Object.create(WalletService.prototype) as WalletService;
    const request$ = new BehaviorSubject<boolean>(false);
    const notifications = {
      sendWarning: jasmine.createSpy('sendWarning'),
      removeNotification: jasmine.createSpy('removeNotification')
    };
    (service as any).wallet = { type, locked, accounts: [{id: 'nano_account'}], unlockModalRequested$: request$ };
    (service as any).notifications = notifications;
    spyOn(service, 'isConfigured').and.returnValue(true);
    return {service, request$, notifications};
  }

  it('offers an actionable warning and requests the existing modal without unlocking funds', () => {
    const {service, request$, notifications} = setup();
    service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
    expect(notifications.sendWarning).toHaveBeenCalledTimes(1);
    const [message, options] = notifications.sendWarning.calls.mostRecent().args;
    expect(message).toBe('New incoming transaction - Unlock the wallet to receive');
    expect(options.identifier).toBe('pending-locked');
    expect(options.action.labelKey).toBe('ui-notifications.unlock-wallet-action');
    expect(request$.value).toBeFalse();
    options.action.run();
    expect(notifications.removeNotification).toHaveBeenCalledOnceWith('pending-locked');
    expect(request$.value).toBeTrue();
    expect((service as any).wallet.locked).toBeTrue();
  });

  it('ignores a previously rendered action if the software wallet has been unlocked', () => {
    const {service, request$, notifications} = setup();
    service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
    const options = notifications.sendWarning.calls.mostRecent().args[1];
    (service as any).wallet.locked = false;
    options.action.run();
    expect(notifications.removeNotification).not.toHaveBeenCalled();
    expect(request$.value).toBeFalse();
  });

  it('never prompts for a software wallet password when the wallet is Ledger-backed', () => {
    const {service, request$, notifications} = setup('ledger');
    service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
    service.requestPendingWalletUnlock();
    expect(notifications.sendWarning).not.toHaveBeenCalled();
    expect(request$.value).toBeFalse();
  });

  it('does not offer a redundant shortcut when the wallet is already unlocked', () => {
    const {service, notifications} = setup('seed', false);
    service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
    expect(notifications.sendWarning).not.toHaveBeenCalled();
  });
});

// Account Add / Hide mode must not lose confirmed receivables or prematurely
// prompt for a password while users are managing account visibility.
describe('WalletService account-management pending reconciliation', () => {
  function setup() {
    const service = Object.create(WalletService.prototype) as WalletService;
    const notifications = {
      sendWarning: jasmine.createSpy('sendWarning'),
      removeNotification: jasmine.createSpy('removeNotification')
    };
    (service as any).notifications = notifications;
    (service as any).appSettings = {settings: {pendingOption: 'amount'}};
    (service as any).wallet = {
      type: 'seed', locked: true, hasPending: true, accounts: [{id: 'nano_account'}],
      unlockModalRequested$: new BehaviorSubject<boolean>(false)
    };
    spyOn(service, 'isConfigured').and.returnValue(true);
    return {service, notifications};
  }

  it('defers the unlock action while managing accounts and restores it after validation', () => {
    const {service, notifications} = setup();
    service.setAccountManagementMode(true);
    service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
    expect(notifications.sendWarning).not.toHaveBeenCalled();
    expect(notifications.removeNotification).toHaveBeenCalledWith('pending-locked');
    service.setAccountManagementMode(false);
    service.notifyPendingAfterAccountManagement();
    expect(service.hasPendingTransactions()).toBeTrue();
    expect(notifications.sendWarning).toHaveBeenCalledTimes(1);
    expect(notifications.sendWarning.calls.mostRecent().args[1].action.labelKey)
      .toBe('ui-notifications.unlock-wallet-action');
  });

  it('does not invent a notice for a zero confirmed receivable balance', () => {
    const {service, notifications} = setup();
    (service as any).wallet.hasPending = false;
    service.notifyPendingAfterAccountManagement();
    expect(notifications.sendWarning).not.toHaveBeenCalled();
  });

  it('respects manual mode and never offers automatic receiving on Validate', () => {
    const {service, notifications} = setup();
    (service as any).appSettings.settings.pendingOption = 'manual';
    service.notifyPendingAfterAccountManagement();
    const [message, options] = notifications.sendWarning.calls.mostRecent().args;
    expect(message).toBe('Incoming transaction(s) found - Set to be received manually');
    expect(options.action).toBeUndefined();
  });
});

describe('WalletService receivable balance reconciliation', () => {
  const raw = '10000000000000000000000000000000';

  function setup() {
    const service = Object.create(WalletService.prototype) as any;
    const account = (id: string) => ({
      id, balance: new BigNumber(0), pending: new BigNumber(raw),
      pendingRaw: new BigNumber(0), pendingFiat: 3, receivePow: true, frontier: null
    });
    service.nano = 1e24;
    const first = account('nano_first');
    const second = account('nano_second');
    service.wallet = {
      accounts: [first, second], pendingBlocks: [],
      pending: new BigNumber(raw), hasPending: true, updatingBalance: false
    };
    service.price = { price: { lastPrice: 0.3 } };
    service.appSettings = { settings: {} };
    service.util = {
      nano: { rawToMnano: (amount: BigNumber) => amount.div('1e30'), isValidHash: () => false },
      account: { getAccountPublicKey: (id: string) => id }
    };
    service.api = {
      accountsBalances: jasmine.createSpy().and.resolveTo({ balances: {
        nano_first: { balance: raw, pending: raw },
        nano_second: { balance: '0', pending: raw }
      }}),
      accountsFrontiers: jasmine.createSpy().and.resolveTo({ frontiers: {} }),
      accountsPendingSorted: jasmine.createSpy()
    };
    service.workPool = { addWorkToCache: jasmine.createSpy() };
    service.rejectedAutoReceiveHashes = new Set();
    service.successfulBlocks = [];
    service.wallet.pendingBlocksUpdate$ = new Subject();
    service.informBalanceRefresh = jasmine.createSpy();
    service.processPendingBlocks = jasmine.createSpy().and.resolveTo();
    return { service, first, second };
  }

  it('clears the blue receivable badge for a credited account omitted from the successful snapshot', async () => {
    const { service, first, second } = setup();
    service.api.accountsPendingSorted.and.resolveTo({ blocks: {} });
    await service.reloadBalances();
    expect(first.balance.toFixed()).toBe(raw);
    expect(first.pending.isZero()).toBeTrue();
    expect(second.pending.isZero()).toBeTrue();
    expect(first.receivePow).toBeFalse();
    expect(service.wallet.pending.isZero()).toBeTrue();
    expect(service.wallet.hasPending).toBeFalse();
  });

  it('clears only the credited account while preserving other real receivables', async () => {
    const { service, first, second } = setup();
    service.api.accountsPendingSorted.and.resolveTo({ blocks: {
      nano_second: { sourceHash: { amount: raw, source: 'nano_sender' } }
    } });
    await service.reloadBalances();
    expect(first.balance.toFixed()).toBe(raw);
    expect(first.pending.isZero()).toBeTrue();
    expect(second.pending.toFixed()).toBe(raw);
    expect(service.wallet.pending.toFixed()).toBe(raw);
    expect(service.wallet.hasPending).toBeTrue();
  });

  it('publishes verified confirmed balances but retains pending state if the receivable RPC fails', async () => {
    const { service, first } = setup();
    service.api.accountsPendingSorted.and.resolveTo({ error: 'RPC unavailable' });
    await expectAsync(service.reloadBalances()).toBeRejectedWithError('Invalid accounts_receivable RPC response');
    expect(first.pending.toFixed()).toBe(raw);
    expect(first.balance.toFixed()).toBe(raw);
    expect(service.wallet.balance.toFixed()).toBe(raw);
    expect(service.wallet.balanceInitialized).toBeTrue();
    expect(service.wallet.hasPending).toBeTrue();
    expect(service.processPendingBlocks).not.toHaveBeenCalled();
    expect(service.informBalanceRefresh).not.toHaveBeenCalled();
  });

  it('discards the mixed snapshot and refreshes all wallet reads after a server switch', async () => {
    const { service, first } = setup();
    service.appSettings.settings.serverAPI = 'https://a.invalid/rpc';
    service.api.accountsPendingSorted.and.callFake(async () => {
      service.appSettings.settings.serverAPI = 'https://b.invalid/rpc';
      return { blocks: {} };
    });
    await service.reloadBalances();
    expect(service.api.accountsBalances).toHaveBeenCalledTimes(2);
    expect(service.api.accountsFrontiers).toHaveBeenCalledTimes(2);
    expect(service.api.accountsPendingSorted).toHaveBeenCalledTimes(2);
    expect(first.balance.toFixed()).toBe(raw);
    expect(service.wallet.balanceInitialized).toBeTrue();
  });
});


describe('WalletService reconciliation after a published send', () => {
  const previous = 'A'.repeat(64);
  const hash = 'B'.repeat(64);

  function setup() {
    const published$ = new Subject<PublishedSend>();
    const transactions$ = new Subject<any>();
    const notifications = { sendWarning: jasmine.createSpy('sendWarning'), sendInfo: jasmine.createSpy('sendInfo') };
    const addressBook = {
      addressBook$: of(null),
      getTransactionTrackingById: (id: string) => id === 'nano_destination',
      getAccountName: (id: string) => id
    };
    const service = new WalletService(
      { nano: { rawToMnano: (amount: string) => new BigNumber(amount) } } as any,
      { sendPublished$: published$ } as any,
      { settings: {} } as any, addressBook as any, null as any, null as any,
      { newTransactions$: transactions$, connected$: new Subject<void>() } as any,
      null as any, { ledgerStatus$: new Subject() } as any, null as any, notifications as any
    );
    const account = { id: 'nano_test', frontier: previous, balance: new BigNumber('12') };
    service.wallet.type = 'ledger';
    service.wallet.accounts = [account] as any;
    const publish = (balance = '0') => published$.next({ account: account.id, previous, hash, balance });
    const snapshot = (balance = '0') => {
      account.frontier = hash;
      account.balance = new BigNumber(balance);
      service.wallet.balance = account.balance;
    };
    const refresh = spyOn(service, 'reloadBalances').and.callFake(async () => snapshot());
    return { service, account, published$, transactions$, notifications, publish, snapshot, refresh };
  }

  it('refreshes an entire balance to zero without a WebSocket or Ledger connection', fakeAsync(() => {
    const { service, account, publish, refresh, notifications } = setup();
    publish();
    flushMicrotasks();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(account.balance.isZero()).toBeTrue();
    expect(service.wallet.balance.isZero()).toBeTrue();
    tick(8000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(notifications.sendWarning).not.toHaveBeenCalled();
  }));

  it('retries a stale balance even when the frontier already equals the send hash', fakeAsync(() => {
    const { account, publish, snapshot, refresh } = setup();
    let attempts = 0;
    refresh.and.callFake(async () => {
      account.frontier = hash;
      if (++attempts === 2) snapshot('5');
    });
    publish('5');
    flushMicrotasks();
    expect(account.balance.toFixed()).toBe('12');
    tick(750);
    expect(account.balance.toFixed()).toBe('5');
    tick(8000);
    expect(refresh).toHaveBeenCalledTimes(2);
  }));

  it('recovers from a read failure without reporting the send as failed', fakeAsync(() => {
    const { publish, snapshot, refresh, notifications } = setup();
    let attempts = 0;
    refresh.and.callFake(async () => {
      if (++attempts === 1) throw new Error('RPC offline');
      snapshot();
    });
    publish();
    flushMicrotasks();
    tick(750);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(notifications.sendWarning).not.toHaveBeenCalled();
  }));

  it('limits failed reads and retains the last known balance', fakeAsync(() => {
    const { account, publish, refresh, notifications } = setup();
    refresh.and.callFake(async () => { throw new Error('RPC offline'); });
    publish();
    tick(10000);
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(account.balance.toFixed()).toBe('12');
    expect(notifications.sendWarning).toHaveBeenCalledTimes(1);
    tick(10000);
    expect(refresh).toHaveBeenCalledTimes(4);
  }));

  it('ignores a non-wallet send and cancels retries when the account is removed', fakeAsync(() => {
    const { service, published$, publish, refresh } = setup();
    published$.next({ account: 'nano_other', previous, hash, balance: '0' });
    expect(refresh).not.toHaveBeenCalled();
    refresh.and.resolveTo();
    publish();
    flushMicrotasks();
    service.wallet.accounts = [];
    tick(10000);
    expect(refresh).toHaveBeenCalledTimes(1);
  }));

  it('deduplicates tracked notifications without skipping duplicate send refreshes', fakeAsync(() => {
    const { service, transactions$, refresh, notifications } = setup();
    const confirmation = {
      account: 'nano_test', amount: '12', hash,
      block: { type: 'state', subtype: 'send', account: 'nano_test', link_as_account: 'nano_destination',
        representative: 'nano_rep' }
    };
    transactions$.next(confirmation);
    flushMicrotasks();
    transactions$.next(confirmation);
    flushMicrotasks();
    expect(service.trackedHashes).toEqual([hash]);
    expect(notifications.sendInfo).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(2);
  }));
});
