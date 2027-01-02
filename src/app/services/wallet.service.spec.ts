import { expect, vi } from "vitest";
import { BigNumber } from 'bignumber.js';
import { of, Subject, BehaviorSubject } from 'rxjs';
import { LedgerStatus } from './ledger.service';
import { WalletService } from './wallet.service';
import { decryptWalletSecret } from './wallet-encryption';
import { decryptWalletQr } from './wallet-qr-transfer';
import { TxType } from './util.service';
import { ApiService } from './api.service';
import { fakeAsync, tick, flushMicrotasks } from '@angular/core/testing';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe('WalletService rejected Ledger auto-receive (0x6985)', () => {
    function setup() {
        const rejected$ = new Subject<{
            account: string;
            sourceBlock: string;
        }>();
        const nanoBlock: any = {
            ledgerReceiveRejected$: rejected$,
            generateReceive: vi.fn().mockName('generateReceive').mockResolvedValue(null)
        };
        const ledger: any = {
            ledgerStatus$: new Subject(),
            ledger: { status: LedgerStatus.READY },
            clearPendingReconnect: vi.fn().mockName('clearPendingReconnect')
        };
        const settings: any = { settings: { pendingOption: 'amount' } };
        const service = new WalletService(null as any, null as any, settings, { addressBook$: of(null) } as any, null as any, null as any, { newTransactions$: of(null), connected$: new Subject<void>() } as any, nanoBlock, ledger, null as any, null as any);
        service.wallet.type = 'ledger';
        service.wallet.locked = false;
        service.wallet.accounts = [{ id: 'nano_account', index: 0 }] as any;
        service.wallet.pendingBlocks = [
            { account: 'nano_account', hash: 'receive-one', amount: '1', source: 'sender' }
        ];
        return { service, rejected$, nanoBlock };
    }

    describe('software wallet automatic receive verification', () => {
        const source = 'A'.repeat(64);
        const receive = { type: 'state', subtype: 'receive', link: source.toLowerCase(), confirmed: 'true', hash: 'B'.repeat(64) };

        function softwareWallet() {
            const { service, nanoBlock } = setup();
            service.wallet.type = 'seed';
            service.wallet.pendingBlocks[0].hash = source;
            const accountHistory = vi.fn().mockResolvedValue({ history: [receive] });
            const notifications = { sendError: vi.fn(), sendSuccess: vi.fn(), removeNotification: vi.fn(), sendWarning: vi.fn() };
            Object.assign(service, {
                api: { accountHistory }, notifications,
                util: { nano: { rawToMnano: () => new BigNumber(1) } },
                noZerosPipe: { transform: () => '1' }
            });
            const refresh = vi.spyOn(service, 'reloadBalances').mockResolvedValue(undefined);
            return { service, nanoBlock, notifications, accountHistory, refresh };
        }

        it('recovers a confirmed receipt after a missing publish hash without republishing', async () => {
            const { service, nanoBlock, notifications, accountHistory, refresh } = softwareWallet();
            await service.processPendingBlocks();
            expect(refresh).toHaveBeenCalledOnce();
            expect(accountHistory).toHaveBeenCalledWith('nano_account', 25, true);
            expect(service.wallet.pendingBlocks).toEqual([]);
            expect(service.successfulBlocks).toContain(source);
            expect(notifications.sendError).not.toHaveBeenCalled();
            expect(notifications.sendSuccess).toHaveBeenCalledOnce();
            expect(nanoBlock.generateReceive).toHaveBeenCalledOnce();
        });

        it('recognizes a confirmed open after a timeout', async () => {
            const { service, nanoBlock, accountHistory, notifications } = softwareWallet();
            nanoBlock.generateReceive.mockRejectedValue(new Error('timeout'));
            accountHistory.mockResolvedValue({ history: [{ ...receive, confirmed: true, subtype: 'open' }] });
            await service.processPendingBlocks();
            expect(notifications.sendSuccess).toHaveBeenCalledOnce();
            expect(service.processingPending).toBe(false);
        });

        for (const mismatch of [{ confirmed: 'false' }, { link: 'C'.repeat(64) }, { subtype: 'send' }, { hash: '' }]) {
            it('keeps the warning despite an empty pending list for ' + JSON.stringify(mismatch), async () => {
                const { service, accountHistory, notifications, refresh } = softwareWallet();
                refresh.mockImplementation(async () => { service.wallet.pendingBlocks = []; });
                accountHistory.mockResolvedValue({ history: [{ ...receive, ...mismatch }] });
                await service.processPendingBlocks();
                expect(notifications.sendError).toHaveBeenCalledOnce();
                expect(notifications.sendSuccess).not.toHaveBeenCalled();
                expect(service.processingPending).toBe(false);
            });
        }

        it('releases the queue when verification is unavailable', async () => {
            const { service, notifications, accountHistory } = softwareWallet();
            accountHistory.mockRejectedValue(new Error('offline'));
            await service.processPendingBlocks();
            expect(notifications.sendError).toHaveBeenCalledOnce();
            expect(service.processingPending).toBe(false);
            expect(service.wallet.pendingBlocks).toHaveLength(1);
        });
    });

    it('does not automatically re-prompt the same pending receive after explicit rejection', async () => {
        const { service, rejected$, nanoBlock } = setup();
        nanoBlock.generateReceive.mockImplementation(async () => {
            rejected$.next({ account: 'nano_account', sourceBlock: 'receive-one' });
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
        const { service, rejected$, nanoBlock } = setup();
        rejected$.next({ account: 'nano_account', sourceBlock: 'receive-one' });
        service.wallet.pendingBlocks.push({
            account: 'nano_account', hash: 'receive-two', amount: '2', source: 'sender'
        });
        await service.processPendingBlocks();
        expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
        expect(nanoBlock.generateReceive).toHaveBeenCalledWith(service.wallet.accounts[0], 'receive-two', true);
        service.resetWallet = service.resetWallet.bind(service);
        (service as any).websocket = { unsubscribeAccounts: vi.fn().mockName('unsubscribeAccounts') };
        service.resetWallet();
        service.wallet.type = 'ledger';
        service.wallet.accounts = [{ id: 'nano_account', index: 0 }] as any;
        service.wallet.pendingBlocks = [{ account: 'nano_account', hash: 'receive-one', amount: '1', source: 'sender' }];
        await service.processPendingBlocks();
        expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(2);
        expect(vi.mocked(nanoBlock.generateReceive).mock.lastCall![1]).toBe('receive-one');
    });

    it('reserves a manual receive before unlocking and excludes its account from automatic reception', async () => {
        const { service, nanoBlock } = setup();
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
        const { service, nanoBlock } = setup();
        (service as any).appSettings.settings.pendingOption = 'manual';
        const account = service.wallet.accounts[0];
        service.wallet.pendingBlocks.push({ account: 'nano_other', hash: 'other', amount: '3', source: 'sender' }, { account: account.id, hash: 'receive-two', amount: '2', source: 'sender' });
        vi.spyOn(service, 'reloadBalances').mockResolvedValue(undefined);
        nanoBlock.generateReceive.mockImplementation(async (_account: unknown, source: string) => {
            expect(service.processingPending).toBe(true);
            if (source === 'receive-one') {
                service.wallet.pendingBlocks.push({ account: account.id, hash: 'later', amount: '4', source: 'sender' });
            }
            return 'new-' + source;
        });
        const result = await service.receivePendingForAccount(account);
        expect(result.received).toBe(2);
        expect(vi.mocked(nanoBlock.generateReceive).mock.calls.map((args: any[]) => args[1])).toEqual(['receive-one', 'receive-two']);
        expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['other', 'later']);
        expect(service.reloadBalances).toHaveBeenCalledTimes(2);
        expect(service.processingPending).toBe(false);
        expect(service.beginManualReceive(account.id)).toBe(true);
        service.endManualReceive(account.id);
    });

    it('stops the batch after Ledger refusal without touching remaining sources', async () => {
        const { service, nanoBlock } = setup();
        service.wallet.pendingBlocks.push({ account: 'nano_account', hash: 'receive-two', amount: '2', source: 'sender' });
        vi.spyOn(service, 'reloadBalances').mockResolvedValue(undefined);
        const result = await service.receivePendingForAccount(service.wallet.accounts[0]);
        expect(result.received).toBe(0);
        expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
        expect(service.wallet.pendingBlocks.length).toBe(2);
        expect(service.processingPending).toBe(false);
    });

    it('reserves before unlock, rejects a second click and stops after unlock cancellation', async () => {
        const { service, nanoBlock } = setup();
        service.wallet.type = 'seed';
        service.wallet.locked = true;
        let cancel!: (value: boolean) => void;
        const unlock = vi.spyOn(service, 'requestWalletUnlock').mockReturnValue(new Promise<boolean>(resolve => { cancel = resolve; }));
        const first = service.receivePendingForAccount(service.wallet.accounts[0]);
        expect(service.processingPending).toBe(true);
        await service.receivePendingForAccount(service.wallet.accounts[0]);
        expect(unlock).toHaveBeenCalledTimes(1);
        cancel(false);
        await first;
        expect(nanoBlock.generateReceive).not.toHaveBeenCalled();
        expect(service.processingPending).toBe(false);
    });

    it('does not remove an unrelated pending block when a received source already disappeared', async () => {
        const { service } = setup();
        await service.removePendingBlock('missing');
        expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['receive-one']);
    });

    it('never signs if the initial authoritative balance refresh fails', async () => {
        const { service, nanoBlock } = setup();
        vi.spyOn(service, 'reloadBalances').mockRejectedValue(new Error('RPC offline'));
        await expect(service.receivePendingForAccount(service.wallet.accounts[0])).rejects.toThrow();
        expect(nanoBlock.generateReceive).not.toHaveBeenCalled();
        expect(service.wallet.pendingBlocks.length).toBe(1);
        expect(service.processingPending).toBe(false);
        expect(service.beginManualReceive('nano_account')).toBe(true);
        service.endManualReceive('nano_account');
    });

    it('preserves a successful receipt when the final balance refresh fails', async () => {
        const { service, nanoBlock } = setup();
        vi.spyOn(service, 'reloadBalances').mockReturnValueOnce(Promise.resolve()).mockReturnValueOnce(Promise.reject(new Error('RPC offline')));
        nanoBlock.generateReceive.mockResolvedValue('published-receive');
        const result = await service.receivePendingForAccount(service.wallet.accounts[0]);
        expect(result).toEqual({ received: 1, failed: false, refreshFailed: true });
        expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
        expect(service.wallet.pendingBlocks.length).toBe(0);
        expect(service.processingPending).toBe(false);
    });

    it('keeps already published sources successful if a later source fails', async () => {
        const { service, nanoBlock } = setup();
        service.wallet.pendingBlocks.push({ account: 'nano_account', hash: 'receive-two', amount: '2', source: 'sender' });
        vi.spyOn(service, 'reloadBalances').mockResolvedValue(undefined);
        nanoBlock.generateReceive.mockImplementation(async (_account: unknown, source: string) => {
            if (source === 'receive-one')
                return 'published-receive';
            throw new Error('RPC offline');
        });
        const result = await service.receivePendingForAccount(service.wallet.accounts[0]);
        expect(result).toEqual({ received: 1, failed: true, refreshFailed: false });
        expect(service.wallet.pendingBlocks.map(block => block.hash)).toEqual(['receive-two']);
        expect(service.processingPending).toBe(false);
    });

    it('ignores refusal notifications for addresses outside the active wallet', async () => {
        const { service, rejected$, nanoBlock } = setup();
        rejected$.next({ account: 'nano_other', sourceBlock: 'receive-one' });
        await service.processPendingBlocks();
        expect(nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
    });
});

describe('WalletService', () => {
    it('initializes with isolated websocket and address-book event streams', () => {
        // Constructor smoke test: no real RPC connection, Ledger or wallet secrets.
        const service = new WalletService(null as any, null as any, null as any, { addressBook$: of(null) } as any, null as any, null as any, { newTransactions$: of(null), connected$: new Subject<void>() } as any, null as any, { ledgerStatus$: new Subject() } as any, null as any, null as any);
        expect(service.wallet.accounts).toEqual([]);
        expect(service.wallet.updatingBalance).toBe(false);
    });
});


describe('WalletService verified hardware model updates', () => {
    it('updates the saved model when a Nano X with the same seed is verified after Nano S Plus', () => {
        const ledgerService: any = { ledgerStatus$: new Subject() };
        const service = new WalletService(null as any, null as any, null as any, { addressBook$: of(null) } as any, null as any, null as any, { newTransactions$: of(null), connected$: new Subject<void>() } as any, null as any, ledgerService, null as any, null as any);
        service.wallet.type = 'ledger';
        service.wallet.accounts = [{ id: 'nano_same', index: 0 }] as any;
        service.wallet.ledgerDeviceModel = 'nanoSPlus';
        const saved = vi.spyOn(service, 'saveWalletExport').mockReturnValue(undefined);
        expect(ledgerService.onVerifiedDeviceModel).toEqual(expect.any(Function));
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
            type: 'ledger', accounts: [{ id: 'nano_account', index: 0 }],
            selectedAccount: null, selectedAccountId: null,
            ledgerDeviceModel: 'nanoSPlus'
        };
        const exported = service.generateWalletExport();
        expect(exported.ledgerDeviceModel).toBe('nanoSPlus');
        expect(exported.accounts).toEqual([{ id: 'nano_account', index: 0 }]);
        const prev = localStorage.getItem(service.storeKey);
        try {
            localStorage.setItem(service.storeKey, JSON.stringify(exported));
            service.resetWallet = vi.fn().mockName('resetWallet').mockImplementation(() => {
                service.wallet = { type: 'seed', accounts: [], ledgerDeviceModel: null };
            });
            service.loadWalletAccount = vi.fn().mockName('loadWalletAccount').mockImplementation((index: number, id: string) => service.wallet.accounts.push({ index, id }));
            await service.loadStoredWallet();
            expect(service.wallet.ledgerDeviceModel).toBe('nanoSPlus');
            expect(service.wallet.accounts).toEqual([{ index: 0, id: 'nano_account' }]);
        }
        finally {
            if (prev === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, prev);
        }
    });

    it('does not infer a hardware model from old or untrusted wallet exports', async () => {
        const service = Object.create(WalletService.prototype) as any;
        service.storeKey = 'nault-model-legacy-test';
        service.resetWallet = vi.fn().mockName('resetWallet').mockImplementation(() => {
            service.wallet = { type: 'seed', accounts: [], ledgerDeviceModel: null };
        });
        service.loadWalletAccount = vi.fn().mockName('loadWalletAccount');
        const prior = localStorage.getItem(service.storeKey);
        try {
            for (const value of [undefined, 'custom-invented', 'nanoX']) {
                const data = { type: 'ledger', ...(value ? { ledgerDeviceModel: value } : {}) };
                localStorage.setItem(service.storeKey, JSON.stringify(data));
                await service.loadStoredWallet();
                expect(service.wallet.ledgerDeviceModel).toBe(value === 'nanoX' ? 'nanoX' : null);
            }
        }
        finally {
            if (prior === null)
                localStorage.removeItem(service.storeKey);
            else
                localStorage.setItem(service.storeKey, prior);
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
            accountsBalances: vi.fn().mockName('accountsBalances'),
            accountsFrontiers: vi.fn().mockName('accountsFrontiers')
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
        vi.spyOn(service as any, 'refreshBalances').mockRejectedValue(new Error('RPC unavailable'));

        let caughtError: any;
        try {
            await service.reloadBalances();
        }
        catch (error) {
            caughtError = error;
        }

        expect(caughtError).toEqual(expect.any(Error));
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
        vi.spyOn(service as any, 'refreshBalances').mockImplementation(async () => {
            callCount++;
            if (callCount === 1)
                await firstRpc;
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
        const notifications = { sendWarning: vi.fn().mockName('sendWarning') };
        const service = new WalletService(null as any, null as any, null as any, { addressBook$: of(null) } as any, null as any, null as any, { newTransactions$: of(null), connected$ } as any, null as any, { ledgerStatus$: new Subject() } as any, null as any, notifications as any);
        const refresh = vi.spyOn(service, 'reloadBalances').mockResolvedValue(undefined);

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
        const notifications = { sendWarning: vi.fn().mockName('sendWarning') };
        const service = new WalletService(null as any, null as any, null as any, { addressBook$: of(null) } as any, null as any, null as any, { newTransactions$: of(null), connected$ } as any, null as any, { ledgerStatus$: new Subject() } as any, null as any, notifications as any);
        service.wallet.accounts = [{ id: 'nano_test' }] as any;
        vi.spyOn(service, 'reloadBalances').mockRejectedValue(new Error('RPC offline'));

        connected$.next();
        await Promise.resolve();
        await Promise.resolve();
        expect(notifications.sendWarning).toHaveBeenCalled();
    });
});

describe('WalletService Ledger receive scheduling', () => {
    function setup(status: string) {
        const service = Object.create(WalletService.prototype) as any;
        const notifyPendingReconnect = vi.fn().mockName('notifyPendingReconnect');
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
        const generateReceive = vi.fn().mockName('generateReceive');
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

        vi.useFakeTimers();
        try {
            await service.processPendingBlocks();
            expect(generateReceive).not.toHaveBeenCalled();
            expect(service.wallet.pendingBlocks.length).toBe(1);
        }
        finally {
            vi.useRealTimers();
        }
    });
});


describe('WalletService staged Ledger replacement', () => {
    it('derives only Ledger account zero without RPC and does not reuse old wallet accounts', async () => {
        const service = Object.create(WalletService.prototype) as any;
        const previous = [{ id: 'nano_old', index: 0 }];
        service.wallet = { type: 'ledger', accounts: previous };
        service.ledgerService = {
            getLedgerAccount: vi.fn().mockName('getLedgerAccount').mockImplementation(async (index: number) => ({ address: 'nano_' + index, publicKey: 'A' }))
        };
        service.api = { accountsFrontiers: vi.fn().mockName('accountsFrontiers').mockRejectedValue(new Error('RPC offline')) };
        vi.spyOn(service as { createLedgerAccount: (index: number) => Promise<any> }, 'createLedgerAccount').mockImplementation(async (index: number) => ({ id: 'nano_' + index, index }) as any);
        const reset = vi.spyOn(service, 'resetWallet').mockImplementation(() => {
        });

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
            getLedgerAccount: vi.fn().mockName('getLedgerAccount').mockImplementation(async (index: number) => ({ address: 'nano_' + index, publicKey: 'AAAA' }))
        };
        service.api = { accountsFrontiers: vi.fn().mockName('accountsFrontiers').mockImplementation(async () => ({ frontiers: { nano_2: 'BBBB' } })) };
        service.util = { nano: { isValidHash: () => true } };
        vi.spyOn(service as { createLedgerAccount: (index: number) => Promise<any> }, 'createLedgerAccount').mockImplementation(async (index: number) => ({ id: 'nano_' + index, index }));
        const reset = vi.spyOn(service, 'resetWallet').mockImplementation(() => {
        });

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
            getLedgerAccount: vi.fn().mockName('getLedgerAccount').mockImplementation(async (index: number) => {
                if (index === 0 && ++firstAccountReads > 1)
                    return { address: 'nano_swapped', publicKey: 'AAAA' };
                return { address: 'nano_' + index, publicKey: 'AAAA' };
            })
        };
        service.api = { accountsFrontiers: vi.fn().mockName('accountsFrontiers').mockImplementation(async () => ({ frontiers: {} })) };
        service.util = { nano: { isValidHash: () => true } };

        await expect(service.prepareLedgerReplacementAccounts()).rejects.toThrowError('Ledger changed during account discovery. Please retry.');
        expect(service.wallet.accounts).toBe(previous);
    });

    it('rejects activation of a locked software wallet before resetting or saving anything', () => {
        const service = Object.create(WalletService.prototype) as any;
        const previous = { type: 'seed', locked: true, seed: 'encrypted-wallet', accounts: [{ id: 'nano_old', index: 0 }] };
        service.wallet = previous;
        service.resetWallet = vi.fn();
        service.saveWalletExport = vi.fn();
        expect(() => service.activatePreparedLedgerWallet([{ id: 'nano_new', index: 0 }], () => true))
            .toThrowError('Wallet replacement not authorized');
        expect(service.resetWallet).not.toHaveBeenCalled();
        expect(service.saveWalletExport).not.toHaveBeenCalled();
        expect(service.wallet).toBe(previous);
    });

    it('invalidates a pending Ledger setup even after the software wallet is unlocked again', () => {
        const service = Object.create(WalletService.prototype) as any;
        service.wallet = { type: 'seed', locked: false, seed: 'fixture' };
        service.walletSecurityRevision = 1;
        service.walletCiphertext = 'encrypted-wallet';
        const authorized = service.captureLedgerReplacementGuard();
        expect(authorized()).toBe(true);
        service.wallet.locked = true;
        service.walletSecurityRevision++;
        expect(authorized()).toBe(false);
        service.wallet.locked = false;
        expect(authorized()).toBe(false);
        service.resetWallet = vi.fn();
        expect(() => service.activatePreparedLedgerWallet([{ id: 'nano_new', index: 0 }], authorized))
            .toThrowError('Wallet replacement not authorized');
        expect(service.resetWallet).not.toHaveBeenCalled();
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
        service.resetWallet = vi.fn().mockName('resetWallet').mockImplementation(() => {
            service.wallet.accounts = [];
            service.wallet.type = 'seed';
            service.wallet.ledgerDeviceModel = null;
        });
        service.websocket = { subscribeAccounts: vi.fn().mockName('subscribeAccounts') };
        service.saveWalletExport = vi.fn().mockName('saveWalletExport');
        service.informNewWallet = vi.fn().mockName('informNewWallet');
        service.reloadBalances = vi.fn().mockName('reloadBalances').mockResolvedValue(undefined);

        service.activatePreparedLedgerWallet([{ id: 'nano_new', index: 0 }], service.captureLedgerReplacementGuard());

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
            accountsBalances: vi.fn().mockName('accountsBalances'),
            accountsFrontiers: vi.fn().mockName('accountsFrontiers')
        };
        return { service, balance };
    }
    it('keeps known balances when Nano.to returns an HTTP-200 JSON error', async () => {
        const { service, balance } = setup();
        service.api.accountsBalances.mockResolvedValue({ error: 'Rate limit exceeded' });
        service.api.accountsFrontiers.mockResolvedValue({ frontiers: {} });
        await expect(service.reloadBalances()).rejects.toThrowError('Invalid accounts_balances RPC response');
        expect(service.wallet.balance).toBe(balance);
        expect(service.wallet.pending).toBe('100');
        expect(service.wallet.balanceInitialized).toBe(true);
        expect(service.wallet.updatingBalance).toBe(false);
    });
    it('keeps known balances when a gateway omits the accounts_balances map', async () => {
        const { service, balance } = setup();
        service.api.accountsBalances.mockResolvedValue({ status: 'success' });
        await expect(service.reloadBalances()).rejects.toThrowError('Invalid accounts_balances RPC response');
        expect(service.api.accountsFrontiers).not.toHaveBeenCalled();
        expect(service.wallet.balance).toBe(balance);
    });
    it('rejects invalid accounts_frontiers before changing the wallet balance', async () => {
        const { service, balance } = setup();
        service.api.accountsBalances.mockResolvedValue({ balances: {} });
        service.api.accountsFrontiers.mockResolvedValue({ error: 'Unsupported action' });
        await expect(service.reloadBalances()).rejects.toThrowError('Invalid accounts_frontiers RPC response');
        expect(service.wallet.balance).toBe(balance);
        expect(service.wallet.pending).toBe('100');
    });
});

describe('WalletService pending receive unlock action', () => {
    function setup(type: 'seed' | 'ledger' = 'seed', locked = true) {
        const service = Object.create(WalletService.prototype) as WalletService;
        const request$ = new BehaviorSubject<boolean>(false);
        const notifications = {
            sendWarning: vi.fn().mockName('sendWarning'),
            removeNotification: vi.fn().mockName('removeNotification')
        };
        (service as any).wallet = { type, locked, accounts: [{ id: 'nano_account' }], unlockModalRequested$: request$ };
        (service as any).notifications = notifications;
        vi.spyOn(service, 'isConfigured').mockReturnValue(true);
        return { service, request$, notifications };
    }

    it('offers an actionable warning and requests the existing modal without unlocking funds', () => {
        const { service, request$, notifications } = setup();
        service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
        expect(notifications.sendWarning).toHaveBeenCalledTimes(1);
        const [message, options] = vi.mocked(notifications.sendWarning).mock.lastCall!;
        expect(message).toBe('New incoming transaction - Unlock the wallet to receive');
        expect(options.identifier).toBe('pending-locked');
        expect(options.action.labelKey).toBe('ui-notifications.unlock-wallet-action');
        expect(request$.value).toBe(false);
        options.action.run();
        expect(notifications.removeNotification).toHaveBeenCalledTimes(1);
        expect(notifications.removeNotification).toHaveBeenCalledWith('pending-locked');
        expect(request$.value).toBe(true);
        expect((service as any).wallet.locked).toBe(true);
    });

    it('ignores a previously rendered action if the software wallet has been unlocked', () => {
        const { service, request$, notifications } = setup();
        service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
        const options = vi.mocked(notifications.sendWarning).mock.lastCall![1];
        (service as any).wallet.locked = false;
        options.action.run();
        expect(notifications.removeNotification).not.toHaveBeenCalled();
        expect(request$.value).toBe(false);
    });

    it('never prompts for a software wallet password when the wallet is Ledger-backed', () => {
        const { service, request$, notifications } = setup('ledger');
        service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
        service.requestPendingWalletUnlock();
        expect(notifications.sendWarning).not.toHaveBeenCalled();
        expect(request$.value).toBe(false);
    });

    it('does not offer a redundant shortcut when the wallet is already unlocked', () => {
        const { service, notifications } = setup('seed', false);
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
            sendWarning: vi.fn().mockName('sendWarning'),
            removeNotification: vi.fn().mockName('removeNotification')
        };
        (service as any).notifications = notifications;
        (service as any).appSettings = { settings: { pendingOption: 'amount' } };
        (service as any).wallet = {
            type: 'seed', locked: true, hasPending: true, accounts: [{ id: 'nano_account' }],
            unlockModalRequested$: new BehaviorSubject<boolean>(false)
        };
        vi.spyOn(service, 'isConfigured').mockReturnValue(true);
        return { service, notifications };
    }

    it('defers the unlock action while managing accounts and restores it after validation', () => {
        const { service, notifications } = setup();
        service.setAccountManagementMode(true);
        service.showLockedReceiveNotice('New incoming transaction - Unlock the wallet to receive');
        expect(notifications.sendWarning).not.toHaveBeenCalled();
        expect(notifications.removeNotification).toHaveBeenCalledWith('pending-locked');
        service.setAccountManagementMode(false);
        service.notifyPendingAfterAccountManagement();
        expect(service.hasPendingTransactions()).toBe(true);
        expect(notifications.sendWarning).toHaveBeenCalledTimes(1);
        expect(vi.mocked(notifications.sendWarning).mock.lastCall![1].action.labelKey)
            .toBe('ui-notifications.unlock-wallet-action');
    });

    it('does not invent a notice for a zero confirmed receivable balance', () => {
        const { service, notifications } = setup();
        (service as any).wallet.hasPending = false;
        service.notifyPendingAfterAccountManagement();
        expect(notifications.sendWarning).not.toHaveBeenCalled();
    });

    it('respects manual mode and never offers automatic receiving on Validate', () => {
        const { service, notifications } = setup();
        (service as any).appSettings.settings.pendingOption = 'manual';
        service.notifyPendingAfterAccountManagement();
        const [message, options] = vi.mocked(notifications.sendWarning).mock.lastCall!;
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
            accountsBalances: vi.fn().mockResolvedValue({ balances: {
                    nano_first: { balance: raw, pending: raw },
                    nano_second: { balance: '0', pending: raw }
                } }),
            accountsFrontiers: vi.fn().mockResolvedValue({ frontiers: {} }),
            accountsPendingSorted: vi.fn()
        };
        service.workPool = { addWorkToCache: vi.fn() };
        service.rejectedAutoReceiveHashes = new Set();
        service.successfulBlocks = [];
        service.wallet.pendingBlocksUpdate$ = new Subject();
        service.informBalanceRefresh = vi.fn();
        service.processPendingBlocks = vi.fn().mockResolvedValue(undefined);
        return { service, first, second };
    }

    it('clears the blue receivable badge for a credited account omitted from the successful snapshot', async () => {
        const { service, first, second } = setup();
        service.api.accountsPendingSorted.mockResolvedValue({ blocks: {} });
        await service.reloadBalances();
        expect(first.balance.toFixed()).toBe(raw);
        expect(first.pending.isZero()).toBe(true);
        expect(second.pending.isZero()).toBe(true);
        expect(first.receivePow).toBe(false);
        expect(service.wallet.pending.isZero()).toBe(true);
        expect(service.wallet.hasPending).toBe(false);
    });

    it('clears only the credited account while preserving other real receivables', async () => {
        const { service, first, second } = setup();
        service.api.accountsPendingSorted.mockResolvedValue({ blocks: {
                nano_second: { sourceHash: { amount: raw, source: 'nano_sender' } }
            } });
        await service.reloadBalances();
        expect(first.balance.toFixed()).toBe(raw);
        expect(first.pending.isZero()).toBe(true);
        expect(second.pending.toFixed()).toBe(raw);
        expect(service.wallet.pending.toFixed()).toBe(raw);
        expect(service.wallet.hasPending).toBe(true);
    });

    it('publishes verified confirmed balances but retains pending state if the receivable RPC fails', async () => {
        const { service, first } = setup();
        service.api.accountsPendingSorted.mockResolvedValue({ error: 'RPC unavailable' });
        await expect(service.reloadBalances()).rejects.toThrowError('Invalid accounts_receivable RPC response');
        expect(first.pending.toFixed()).toBe(raw);
        expect(first.balance.toFixed()).toBe(raw);
        expect(service.wallet.balance.toFixed()).toBe(raw);
        expect(service.wallet.balanceInitialized).toBe(true);
        expect(service.wallet.hasPending).toBe(true);
        expect(service.processPendingBlocks).not.toHaveBeenCalled();
        expect(service.informBalanceRefresh).not.toHaveBeenCalled();
    });

    it('discards the mixed snapshot and refreshes all wallet reads after a server switch', async () => {
        const { service, first } = setup();
        service.appSettings.settings.serverAPI = 'https://a.invalid/rpc';
        service.api.accountsPendingSorted.mockImplementation(async () => {
            service.appSettings.settings.serverAPI = 'https://b.invalid/rpc';
            return { blocks: {} };
        });
        await service.reloadBalances();
        expect(service.api.accountsBalances).toHaveBeenCalledTimes(2);
        expect(service.api.accountsFrontiers).toHaveBeenCalledTimes(2);
        expect(service.api.accountsPendingSorted).toHaveBeenCalledTimes(2);
        expect(first.balance.toFixed()).toBe(raw);
        expect(service.wallet.balanceInitialized).toBe(true);
    });
});


describe('WalletService reconciliation after a published balance change', () => {
    const previous = 'A'.repeat(64);
    const hash = 'B'.repeat(64);

    function setup() {
        const api = new ApiService(null as any, null as any, null as any);
        const published$ = api.balanceBlockPublished$;
        const transactions$ = new Subject<any>();
        const notifications = { sendWarning: vi.fn().mockName('sendWarning'), sendInfo: vi.fn().mockName('sendInfo') };
        const addressBook = {
            addressBook$: of(null),
            getTransactionTrackingById: (id: string) => id === 'nano_destination',
            getAccountName: (id: string) => id
        };
        const service = new WalletService({ nano: { rawToMnano: (amount: string) => new BigNumber(amount) } } as any, api, { settings: {} } as any, addressBook as any, null as any, null as any, { newTransactions$: transactions$, connected$: new Subject<void>() } as any, null as any, { ledgerStatus$: new Subject() } as any, null as any, notifications as any);
        const account = { id: 'nano_test', frontier: previous, balance: new BigNumber('12') };
        service.wallet.type = 'ledger';
        service.wallet.accounts = [account] as any;
        const publish = (balance = '0') => published$.next({ account: account.id, previous, hash, balance });
        const snapshot = (balance = '0') => {
            account.frontier = hash;
            account.balance = new BigNumber(balance);
            service.wallet.balance = account.balance;
        };
        const refresh = vi.spyOn(service, 'reloadBalances').mockImplementation(async () => snapshot());
        return { service, api, account, published$, transactions$, notifications, publish, snapshot, refresh };
    }

    for (const subtype of [TxType.receive, TxType.open]) {
        it(`refreshes 1 XNO after ${TxType[subtype]} despite a stale first read and no WebSocket`, fakeAsync(() => {
            const { service, api, account, refresh, snapshot } = setup();
            const one = new BigNumber(10).pow(30);
            const initial = subtype === TxType.open ? new BigNumber(0) : one;
            const balance = initial.plus(one).toFixed();
            account.balance = service.wallet.balance = initial;
            const request = vi.spyOn(api as any, 'request').mockResolvedValue({ hash });
            refresh.mockImplementationOnce(async () => { account.frontier = hash; })
                .mockImplementation(async () => snapshot(balance));
            void api.process({
                account: account.id, previous: subtype === TxType.open ? '0'.repeat(64) : previous,
                balance, link: 'C'.repeat(64)
            }, subtype);
            flushMicrotasks();
            expect(service.wallet.balance.eq(initial)).toBe(true);
            tick(750);
            expect(service.addPendingBlock(account.id, 'C'.repeat(64), one, 'nano_source')).toBe(false);
            expect(account.balance.toFixed()).toBe(balance);
            expect(service.wallet.balance.toFixed()).toBe(balance);
            expect(refresh).toHaveBeenCalledTimes(2);
            expect(request).toHaveBeenCalledTimes(1);
        }));
    }

    it('refreshes an entire balance to zero without a WebSocket or Ledger connection', fakeAsync(() => {
        const { service, account, publish, refresh, notifications } = setup();
        publish();
        flushMicrotasks();
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(account.balance.isZero()).toBe(true);
        expect(service.wallet.balance.isZero()).toBe(true);
        tick(8000);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(notifications.sendWarning).not.toHaveBeenCalled();
    }));

    it('retries a stale balance even when the frontier already equals the send hash', fakeAsync(() => {
        const { account, publish, snapshot, refresh } = setup();
        let attempts = 0;
        refresh.mockImplementation(async () => {
            account.frontier = hash;
            if (++attempts === 2)
                snapshot('5');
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
        refresh.mockImplementation(async () => {
            if (++attempts === 1)
                throw new Error('RPC offline');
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
        refresh.mockImplementation(async () => { throw new Error('RPC offline'); });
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
        refresh.mockResolvedValue(undefined);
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


describe('WalletService new-wallet setup without RPC dependency', () => {
    const seed = '0123456789ABCDEF'.repeat(4);
    const password = 'Disposable password for offline wallet test';

    function setup() {
        const service = Object.create(WalletService.prototype) as WalletService;
        const wallet: any = {
            type: 'seed', locked: false, seed: '', seedBytes: null, password: '',
            accounts: [], selectedAccount: null, selectedAccountId: null, locked$: new BehaviorSubject(false)
        };
        (service as any).wallet = wallet;
        (service as any).storeKey = 'nanovault-wallet-offline-test';
        (service as any).util = { hex: { toUint8: vi.fn().mockReturnValue(new Uint8Array(32)) } };
        (service as any).appSettings = { settings: { walletStore: 'localStorage' } };
        (service as any).walletCiphertext = null;

        vi.spyOn(service, 'resetWallet').mockImplementation(() => {
            wallet.type = 'seed';
            wallet.seed = '';
            wallet.seedBytes = null;
            wallet.locked = false;
            wallet.password = '';
            wallet.accounts = [];
            (service as any).walletCiphertext = null;
        });
        const account = { id: 'nano_test_only', index: 0 } as any;
        (service as any).util.account = {
            generateAccountSecretKeyBytes: vi.fn().mockReturnValue(new Uint8Array(32)),
            generateAccountKeyPair: vi.fn().mockReturnValue({}),
        };
        vi.spyOn(service, 'createKeyedAccount').mockReturnValue(account);
        const subscribe = vi.fn();
        const changed = vi.fn();
        (service as any).websocket = { subscribeAccounts: subscribe, unsubscribeAccounts: vi.fn() };
        (service as any).accountsChanged$ = { next: changed };
        const rpc = vi.spyOn(service, 'reloadBalances').mockRejectedValue(new Error('RPC unavailable'));
        localStorage.removeItem(service.storeKey);
        return { service, wallet, subscribe, changed, rpc };
    }

    afterEach(() => {
        localStorage.removeItem('nanovault-wallet-offline-test');
    });

    it('publishes the new account only after the encrypted local write', async () => {
        const { service, wallet, subscribe, changed, rpc } = setup();
        const events: string[] = [];
        subscribe.mockImplementation(() => events.push(localStorage.getItem(service.storeKey) ? 'saved' : 'early'));
        const pending = service.createNewWallet(seed, password);
        expect(wallet.seed).toBe('');
        expect(subscribe).not.toHaveBeenCalled();
        await pending;
        expect(events).toEqual(['saved']);
        expect(changed).toHaveBeenCalledTimes(1);
        expect(rpc).not.toHaveBeenCalled();
        expect(wallet.accounts).toHaveLength(1);
        expect(wallet.seed).toBe(seed);
    });

    it('rejects a cancelled setup without touching storage or publishing an account', async () => {
        const { service, wallet, subscribe, changed } = setup();
        await expect(service.createNewWallet(seed, password, () => false)).rejects.toThrow();
        expect(localStorage.getItem(service.storeKey)).toBeNull();
        expect(wallet.seed).toBe('');
        expect(subscribe).not.toHaveBeenCalled();
        expect(changed).not.toHaveBeenCalled();
    });

    it('encrypts and saves the new wallet even when RPC is unavailable', async () => {
        const { service, rpc } = setup();
        await service.createNewWallet(seed, password);

        const saved = JSON.parse(localStorage.getItem(service.storeKey) || 'null');
        expect(saved).toBeTruthy();
        expect(saved.type).toBe('seed');
        expect(saved.locked).toBe(true);
        expect(saved.accounts).toEqual([{ id: 'nano_test_only', index: 0 }]);
        expect(saved.ciphertext).toMatch(/^nault:v3:/);
        expect(JSON.stringify(saved)).not.toContain(seed);
        expect(JSON.stringify(saved)).not.toContain(password);
        expect(await decryptWalletSecret(saved.ciphertext, password, 'seed')).toBe(seed);
        expect(rpc).not.toHaveBeenCalled();
    });

    it('rejects locked and overlapping password writes and preserves the backup if a lock interrupts encryption', async () => {
        const { service, wallet } = setup();
        await service.createNewWallet(seed, password);
        const previous = localStorage.getItem(service.storeKey);
        const binding = service.getDeviceUnlockBinding();
        const rotation = service.setSoftwareWalletPassword('Another fictional password');
        await expect(service.setSoftwareWalletPassword('Concurrent fictional password')).rejects.toThrow('already in progress');
        expect(service.lockWallet()).toBe(true);
        await expect(rotation).rejects.toThrow('Wallet changed during password encryption');
        await expect(service.setSoftwareWalletPassword('Locked fictional password')).rejects.toThrow('unlocked software wallet');
        expect(wallet.locked).toBe(true);
        expect(wallet.password).toBe('');
        expect(service.getDeviceUnlockBinding()).toBe(binding);
        expect(localStorage.getItem(service.storeKey)).toBe(previous);
        expect(await decryptWalletSecret(JSON.parse(previous!).ciphertext, password, 'seed')).toBe(seed);
    });

    it('requires a non-null unlocked seed and rejects stale QR exports after locking', async () => {
        const { service, wallet } = setup();
        await service.createNewWallet(seed, password);

        const code = await service.generatePortableWalletQr();
        expect((await decryptWalletQr(code, password)).secret).toBe(seed);
        wallet.seed = null;
        await expect(service.generatePortableWalletQr()).rejects.toThrow('Unlocked modern wallet required');
        wallet.seed = seed;

        const pending = service.generatePortableWalletQr();
        expect(service.lockWallet()).toBe(true);
        await expect(pending).rejects.toThrow('Wallet changed during QR export');
        await expect(service.generatePortableWalletQr()).rejects.toThrow('Unlocked modern wallet required');
    });

    it('retains the live wallet and encrypted backup on a failed write with no subscription', async () => {
        const { service, wallet, subscribe, changed, rpc } = setup();
        await service.createNewWallet(seed, password);
        const before = localStorage.getItem(service.storeKey);
        const previous = wallet.accounts;
        subscribe.mockClear();
        changed.mockClear();
        const spy = vi.spyOn(service as any, 'commitSoftwareBackup').mockImplementation(() => { throw new Error('quota'); });
        try {
            await expect(service.createNewWallet('00'.repeat(32), password)).rejects.toThrow('quota');
        } finally { spy.mockRestore(); }
        expect(wallet.accounts).toBe(previous);
        expect(wallet.seed).toBe(seed);
        expect(localStorage.getItem(service.storeKey)).toBe(before);
        expect(subscribe).not.toHaveBeenCalled();
        expect(changed).not.toHaveBeenCalled();
        expect(rpc).not.toHaveBeenCalled();
        expect(service.lockWallet()).toBe(true);
    });
});
