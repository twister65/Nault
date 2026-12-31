import { expect, vi } from "vitest";
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { ReceiveComponent } from './receive.component';

describe('ReceiveComponent', () => {
    let component: ReceiveComponent;
    let fixture: ComponentFixture<ReceiveComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(ReceiveComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
    it('selects the official merchant badge for every supported UI language', () => {
        const original = component.settings.settings.language;
        const primaryCodes: Array<[
            string,
            string
        ]> = [
            ['en', 'en'], ['fr', 'fr'], ['es', 'es'], ['de', 'de'],
            ['zh-Hant', 'zh-hk'], ['nb', 'no'], ['da', 'dk'], ['nl', 'nl'],
            ['fi', 'fi'], ['pt-BR', 'pt-br'], ['it', 'it'],
            ['ja', 'jp'], ['ko', 'kr'], ['zh-Hans', 'zh-cn'],
        ];
        try {
            for (const [locale, assetCode] of primaryCodes) {
                component.settings.settings.language = locale;
                component.merchantModeBadgeCandidateIndex = 0;
                component.merchantModeAcceptedBadgeLoadFailed = false;
                expect(component.merchantModeAcceptedBadgeUrl, locale).toBe(`https://assets.nano.org/img/badges/blue-${assetCode}-var1.svg`);
            }
        }
        finally {
            component.settings.settings.language = original;
        }
    });

    it('tries alternative official filenames before using translated local fallback', () => {
        const original = component.settings.settings.language;
        try {
            component.settings.settings.language = 'ja';
            component.merchantModeBadgeCandidateIndex = 0;
            expect(component.merchantModeAcceptedBadgeUrl)
                .toBe('https://assets.nano.org/img/badges/blue-jp-var1.svg');
            component.merchantModeHandleBadgeLoadError();
            expect(component.merchantModeAcceptedBadgeLoadFailed).toBe(false);
            expect(component.merchantModeAcceptedBadgeUrl)
                .toBe('https://assets.nano.org/img/badges/blue-ja-var1.svg');
            component.merchantModeHandleBadgeLoadError();
            expect(component.merchantModeAcceptedBadgeLoadFailed).toBe(true);
        }
        finally {
            component.settings.settings.language = original;
        }
    });

    it('uses the observed Korean asset filename instead of the Transloco locale ID', () => {
        component.settings.settings.language = 'ko';
        component.merchantModeBadgeCandidateIndex = 0;
        expect(component.merchantModeAcceptedBadgeUrl)
            .toBe('https://assets.nano.org/img/badges/blue-kr-var1.svg');
    });
});

describe('ReceiveComponent manual receive while locked', () => {
    function setup() {
        // Avoid UI/transport dependencies: exercise the receive action itself.
        const component = Object.create(ReceiveComponent.prototype) as any;
        const reserved = new Set<string>();
        const walletService: any = {
            wallet: { accounts: [{ id: 'nano_test' }] },
            successfulBlocks: [],
            isLocked: vi.fn().mockName('isLocked').mockReturnValue(true),
            requestWalletUnlock: vi.fn().mockName('requestWalletUnlock'),
            isLedgerWallet: vi.fn().mockName('isLedgerWallet').mockReturnValue(false),
            beginManualReceive: vi.fn().mockName('beginManualReceive').mockImplementation((id: string) => {
                if (reserved.has(id))
                    return false;
                reserved.add(id);
                return true;
            }),
            endManualReceive: vi.fn().mockName('endManualReceive').mockImplementation((id: string) => reserved.delete(id)),
            removePendingBlock: vi.fn().mockName('removePendingBlock'),
            processPendingBlocks: vi.fn().mockName('processPendingBlocks').mockResolvedValue(undefined)
        };
        component.walletService = walletService;
        component.nanoBlock = {
            generateReceive: vi.fn().mockName('generateReceive').mockResolvedValue('confirmed-hash')
        };
        component.notificationService = {
            removeNotification: vi.fn().mockName('removeNotification'),
            sendError: vi.fn().mockName('sendError'),
            sendSuccess: vi.fn().mockName('sendSuccess')
        };
        component.translocoService = { translate: (key: string) => key };
        component.mobileTransactionMenuModal = { hide: vi.fn().mockName('hide') };
        component.updatePendingBlocks = vi.fn().mockName('updatePendingBlocks').mockResolvedValue(undefined);
        const block = { destination: 'nano_test', hash: 'source', loading: false, received: false };
        return { component, walletService, block };
    }

    it('locks the action immediately while waiting for unlock, then receives just once', async () => {
        const { component, walletService, block } = setup();
        let finishUnlock!: (unlocked: boolean) => void;
        walletService.requestWalletUnlock.mockReturnValue(new Promise<boolean>(resolve => { finishUnlock = resolve; }));

        const firstClick = component.receiveReceivableBlock(block);
        const secondClick = component.receiveReceivableBlock(block);
        expect(block.loading).toBe(true);
        expect(walletService.beginManualReceive).toHaveBeenCalledTimes(1);
        expect(component.nanoBlock.generateReceive).not.toHaveBeenCalled();

        finishUnlock(true);
        await Promise.all([firstClick, secondClick]);
        expect(component.nanoBlock.generateReceive).toHaveBeenCalledTimes(1);
        expect(walletService.removePendingBlock).toHaveBeenCalledTimes(1);
        expect(walletService.removePendingBlock).toHaveBeenCalledWith('source');
        expect(component.notificationService.sendError).not.toHaveBeenCalled();
        expect(walletService.endManualReceive).toHaveBeenCalledTimes(1);
        expect(walletService.endManualReceive).toHaveBeenCalledWith('nano_test');
        expect(walletService.processPendingBlocks).toHaveBeenCalledTimes(1);
        expect(block.loading).toBe(false);
        expect(block.received).toBe(true);
    });

    it('releases a reservation on cancelled unlock without publishing', async () => {
        const { component, walletService, block } = setup();
        walletService.requestWalletUnlock.mockResolvedValue(false);
        await component.receiveReceivableBlock(block);
        expect(component.nanoBlock.generateReceive).not.toHaveBeenCalled();
        expect(component.notificationService.sendError).not.toHaveBeenCalled();
        expect(walletService.endManualReceive).toHaveBeenCalledTimes(1);
        expect(walletService.endManualReceive).toHaveBeenCalledWith('nano_test');
        expect(walletService.processPendingBlocks).not.toHaveBeenCalled();
        expect(block.loading).toBe(false);
    });

    it('does not republish a source already received automatically during unlock', async () => {
        const { component, walletService, block } = setup();
        walletService.requestWalletUnlock.mockImplementation(async () => {
            walletService.successfulBlocks.push('source');
            return true;
        });
        await component.receiveReceivableBlock(block);
        expect(component.nanoBlock.generateReceive).not.toHaveBeenCalled();
        expect(component.notificationService.sendError).not.toHaveBeenCalled();
        expect(walletService.removePendingBlock).toHaveBeenCalledTimes(1);
        expect(walletService.removePendingBlock).toHaveBeenCalledWith('source');
        expect(block.received).toBe(true);
    });

    it('still reports genuine failures and leaves the receive eligible for retry', async () => {
        const { component, walletService, block } = setup();
        walletService.isLocked.mockReturnValue(false);
        component.nanoBlock.generateReceive.mockResolvedValue(null);
        await component.receiveReceivableBlock(block);
        expect(component.notificationService.sendError).toHaveBeenCalledTimes(1);
        expect(walletService.processPendingBlocks).not.toHaveBeenCalled();
        expect(block.received).toBe(false);
        expect(block.loading).toBe(false);
        expect(walletService.endManualReceive).toHaveBeenCalledTimes(1);
    });
});
