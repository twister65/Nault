import { expect, vi } from "vitest";
import { BigNumber } from 'bignumber.js';
import { ComponentTestModule, isolateConstructorIO } from '../../../testing/component-test.module';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { AccountsComponent } from './accounts.component';
import { WalletOverviewRefreshService } from '../../services/wallet-overview-refresh.service';

describe('AccountsComponent', () => {
    let component: AccountsComponent;
    let fixture: ComponentFixture<AccountsComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule],
        })
            .compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(AccountsComponent);
        component = fixture.componentInstance;
        // Constructor smoke test; lifecycle scenarios supply explicit inputs and I/O mocks.
    });

    it('delegates an explicit receive only to the selected account', async () => {
        const wallet = (component as any).walletService;
        const account = { id: 'nano_account' } as any;
        const receive = vi.spyOn(wallet, 'receivePendingForAccount').mockResolvedValue({ received: 0, failed: false, refreshFailed: false });
        await component.receiveAccountPending(account);
        expect(receive).toHaveBeenCalledTimes(1);
        expect(receive).toHaveBeenCalledWith(account);
        expect(component.receivingAccountId).toBeNull();
    });

    it('renders the NEW button, dispatches its native click once and removes it after receipt', async () => {
        const wallet = (component as any).walletService;
        const account = {
            id: 'nano_1111111111111111111111111111111111111111111111111111hifc8npp',
            index: 0, frontier: null, secret: null, keyPair: null, addressBookName: null,
            balance: new BigNumber(10), balanceRaw: new BigNumber('1e31'),
            pending: new BigNumber(1), pendingRaw: new BigNumber('1e30'),
            balanceFiat: 0, pendingFiat: 0, receivePow: false
        };
        wallet.wallet.accounts.splice(0, wallet.wallet.accounts.length, account);
        component.accounts = wallet.wallet.accounts;
        wallet.wallet.balanceInitialized = true;
        wallet.wallet.updatingBalance = false;
        component.settings.settings.identiconsStyle = 'none';
        vi.spyOn(wallet, 'isConfigured').mockReturnValue(false);
        let finish!: () => void;
        const receive = vi.spyOn(wallet, 'receivePendingForAccount').mockImplementation(async () => {
            await new Promise<void>(resolve => { finish = resolve; });
            account.pending = new BigNumber(0);
            account.pendingRaw = new BigNumber(0);
            account.balance = new BigNumber(11);
            account.balanceRaw = new BigNumber('1.1e31');
            return { received: 1, failed: false, refreshFailed: false };
        });
        vi.spyOn((component as any).notificationService, 'sendSuccess').mockReturnValue(undefined);
        const action = vi.spyOn(component, 'receiveAccountPending');
        fixture.detectChanges();
        const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('button.account-receive-button')) as HTMLButtonElement[];
        expect(buttons().length).toBeGreaterThan(0);
        const button = buttons()[0];
        expect(button.type).toBe('button');
        expect(button.disabled).toBe(false);
        expect(button.getAttribute('aria-label')).toContain(account.id);
        button.click();
        expect(receive).toHaveBeenCalledTimes(1);
        expect(receive).toHaveBeenCalledWith(account);
        fixture.detectChanges();
        expect(buttons().every(item => item.disabled)).toBe(true);
        buttons().forEach(item => item.click());
        expect(receive).toHaveBeenCalledTimes(1);
        expect(action).toHaveBeenCalledTimes(1);
        // Wait for the actual event handler's promise, not just fixture stability:
        // the deferred mocked RPC is not itself an Angular pending task.
        const completion = vi.mocked(action).mock.results.at(-1)?.value;
        finish();
        await completion;
        await fixture.whenStable();
        fixture.detectChanges();
        expect(buttons().length).toBe(0);
        expect(component.receivingAccountId).toBeNull();
        expect(account.balance.toNumber()).toBe(11);
    });

    it('credits CoinGecko once for displayed account conversions and hides the credit without fiat or balances', () => {
        const wallet = (component as any).walletService;
        const account = {
            id: 'nano_1111111111111111111111111111111111111111111111111111hifc8npp',
            index: 0, frontier: null, secret: null, keyPair: null, addressBookName: null,
            balance: new BigNumber(10), balanceRaw: new BigNumber('1e31'),
            pending: new BigNumber(0), pendingRaw: new BigNumber(0),
            balanceFiat: 2, pendingFiat: 0, receivePow: false
        };
        wallet.wallet.accounts.splice(0, wallet.wallet.accounts.length, account);
        component.accounts = wallet.wallet.accounts;
        wallet.wallet.balanceInitialized = true;
        wallet.wallet.updatingBalance = false;
        component.settings.settings.identiconsStyle = 'none';
        component.settings.settings.displayCurrency = 'EUR';
        vi.spyOn(wallet, 'isConfigured').mockReturnValue(false);
        const links = () => fixture.nativeElement.querySelectorAll('a.market-data-attribution');
        fixture.detectChanges();
        expect(links().length).toBe(1);
        expect(links()[0].getAttribute('href')).toBe('https://www.coingecko.com/en/api');
        expect(links()[0].getAttribute('target')).toBe('_blank');
        expect(links()[0].getAttribute('rel')).toBe('noopener noreferrer');
        component.settings.settings.displayCurrency = '';
        fixture.detectChanges();
        expect(links().length).toBe(0);
        component.settings.settings.displayCurrency = 'EUR';
        wallet.wallet.updatingBalance = true;
        fixture.detectChanges();
        expect(links().length).toBe(0);
        wallet.wallet.updatingBalance = false;
        fixture.detectChanges();
        expect(links().length).toBe(1);
        wallet.wallet.accounts.length = 0;
        fixture.detectChanges();
        expect(links().length).toBe(0);
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('pulls down to refresh accounts at the top of scroll', () => {
        const refresh = vi.spyOn(TestBed.inject(WalletOverviewRefreshService), 'refresh').mockResolvedValue(undefined);
        const scroll = { scrollTop: 0 };
        const target = { closest: () => scroll };
        component.onAccountsTouchStart({ touches: [{ clientX: 75, clientY: 40 }], currentTarget: target } as any);
        component.onAccountsTouchEnd({ changedTouches: [{ clientX: 78, clientY: 150 }], currentTarget: target } as any);
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('ignores horizontal gestures and downward pulls below the scroll top', () => {
        const refresh = vi.spyOn(TestBed.inject(WalletOverviewRefreshService), 'refresh').mockResolvedValue(undefined);
        const scroll = { scrollTop: 0 };
        const target = { closest: () => scroll };
        component.onAccountsTouchStart({ touches: [{ clientX: 175, clientY: 40 }], currentTarget: target } as any);
        component.onAccountsTouchEnd({ changedTouches: [{ clientX: 30, clientY: 100 }], currentTarget: target } as any);
        scroll.scrollTop = 200;
        component.onAccountsTouchStart({ touches: [{ clientX: 75, clientY: 40 }], currentTarget: target } as any);
        component.onAccountsTouchEnd({ changedTouches: [{ clientX: 78, clientY: 150 }], currentTarget: target } as any);
        expect(refresh).not.toHaveBeenCalled();
    });
});

describe('AccountsComponent account-management mode', () => {
    let component: AccountsComponent;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({
            imports: [ComponentTestModule]
        }).compileComponents();
    }));

    beforeEach(() => {
        component = TestBed.createComponent(AccountsComponent).componentInstance;
    });

    it('enters Add / Hide and validates back to normal display after an RPC reconciliation', async () => {
        const walletService = (component as any).walletService;
        const active = vi.spyOn(walletService, 'setAccountManagementMode').mockReturnValue(undefined);
        vi.spyOn(walletService, 'isConfigured').mockReturnValue(true);
        const reload = vi.spyOn(walletService, 'reloadBalances').mockResolvedValue(undefined);
        const notify = vi.spyOn(walletService, 'notifyPendingAfterAccountManagement').mockReturnValue(undefined);
        expect(component.viewAdvanced).toBe(false);
        await component.toggleAccountManagementMode();
        expect(component.viewAdvanced).toBe(true);
        expect(active).toHaveBeenCalledWith(true);
        expect(reload).not.toHaveBeenCalled();
        component.newAccountIndex = '9' as any;
        await component.toggleAccountManagementMode();
        expect(component.viewAdvanced).toBe(false);
        expect(component.newAccountIndex).toBeNull();
        expect(active).toHaveBeenCalledWith(false);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(notify).toHaveBeenCalledTimes(1);
        expect(component.confirmingAccountManagement).toBe(false);
    });

    it('keeps the displayed pending balance untouched and suppresses a false notice when RPC fails', async () => {
        const walletService = (component as any).walletService;
        const wallet = walletService.wallet;
        const pendingRef = wallet.pendingBlocks;
        const wasLocked = wallet.locked;
        vi.spyOn(walletService, 'setAccountManagementMode').mockReturnValue(undefined);
        vi.spyOn(walletService, 'isConfigured').mockReturnValue(true);
        vi.spyOn(walletService, 'reloadBalances').mockRejectedValue(new Error('RPC offline'));
        const notify = vi.spyOn(walletService, 'notifyPendingAfterAccountManagement').mockReturnValue(undefined);
        const warn = vi.spyOn((component as any).notificationService, 'sendWarning').mockReturnValue(undefined);
        await component.toggleAccountManagementMode();
        await component.toggleAccountManagementMode();
        expect(component.viewAdvanced).toBe(false);
        expect(wallet.pendingBlocks).toBe(pendingRef);
        expect(wallet.locked).toBe(wasLocked);
        expect(notify).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('does not trigger a second RPC check while Validate is still refreshing', async () => {
        const walletService = (component as any).walletService;
        vi.spyOn(walletService, 'setAccountManagementMode').mockReturnValue(undefined);
        vi.spyOn(walletService, 'isConfigured').mockReturnValue(true);
        let done: () => void = () => { };
        const reload = vi.spyOn(walletService, 'reloadBalances').mockReturnValue(new Promise<void>(resolve => { done = resolve; }));
        vi.spyOn(walletService, 'notifyPendingAfterAccountManagement').mockReturnValue(undefined);
        await component.toggleAccountManagementMode();
        const finishing = component.toggleAccountManagementMode();
        expect(component.confirmingAccountManagement).toBe(true);
        await component.toggleAccountManagementMode();
        expect(reload).toHaveBeenCalledTimes(1);
        done();
        await finishing;
        expect(component.confirmingAccountManagement).toBe(false);
    });
});

describe('AccountsComponent add-account action availability', () => {
    let component: AccountsComponent;
    let fixture: ComponentFixture<AccountsComponent>;

    beforeEach(waitForAsync(() => {
        isolateConstructorIO();
        TestBed.configureTestingModule({ imports: [ComponentTestModule] }).compileComponents();
    }));

    beforeEach(() => {
        fixture = TestBed.createComponent(AccountsComponent);
        component = fixture.componentInstance;
    });

    it('only renders the header Add Account action in Show / Hide mode', () => {
        // Render both view states from fresh fixtures. Avoid toggling component
        // state between Angular's automatic change-detection verification passes:
        // the live toggle and RPC reconciliation are covered by focused tests above.
        fixture.detectChanges();
        const modeButton = fixture.nativeElement.querySelector('.accounts-mode-toggle') as HTMLButtonElement;
        expect(modeButton).toBeTruthy();
        expect(modeButton.classList.contains('uk-button-primary')).toBe(true);
        expect(fixture.nativeElement.querySelector('.accounts-management-actions')).toBeNull();

        const managingFixture = TestBed.createComponent(AccountsComponent);
        managingFixture.componentInstance.viewAdvanced = true;
        managingFixture.detectChanges();
        const actions = managingFixture.nativeElement.querySelector('.accounts-management-actions') as HTMLElement;
        expect(actions).toBeTruthy();
        const addButton = actions.querySelector('button') as HTMLButtonElement;
        expect(addButton.classList.contains('uk-button-secondary')).toBe(true);
        expect(actions.querySelector('input[type="number"]')).toBeTruthy();
        managingFixture.destroy();
    });
});
