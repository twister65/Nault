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
    const receive = spyOn(wallet, 'receivePendingForAccount').and.resolveTo({ received: 0, failed: false, refreshFailed: false });
    await component.receiveAccountPending(account);
    expect(receive).toHaveBeenCalledOnceWith(account);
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
    spyOn(wallet, 'isConfigured').and.returnValue(false);
    let finish!: () => void;
    const receive = spyOn(wallet, 'receivePendingForAccount').and.callFake(async () => {
      await new Promise<void>(resolve => { finish = resolve; });
      account.pending = new BigNumber(0);
      account.pendingRaw = new BigNumber(0);
      account.balance = new BigNumber(11);
      account.balanceRaw = new BigNumber('1.1e31');
      return { received: 1, failed: false, refreshFailed: false };
    });
    spyOn((component as any).notificationService, 'sendSuccess');
    const action = spyOn(component, 'receiveAccountPending').and.callThrough();
    fixture.detectChanges();
    const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('button.account-receive-button')) as HTMLButtonElement[];
    expect(buttons().length).toBeGreaterThan(0);
    const button = buttons()[0];
    expect(button.type).toBe('button');
    expect(button.disabled).toBeFalse();
    expect(button.getAttribute('aria-label')).toContain(account.id);
    button.click();
    expect(receive).toHaveBeenCalledOnceWith(account);
    fixture.detectChanges();
    expect(buttons().every(item => item.disabled)).toBeTrue();
    buttons().forEach(item => item.click());
    expect(receive).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
    // Wait for the actual event handler's promise, not just fixture stability:
    // the deferred mocked RPC is not itself an Angular pending task.
    const completion = action.calls.mostRecent().returnValue;
    finish();
    await completion;
    await fixture.whenStable();
    fixture.detectChanges();
    expect(buttons().length).toBe(0);
    expect(component.receivingAccountId).toBeNull();
    expect(account.balance.toNumber()).toBe(11);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('pulls down to refresh accounts at the top of scroll', () => {
    const refresh = spyOn(TestBed.inject(WalletOverviewRefreshService), 'refresh')
      .and.returnValue(Promise.resolve());
    const scroll = { scrollTop: 0 };
    const target = { closest: () => scroll };
    component.onAccountsTouchStart({ touches: [{ clientX: 75, clientY: 40 }], currentTarget: target } as any);
    component.onAccountsTouchEnd({ changedTouches: [{ clientX: 78, clientY: 150 }], currentTarget: target } as any);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('ignores horizontal gestures and downward pulls below the scroll top', () => {
    const refresh = spyOn(TestBed.inject(WalletOverviewRefreshService), 'refresh')
      .and.returnValue(Promise.resolve());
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
    const active = spyOn(walletService, 'setAccountManagementMode');
    spyOn(walletService, 'isConfigured').and.returnValue(true);
    const reload = spyOn(walletService, 'reloadBalances').and.resolveTo();
    const notify = spyOn(walletService, 'notifyPendingAfterAccountManagement');
    expect(component.viewAdvanced).toBeFalse();
    await component.toggleAccountManagementMode();
    expect(component.viewAdvanced).toBeTrue();
    expect(active).toHaveBeenCalledWith(true);
    expect(reload).not.toHaveBeenCalled();
    component.newAccountIndex = '9' as any;
    await component.toggleAccountManagementMode();
    expect(component.viewAdvanced).toBeFalse();
    expect(component.newAccountIndex).toBeNull();
    expect(active).toHaveBeenCalledWith(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(component.confirmingAccountManagement).toBeFalse();
  });

  it('keeps the displayed pending balance untouched and suppresses a false notice when RPC fails', async () => {
    const walletService = (component as any).walletService;
    const wallet = walletService.wallet;
    const pendingRef = wallet.pendingBlocks;
    const wasLocked = wallet.locked;
    spyOn(walletService, 'setAccountManagementMode');
    spyOn(walletService, 'isConfigured').and.returnValue(true);
    spyOn(walletService, 'reloadBalances').and.rejectWith(new Error('RPC offline'));
    const notify = spyOn(walletService, 'notifyPendingAfterAccountManagement');
    const warn = spyOn((component as any).notificationService, 'sendWarning');
    await component.toggleAccountManagementMode();
    await component.toggleAccountManagementMode();
    expect(component.viewAdvanced).toBeFalse();
    expect(wallet.pendingBlocks).toBe(pendingRef);
    expect(wallet.locked).toBe(wasLocked);
    expect(notify).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not trigger a second RPC check while Validate is still refreshing', async () => {
    const walletService = (component as any).walletService;
    spyOn(walletService, 'setAccountManagementMode');
    spyOn(walletService, 'isConfigured').and.returnValue(true);
    let done: () => void = () => {};
    const reload = spyOn(walletService, 'reloadBalances').and.returnValue(
      new Promise<void>(resolve => { done = resolve; })
    );
    spyOn(walletService, 'notifyPendingAfterAccountManagement');
    await component.toggleAccountManagementMode();
    const finishing = component.toggleAccountManagementMode();
    expect(component.confirmingAccountManagement).toBeTrue();
    await component.toggleAccountManagementMode();
    expect(reload).toHaveBeenCalledTimes(1);
    done();
    await finishing;
    expect(component.confirmingAccountManagement).toBeFalse();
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
    expect(modeButton.classList.contains('uk-button-primary')).toBeTrue();
    expect(fixture.nativeElement.querySelector('.accounts-management-actions')).toBeNull();

    const managingFixture = TestBed.createComponent(AccountsComponent);
    managingFixture.componentInstance.viewAdvanced = true;
    managingFixture.detectChanges();
    const actions = managingFixture.nativeElement.querySelector('.accounts-management-actions') as HTMLElement;
    expect(actions).toBeTruthy();
    const addButton = actions.querySelector('button') as HTMLButtonElement;
    expect(addButton.classList.contains('uk-button-secondary')).toBeTrue();
    expect(actions.querySelector('input[type="number"]')).toBeTruthy();
    managingFixture.destroy();
  });
});
