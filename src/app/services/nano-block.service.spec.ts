import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../testing/component-test.module';
import { TestBed, inject } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { LedgerStatus } from './ledger.service';
import { buildDiagnosticReport, clearDiagnostics } from './diagnostic-report';

import { NanoBlockService } from './nano-block.service';
import { DEFAULT_REPRESENTATIVE } from './default-representative';

describe('NanoBlockService', () => {
    beforeEach(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
            providers: [NanoBlockService]
        });
    });

    it('should be created', inject([NanoBlockService], (service: NanoBlockService) => {
        expect(service).toBeTruthy();
    }));
});


describe('NanoBlockService Ledger signing boundary (#58)', () => {
    function setup() {
        // Isolate the transaction path: the unit test must not open real Bluetooth.
        const service = Object.create(NanoBlockService.prototype) as any;
        service.ledgerReceiveRejected$ = new Subject<{
            account: string;
            sourceBlock: string;
        }>();
        service.inFlightReceives = new Map<string, Promise<string | null>>();
        const account = { id: 'nano_test', index: 0 };
        service.api = {
            accountInfo: vi.fn().mockName('accountInfo').mockResolvedValue({
                frontier: 'previous', representative: 'nano_representative', balance: '1000'
            }),
            process: vi.fn().mockName('process').mockResolvedValue({ hash: 'processed' })
        };
        service.util = { account: { getAccountPublicKey: vi.fn().mockName('getAccountPublicKey').mockReturnValue('public-key') } };
        service.validateAccount = vi.fn().mockName('validateAccount').mockResolvedValue(undefined);
        service.settings = { settings: {} };
        service.workPool = {
            workExists: vi.fn().mockName('workExists').mockReturnValue(true),
            getWork: vi.fn().mockName('getWork').mockResolvedValue('work'),
            addWorkToCache: vi.fn().mockName('addWorkToCache'),
            removeFromCache: vi.fn().mockName('removeFromCache')
        };
        service.notifications = {
            sendInfo: vi.fn().mockName('sendInfo'),
            sendWarning: vi.fn().mockName('sendWarning'),
            removeNotification: vi.fn().mockName('removeNotification')
        };
        service.ledgerService = {
            withSigningSession: vi.fn().mockName('withSigningSession').mockImplementation((task: () => Promise<any>) => task()),
            updateCache: vi.fn().mockName('updateCache').mockResolvedValue(undefined),
            signBlock: vi.fn().mockName('signBlock').mockResolvedValue({ signature: 'signed' })
        };
        return { service, account };
    }

    it('keeps cacheBlock and signBlock in one reserved session and submits once', async () => {
        const { service, account } = setup();
        expect(await service.generateSend(account, 'nano_destination', '1', true)).toBe('processed');
        expect(service.ledgerService.withSigningSession).toHaveBeenCalledTimes(1);
        expect(service.ledgerService.updateCache).toHaveBeenCalledTimes(1);
        expect(service.ledgerService.signBlock).toHaveBeenCalledTimes(1);
        expect(service.api.process).toHaveBeenCalledTimes(1);
    });

    it('reports block signing success and interruption without recording transaction data', async () => {
        clearDiagnostics();
        const { service, account } = setup();
        try {
            expect(await service.generateSend(account, 'nano_destination', '1', true)).toBe('processed');
            service.ledgerService.signBlock.mockRejectedValueOnce({ statusCode: 0x6985, message: 'private-error' });
            expect(await service.generateSend(account, 'nano_destination', '1', true)).toBeUndefined();
            service.ledgerService.updateCache.mockRejectedValueOnce(new Error('private-cache-error'));
            expect(await service.generateSend(account, 'nano_destination', '1', true)).toBeUndefined();
            // Start READY so the receive reaches signing, then simulate losing the device.
            service.ledgerService.ledger = { status: LedgerStatus.READY };
            service.ledgerService.isUnavailableError = vi.fn().mockReturnValue(true);
            service.ledgerService.handleUnavailableReceive = vi.fn();
            service.api.blocksInfo = vi.fn().mockResolvedValue({ blocks: { source: { amount: '1' } } });
            service.ledgerService.signBlock.mockRejectedValueOnce(new Error('private-disconnect'));
            expect(await service.generateReceive(account, 'source', true)).toBeNull();
            expect(service.ledgerService.handleUnavailableReceive).toHaveBeenCalledTimes(1);
            const report = buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
            expect(report.events.map(event => event.code)).toEqual([
                'ledger-signing-succeeded', 'ledger-signing-interrupted',
                'ledger-signing-interrupted', 'ledger-signing-interrupted'
            ]);
            expect(JSON.stringify(report)).not.toMatch(/nano_destination|nano_test|private-|signed|0x6985/);
            expect(service.api.process).toHaveBeenCalledTimes(1);
        } finally {
            clearDiagnostics();
        }
    });

    it('does not report a signing attempt when the Ledger is already unavailable', async () => {
        clearDiagnostics();
        const { service, account } = setup();
        try {
            service.ledgerService.ledger = { status: LedgerStatus.NOT_CONNECTED };
            service.ledgerService.notifyPendingReconnect = vi.fn();
            service.api.blocksInfo = vi.fn().mockResolvedValue({ blocks: { source: { amount: '1' } } });
            expect(await service.generateReceive(account, 'source', true)).toBeNull();
            expect(service.ledgerService.notifyPendingReconnect).toHaveBeenCalledTimes(1);
            expect(service.ledgerService.withSigningSession).not.toHaveBeenCalled();
            expect(service.ledgerService.signBlock).not.toHaveBeenCalled();
            expect(service.api.process).not.toHaveBeenCalled();
            const report = buildDiagnosticReport({ desktop: true, nault: null, angular: null, electron: null, commit: null, userAgent: '' });
            expect(report.events).toEqual([]);
        } finally {
            clearDiagnostics();
        }
    });

    it('does not sign again or submit a block when the Ledger is busy', async () => {
        const { service, account } = setup();
        service.ledgerService.withSigningSession.mockRejectedValue({ id: 'TransportLocked' });
        expect(await service.generateSend(account, 'nano_destination', '1', true)).toBeUndefined();
        expect(service.ledgerService.withSigningSession).toHaveBeenCalledTimes(1);
        expect(service.ledgerService.signBlock).not.toHaveBeenCalled();
        expect(service.api.process).not.toHaveBeenCalled();
        expect(service.notifications.sendWarning).toHaveBeenCalledWith('Ledger is busy. Wait a moment and try signing again.');
    });

    it('distinguishes explicit 0x6985 refusal without retrying or publishing', async () => {
        const { service, account } = setup();
        service.ledgerService.signBlock.mockRejectedValue({ statusCode: 0x6985 });
        expect(await service.generateSend(account, 'nano_destination', '1', true)).toBeUndefined();
        expect(service.ledgerService.signBlock).toHaveBeenCalledTimes(1);
        expect(service.api.process).not.toHaveBeenCalled();
        expect(service.notifications.sendWarning).toHaveBeenCalledWith('Transaction denied on Ledger device');
    });

    it('reports only an explicit rejected Ledger receive, without republishing or retrying', async () => {
        const { service, account } = setup();
        const rejected: {
            account: string;
            sourceBlock: string;
        }[] = [];
        service.ledgerReceiveRejected$.subscribe((event: any) => rejected.push(event));
        service.ledgerService.ledger = { status: LedgerStatus.READY };
        service.ledgerService.isUnavailableError = vi.fn().mockName('isUnavailableError').mockReturnValue(false);
        service.api.blocksInfo = vi.fn().mockName('blocksInfo').mockResolvedValue({
            blocks: { source: { amount: '1' } }
        });
        service.ledgerService.signBlock.mockRejectedValue({ statusCode: 0x6985 });
        expect(await service.generateReceive(account, 'source', true)).toBeNull();
        expect(service.notifications.sendInfo).toHaveBeenCalledWith(
            '0.000000000000000000000000000001 Ӿ pending Ledger confirmation',
            { identifier: 'ledger-receive-source', length: 0 });
        expect(service.notifications.removeNotification).toHaveBeenCalledWith('ledger-receive-source');
        expect(rejected).toEqual([{ account: 'nano_test', sourceBlock: 'source' }]);
        expect(service.ledgerService.signBlock).toHaveBeenCalledTimes(1);
        expect(service.api.process).not.toHaveBeenCalled();

        rejected.length = 0;
        service.ledgerService.signBlock.mockRejectedValue({ id: 'TransportLocked' });
        expect(await service.generateReceive(account, 'source', true)).toBeNull();
        expect(rejected).toEqual([]);
        expect(service.api.process).not.toHaveBeenCalled();
    });

    it('shows the incoming amount only while the Ledger signs a receive', async () => {
        const { service, account } = setup();
        service.ledgerService.ledger = { status: LedgerStatus.READY };
        service.api.blocksInfo = vi.fn().mockResolvedValue({
            blocks: { source: { amount: '1000000000000000000000000000000' } }
        });
        service.ledgerService.signBlock.mockImplementation(async () => {
            expect(service.notifications.sendInfo).toHaveBeenCalledWith('1 Ӿ pending Ledger confirmation',
                { identifier: 'ledger-receive-source', length: 0 });
            expect(service.notifications.removeNotification).not.toHaveBeenCalledWith('ledger-receive-source');
            return { signature: 'signed' };
        });
        expect(await service.generateReceive(account, 'source', true)).toBe('processed');
        expect(service.notifications.removeNotification).toHaveBeenCalledWith('ledger-receive-source');
    });

    it('publishes a pending source only once when manual and auto-receive overlap', async () => {
        const { service, account } = setup();
        service.api.blocksInfo = vi.fn().mockName('blocksInfo').mockResolvedValue({
            blocks: { source: { amount: '1' } }
        });
        service.signStateBlock = vi.fn().mockName('signStateBlock');

        const automatic = service.generateReceive(account, 'source', false);
        const manual = service.generateReceive(account, 'source', false);

        expect(await Promise.all([automatic, manual])).toEqual(['processed', 'processed']);
        expect(service.api.accountInfo).toHaveBeenCalledTimes(1);
        expect(service.api.blocksInfo).toHaveBeenCalledTimes(1);
        expect(service.signStateBlock).toHaveBeenCalledTimes(1);
        expect(service.api.process).toHaveBeenCalledTimes(1);
        expect(service.inFlightReceives.size).toBe(0);
    });

    it('does not cache failed receives and permits a subsequent explicit retry', async () => {
        const { service, account } = setup();
        service.api.accountInfo.mockRejectedValue(new Error('RPC temporarily unavailable'));

        const first = service.generateReceive(account, 'source');
        const second = service.generateReceive(account, 'source');
        await expect(Promise.all([first, second])).rejects.toThrowError('RPC temporarily unavailable');
        expect(service.api.accountInfo).toHaveBeenCalledTimes(1);
        expect(service.inFlightReceives.size).toBe(0);

        service.api.accountInfo.mockResolvedValue({
            frontier: 'previous', representative: 'nano_representative', balance: '1000'
        });
        service.api.blocksInfo = vi.fn().mockName('blocksInfo').mockResolvedValue({
            blocks: { source: { amount: '1' } }
        });
        service.signStateBlock = vi.fn().mockName('signStateBlock');
        expect(await service.generateReceive(account, 'source')).toBe('processed');
        expect(service.api.accountInfo).toHaveBeenCalledTimes(2);
        expect(service.api.process).toHaveBeenCalledTimes(1);
    });

    it('does not coalesce different sources or recipient accounts', async () => {
        const { service, account } = setup();
        const secondAccount = { id: 'nano_other', index: 1 };
        service.api.blocksInfo = vi.fn().mockName('blocksInfo').mockImplementation(async (hashes: string[]) => ({
            blocks: { [hashes[0]]: { amount: '1' } }
        }));
        service.signStateBlock = vi.fn().mockName('signStateBlock');

        expect(await Promise.all([
            service.generateReceive(account, 'source-a'),
            service.generateReceive(secondAccount, 'source-b')
        ])).toEqual(['processed', 'processed']);
        expect(service.api.process).toHaveBeenCalledTimes(2);
    });

    it('uses the Twister32 default on account opening but keeps the existing representative', async () => {
        const { service, account } = setup();
        service.settings.settings.defaultRepresentative = DEFAULT_REPRESENTATIVE.id;
        service.zeroHash = '0'.repeat(64);
        service.api.blocksInfo = vi.fn().mockName('blocksInfo').mockResolvedValue({ blocks: { source: { amount: '1' } } });
        service.signStateBlock = vi.fn().mockName('signStateBlock');
        service.informNewRep = vi.fn().mockName('informNewRep');
        service.api.accountInfo.mockResolvedValue(null);
        expect(await service.generateReceive(account, 'source', false)).toBe('processed');
        expect(vi.mocked(service.api.process).mock.lastCall![0].representative).toBe(DEFAULT_REPRESENTATIVE.id);
        service.api.accountInfo.mockResolvedValue({ frontier: 'existing', balance: '1', representative: 'nano_existing' });
        expect(await service.generateReceive(account, 'source', false)).toBe('processed');
        expect(vi.mocked(service.api.process).mock.lastCall![0].representative).toBe('nano_existing');
    });
});
